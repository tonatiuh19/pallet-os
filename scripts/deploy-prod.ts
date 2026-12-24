import "dotenv/config";

/**
 * Production deploy: git gate, checks, Vercel, app_version, release tag.
 *
 *   npm run deploy:prod                 asks for the version
 *   npm run deploy:prod -- 1.2.3        uses this version
 *     --e2e           also run the Playwright suite (about 25 minutes)
 *     --dry-run       run every check, then stop before the upload
 *     --allow-dirty   ship uncommitted files as they are
 *     --skip-checks   no typecheck or tests
 *   npm run deploy:stamp-version -- 1.2.3   only record the version
 */
import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import mysql from "mysql2/promise";
import { checkApiIndexInline } from "./check-api-inline";
import { ask, projectName } from "./deployAsk";
import { assertGitReady, resolveGit, tagRelease } from "./deployGit";
import { captureCommand, runCommand, stopChildren, track } from "./deployProcess";
import { runE2e } from "./run-e2e";

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function dbConfig() {
  return {
    host: requireEnv("DB_HOST"),
    port: Number(requireEnv("DB_PORT")),
    user: requireEnv("DB_USER"),
    password: requireEnv("DB_PASSWORD"),
    database: requireEnv("DB_NAME"),
    ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2" as const },
    enableKeepAlive: true,
    connectTimeout: 20_000,
  };
}

async function withDb<T>(fn: (conn: mysql.Connection) => Promise<T>): Promise<T> {
  const conn = await mysql.createConnection(dbConfig());
  try {
    return await fn(conn);
  } finally {
    await conn.end().catch(() => undefined);
  }
}

let interrupted = false;
let interruptedAt = 0;
/** Before the tests start there is no test data to purge. */
let testsStarted = false;
/** True once the shared DB is known clean after the last test run. */
let purged = false;
let live = false;

/** Synchronous, so it is safe while exiting. */
function purgeTestData(reason: string) {
  console.log(`\n${reason}: purging test data from the shared DB...\n`);
  // Piped, not inherited: after a closed terminal, writing to it would kill the cleanup itself.
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/cleanup-test-fixtures.ts"], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", env: process.env });
  console.log(`${result.stdout ?? ""}${result.stderr ?? ""}`.trim());
  purged = result.status === 0;
  console.log(purged ? "\nTest data cleaned up.\n" : "\nCleanup failed. Run: npm run test:cleanup-fixtures\n");
}

/**
 * Ctrl+C mid-test skips every afterAll. Wait for the runners to stop, purge, then exit. Twice exits now.
 * package.json starts this file with `node --import tsx`: the `tsx` wrapper exits first on Ctrl+C and the
 * closing terminal then kills the cleanup. SIGHUP covers a terminal window closed mid-run.
 */
