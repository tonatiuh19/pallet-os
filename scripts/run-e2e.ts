/**
 * Full Playwright suite, split over parallel runners. Each runner has its own port, dev server and
 * throwaway tenant. `npm run test:e2e`, or `npm run deploy:prod -- --e2e`.
 * E2E_RUNNERS changes the number of runners (default 6).
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { track } from "./deployProcess";

const LOG_DIR = path.resolve("e2e-report/logs");
const FIRST_PORT = 8200;

/** The same lock `npm test` takes: its cleanup deletes every test tenant, including the ones in use here. */
async function holdTestLock() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2" as const },
    connectTimeout: 20_000,
  });
  conn.on("error", (error) => console.warn(`Test lock connection dropped: ${error.message}`));
  const [rows] = await conn.query<mysql.RowDataPacket[]>(`SELECT GET_LOCK('pallet_os_vitest', 180) AS locked`);
  if (Number(rows[0]?.locked) !== 1) {
    await conn.end();
    throw new Error("Another test run is using the shared DB. Try again when it finishes.");
  }
  const keepAlive = setInterval(() => void conn.query("SELECT 1").catch(() => undefined), 60_000);
  return async () => {
    clearInterval(keepAlive);
    await conn.query(`SELECT RELEASE_LOCK('pallet_os_vitest')`).catch(() => undefined);
    await conn.end().catch(() => undefined);
  };
}

function runShard(index: number, total: number) {
  const log = path.join(LOG_DIR, `runner-${index}.log`);
  const out = fs.createWriteStream(log);
  return new Promise<{ index: number; code: number | null; log: string; output: string }>((resolve, reject) => {
    const child = track(
      "node_modules/.bin/playwright",
      ["test", "--fully-parallel", `--shard=${index}/${total}`, "--retries=1", "--reporter=list"],
      { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, E2E_PORT: String(FIRST_PORT + index * 10), FORCE_COLOR: "0" } },
    );
    let output = "";
    let pending = "";
    const onData = (chunk: Buffer) => {
      out.write(chunk);
      output += String(chunk);
      const lines = (pending + String(chunk)).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) if (/^\s+[✓✘]\s/.test(line)) console.log(`[${index}]${line}`);
    };
    child.stdout!.on("data", onData);
    child.stderr!.on("data", onData);
    child.on("error", reject);
    child.on("close", (code) => {
      out.end();
      resolve({ index, code, log, output });
    });
  });
}

export async function runE2e() {
  const total = Math.max(1, Math.floor(Number(process.env.E2E_RUNNERS)) || 6);
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const release = await holdTestLock();
  const started = Date.now();
  console.log(`\nPlaywright: ${total} runners. Logs in ${path.relative(process.cwd(), LOG_DIR)}\n`);
  try {
    const results = await Promise.all(Array.from({ length: total }, (_, i) => runShard(i + 1, total)));
    const sum = (word: string) => results.reduce((n, r) => n + Number(r.output.match(new RegExp(`^\\s+(\\d+) ${word}\\b`, "m"))?.[1] ?? 0), 0);
    console.log(`\nPlaywright: ${sum("passed")} passed, ${sum("failed")} failed, ${sum("flaky")} passed on retry, ${sum("skipped")} skipped in ${Math.round((Date.now() - started) / 1000)}s`);
    const broken = results.filter((r) => r.code !== 0);
    for (const r of broken) console.log(`   runner ${r.index} exited with ${r.code ?? "a signal"}: ${path.relative(process.cwd(), r.log)}`);
    if (broken.length) throw new Error(`Playwright failed on ${broken.length} of ${total} runners.`);
  } finally {
    await release();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runE2e().catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
