/**
 * Git gate for production deploys. `vercel --prod` uploads the working tree, so what goes live must be
 * exactly origin/main. Vercel is not linked to the repo: pushing to main does not deploy by itself.
 */
import { ask } from "./deployAsk";
import { captureCommand, runCommand } from "./deployProcess";

/** Never commit or upload these, even if a .gitignore rule goes missing. */
const SECRET_FILE = /(^|\/)(\.env(?!\.example$)(\..*)?|.*\.(pem|key|p12|pfx)|id_rsa.*|.*credentials.*\.json)$/i;

const gitRaw = async (args: string[]) => (await captureCommand("git", ["-c", "core.quotepath=false", ...args])).stdout;
const git = async (args: string[]) => (await gitRaw(args)).trim();
const count = async (range: string) => Number(await git(["rev-list", "--count", range])) || 0;

type GitState = { files: string[]; ahead: number };

/** Throws on anything a commit or push cannot fix; returns what is still uncommitted or unpushed. */
async function readState(): Promise<GitState> {
  const branch = await git(["symbolic-ref", "--short", "-q", "HEAD"]).catch(() => "");
  if (branch !== "main") throw new Error(`Deploys run from main only (you are on "${branch || "a detached commit"}"). Merge into main first.`);

  // Every file, not just "client/": a secret inside a new folder must be seen. Lines are not trimmed,
  // because the two-letter code can begin with a space.
  const files = (await gitRaw(["status", "--porcelain", "--untracked-files=all"]))
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/^.* -> /, "").replace(/^"|"$/g, ""));
  const tracked = (await gitRaw(["ls-files"])).split("\n");
  const secrets = [...new Set([...files, ...tracked].filter((file) => SECRET_FILE.test(file)))];
  if (secrets.length) throw new Error(`These look like secrets and must never be committed or uploaded: ${secrets.join(", ")}. Add them to .gitignore and untrack them first.`);

  const hasCommits = await git(["rev-parse", "--verify", "-q", "HEAD"]).then(Boolean, () => false);
  const onRemote = Boolean(await git(["ls-remote", "--heads", "origin", "main"]));
  if (!onRemote) return { files, ahead: hasCommits ? await count("HEAD") : 0 };
  await git(["fetch", "--quiet", "origin", "main"]);
  if (!hasCommits) throw new Error("origin/main has commits but this copy has none. Pull first, then deploy.");
  const behind = await count("HEAD..origin/main");
  if (behind) throw new Error(`main is ${behind} commit(s) behind origin/main. Pull first (git pull --rebase), then deploy.`);
  return { files, ahead: await count("origin/main..HEAD") };
}

function describe({ files, ahead }: GitState) {
  const parts = [files.length ? `${files.length} uncommitted change(s)` : "", ahead ? `${ahead} unpushed commit(s)` : ""].filter(Boolean);
  return `${parts.join(" and ")} on main`;
}

function listFiles(files: string[]) {
  return files.slice(0, 10).map((file) => `   ${file}`).join("\n") + (files.length > 10 ? `\n   ... and ${files.length - 10} more` : "");
}

/** After the checks: nothing committed, pulled or edited meanwhile slips into the upload. */
export async function assertGitReady(allowDirty: boolean) {
  const state = await readState();
  if (state.files.length && !allowDirty) throw new Error(`${describe(state)}. Commit and push first, or pass --allow-dirty:\n${listFiles(state.files)}`);
  if (state.files.length) console.log(`\n--allow-dirty: ${state.files.length} uncommitted change(s) will ship without being committed.`);
  if (state.ahead) throw new Error(`${describe(state)}. Run git push origin main, then deploy.`);
}

/** Before the checks: offer to commit and push, or wait while it is done by hand. */
export async function resolveGit(allowDirty: boolean) {
  while (true) {
    const state = await readState();
    const dirty = state.files.length > 0 && !allowDirty;
    if (!dirty && !state.ahead) return;
    if (dirty) console.log(`\n${listFiles(state.files)}`);
    const answer = await ask(`${describe(state)}. Deploys only ship what is on origin/main.`, [
      dirty
        ? { key: "commit", label: "Commit everything and push", text: "Commit message:" }
        : { key: "push", label: `Push ${state.ahead} commit(s) to origin/main` },
      { key: "manual", label: "I handled it in another terminal, check again" },
      { key: "abort", label: "Abort the deploy" },
    ]);
    if (answer.key === "abort") throw new Error("Deploy cancelled.");
    if (answer.key === "manual") continue;
    if (answer.key === "commit") {
      await runCommand("git", ["add", "-A"]);
      await runCommand("git", ["commit", "--quiet", "-m", answer.text!]);
    }
    await runCommand("git", ["push", "-u", "origin", "main"]);
    console.log("Pushed to origin/main.");
  }
}

/** After the deploy is live. A failure only warns: the site is already up. */
export async function tagRelease(version: string) {
  const tag = `v${version.replace(/^v/i, "")}`;
  try {
    if (await git(["tag", "--list", tag])) {
      console.log(`Tag ${tag} already exists; not moving it.`);
      return;
    }
    await runCommand("git", ["tag", "-a", tag, "-m", `Production release ${version}`]);
    await runCommand("git", ["push", "origin", tag]);
    console.log(`Tagged and pushed ${tag}.`);
  } catch (error) {
    console.warn(`The deploy is live, but tagging failed (${error instanceof Error ? error.message : error}). Run: git tag -a ${tag} -m "Production release ${version}" && git push origin ${tag}`);
  }
}