function installInterruptCleanup() {
  const onSignal = (signal: NodeJS.Signals) => {
    if (interrupted) {
      // npm forwards the Ctrl+C the terminal already delivered, so one key press arrives twice.
      if (signal === "SIGHUP" || Date.now() - interruptedAt < 1_000) return;
      process.exit(130);
    }
    interrupted = true;
    interruptedAt = Date.now();
    console.log(`\n${signal}: ${live ? "stopping; the new version is already live" : "deploy aborted"} (Ctrl+C again to skip the cleanup).`);
    void stopChildren(signal === "SIGINT" ? null : signal).then(() => {
      if (testsStarted && !purged) purgeTestData("Aborted");
      process.exit(130);
    });
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  process.on("SIGHUP", onSignal);
  // Writing to a closed terminal must not stop the cleanup.
  process.stdout.on("error", () => undefined);
  process.stderr.on("error", () => undefined);
}

/** Failed tests of the last run, written by vitestProgressReporter.ts. */
function failedTests() {
  try {
    const list = JSON.parse(fs.readFileSync(path.resolve("node_modules/.cache/dl-test-failures.json"), "utf8")) as string[];
    return list.map((name) => `\n   ${name}`).join("");
  } catch {
    return "";
  }
}

async function runPreDeployChecks(e2e: boolean) {
  console.log(`\nPre-deploy checks: api inline + typecheck + tests${e2e ? " + Playwright" : ""}...\n`);
  const inline = checkApiIndexInline();
  console.log(inline.report);
  if (!inline.ok) throw new Error("api/index.ts has relative runtime imports. Inline the logic before deploying.");
  await runCommand("npm", ["run", "typecheck"]);
  console.log("\nTypecheck passed.\n");
  testsStarted = true;
  try {
    const dashboard = Boolean(process.stdout.isTTY);
    await runCommand("node_modules/.bin/vitest", ["--run", ...(dashboard ? ["--reporter=./scripts/vitestProgressReporter.ts"] : [])]).catch((error) => {
      throw new Error(`Tests failed.${dashboard ? failedTests() : ` ${error instanceof Error ? error.message : error}`}`);
    });
    console.log("\nTests passed.\n");
    if (e2e) await runE2e();
  } finally {
    // On Ctrl+C the signal handler owns the cleanup.
    if (!interrupted) purgeTestData("Tests finished");
  }
  if (!purged) throw new Error("Test data cleanup failed. Run npm run test:cleanup-fixtures, then deploy again.");
}

const REQUIRED_PROD_ENV = [
  { name: "JWT_SECRET", why: "signing passwordless session cookies" },
  { name: "DB_HOST", why: "TiDB Cloud" },
  { name: "DB_USER", why: "TiDB Cloud" },
  { name: "DB_PASSWORD", why: "TiDB Cloud" },
  { name: "DB_NAME", why: "TiDB Cloud" },
  { name: "RESEND_API_KEY", why: "OTP and order emails" },
  { name: "SMTP_FROM", why: "the From address on Resend" },
];

async function checkProductionEnv() {
  console.log("\nChecking Vercel production env vars...\n");
  let listing: string;
  try {
    const { stdout, stderr } = await captureCommand("npx", ["vercel", "env", "ls", "production"]);
    listing = `${stdout}\n${stderr}`;
  } catch (error) {
    console.log(`Could not list Vercel env vars (${error instanceof Error ? error.message : error}). Skipping env check.`);
    return;
  }
  const names = new Set(
    listing
      .split("\n")
      .map((line) => line.trim().split(/\s+/)[0])
      .filter((name) => /^[A-Z][A-Z0-9_]*$/.test(name)),
  );
  const missing = REQUIRED_PROD_ENV.filter((item) => !names.has(item.name));
  if (!missing.length) {
    console.log("Required production env vars present.\n");
    return;
  }
  for (const item of missing) console.log(`Missing ${item.name} in Vercel Production. Needed for ${item.why}.`);
  const answer = await ask("Those features fail in production until the variables are added.", [
    { key: "abort", label: "Abort the deploy" },
    { key: "continue", label: "Deploy anyway" },
  ]);
  if (answer.key === "abort") throw new Error("Deploy cancelled: missing production env vars.");
}

const VERSION = /^v?\d+\.\d+\.\d+(-[\w.]+)?$/;

function bump(version: string, part: "patch" | "minor") {
  const match = version.match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  const [major, minor, patch] = match.slice(1).map(Number);
  return part === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

async function chooseVersion(current: string | null) {
  const patch = bump(current ?? "", "patch");
  const minor = bump(current ?? "", "minor");
  while (true) {
    const answer = await ask(`Release version (production is on ${current?.trim() || "none"})`, [
      ...(patch ? [{ key: "patch", label: `${patch} (patch)` }] : []),
      ...(minor ? [{ key: "minor", label: `${minor} (minor)` }] : []),
      { key: "custom", label: "Another version", text: "Version:" },
      { key: "abort", label: "Abort the deploy" },
    ]);
    if (answer.key === "abort") throw new Error("Deploy cancelled.");
    if (answer.key === "patch") return patch!;
    if (answer.key === "minor") return minor!;
    if (VERSION.test(answer.text!)) return answer.text!;
    console.log(`"${answer.text}" is not a version like 1.2.3.`);
  }
}

/** "status  ● Ready" from `vercel inspect`. null when it could not be read. */
function inspectStatus(output: string) {
  const status = output.match(/status\s+●?\s*(\w+)/i)?.[1].toLowerCase();
  if (!status) return null;
  if (status === "ready") return "ready";
  return ["error", "canceled", "cancelled"].includes(status) ? "error" : "building";
}

/**
 * The CLI holds one connection open for the whole build. When the network drops it exits with "fetch failed"
 * while Vercel keeps building, so follow the build with `vercel inspect` instead of reporting a false failure.
 */
async function vercelProdDeploy(extraArgs: string[]) {
  let output = "";
  const code = await new Promise<number | null>((resolve, reject) => {
    const child = track("npx", ["vercel", "--prod", ...extraArgs], { stdio: ["inherit", "pipe", "pipe"] });
    child.stdout!.on("data", (chunk) => {
      output += String(chunk);
      process.stdout.write(chunk);
    });
    child.stderr!.on("data", (chunk) => {
      output += String(chunk);
      process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (code === 0) return;
  const url = output.match(/https:\/\/[a-z0-9-]+\.vercel\.app/gi)?.pop();
  if (!url || !/fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|network/i.test(output)) {
    throw new Error(`npx vercel --prod failed with exit code ${code ?? "unknown"}`);
  }
  console.log(`\nThe Vercel CLI lost its connection, but the deployment exists. Following it: ${url}`);
  const deadline = Date.now() + 25 * 60_000;
  let misses = 0;
  while (Date.now() < deadline) {
    const status = await captureCommand("npx", ["vercel", "inspect", url]).then(
      ({ stdout, stderr }) => inspectStatus(`${stdout}\n${stderr}`),
      () => null,
    );
    if (status === "ready") return;
    if (status === "error") throw new Error(`Vercel deployment failed: ${url} (the build log is on vercel.com)`);
    misses = status === null ? misses + 1 : 0;
    if (misses >= 10) throw new Error(`Could not read the deployment status 10 times in a row. Check it by hand: ${url}`);
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
  throw new Error(`Vercel deployment still not ready after 25 minutes: ${url}`);
}

async function readAppVersion() {
  return withDb(async (conn) => {
    const [rows] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT setting_value FROM system_settings WHERE setting_key = 'app_version' LIMIT 1`,
    );
    return rows[0]?.setting_value ?? null;
  });
}

async function writeAppVersion(deployVersion: string) {
  await withDb(async (conn) => {
    await conn.execute(
      `INSERT INTO system_settings (setting_key, setting_value, description)
       VALUES ('app_version', ?, 'Current deployed application version.')
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()`,
      [deployVersion],
    );
  });
}

/** The site is already live here, so a network blip must not read as a failed deploy. */
async function stampVersion(version: string) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      await writeAppVersion(version);
      console.log(`\napp_version updated to ${version}.`);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt === 4) {
        console.warn(`\nThe deploy is LIVE, but saving app_version failed (${message}). Run: npm run deploy:stamp-version -- ${version}`);
        return;
      }
      console.warn(`Saving app_version failed (${message}). Retry ${attempt} of 3...`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 5_000));
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const version = args.find((arg) => VERSION.test(arg)) ?? "";
  if (args.includes("--stamp-only")) {
    if (!version) throw new Error("Usage: npm run deploy:stamp-version -- 1.2.3");
    await writeAppVersion(version);
    console.log(`app_version set to ${version}.`);
    return;
  }
  installInterruptCleanup();
  dbConfig();
  const own = ["--skip-checks", "--allow-dirty", "--e2e", "--dry-run"];
  const vercelArgs = args.filter((arg) => arg !== version && !own.includes(arg));
  const skipChecks = args.includes("--skip-checks") || ["1", "true"].includes(process.env.SKIP_DEPLOY_CHECKS ?? "");
  const allowDirty = args.includes("--allow-dirty");
  const dryRun = args.includes("--dry-run");
  const e2e = args.includes("--e2e");
  if (e2e && skipChecks) throw new Error("--e2e and --skip-checks contradict each other.");

  if (dryRun) {
    await assertGitReady(allowDirty).catch((error) => console.warn(`\nDry run: a real deploy would stop here first. ${error.message}`));
  } else {
    await resolveGit(allowDirty);
  }
  if (skipChecks) console.log("\nSkipping pre-deploy checks (--skip-checks / SKIP_DEPLOY_CHECKS).\n");
  else await runPreDeployChecks(e2e);
  if (dryRun) {
    console.log("\nDry run finished. Nothing was committed, pushed or deployed.");
    return;
  }
  await checkProductionEnv();
  const deployVersion = version || (await chooseVersion(await readAppVersion()));
  // Last thing before the upload: nothing edited during the tests or the questions slips in.
  await assertGitReady(allowDirty);

  console.log(`\nStarting the ${projectName} production deploy, version ${deployVersion}...\n`);
  await vercelProdDeploy(vercelArgs);
  live = true;
  await stampVersion(deployVersion);
  await tagRelease(deployVersion);
  console.log(`\n${projectName} ${deployVersion} is live.`);
}

main().catch((error) => {
  // On Ctrl+C the signal handler is still cleaning up and owns the exit.
  if (interrupted) return;
  console.error(`\nDeploy aborted: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
