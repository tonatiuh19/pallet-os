/** Child processes for the deploy scripts, tracked so an abort can wait for them before cleaning the DB. */
import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";

const running = new Set<ChildProcess>();

export function track(command: string, args: string[], options: SpawnOptions = {}) {
  const child = spawn(command, args, { shell: false, env: process.env, ...options });
  running.add(child);
  child.on("close", () => running.delete(child));
  child.on("error", () => running.delete(child));
  return child;
}

export async function runCommand(command: string, args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const child = track(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} failed with exit code ${code ?? "unknown"}`));
    });
  });
}

/** Output of a command. stderr is kept apart, so a git warning is never read as a file name. */
export async function captureCommand(command: string, args: string[]) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = track(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout!.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr!.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`${command} ${args.join(" ")} failed: ${stderr.trim().slice(-400) || `exit code ${code}`}`)),
    );
  });
}

/** Ctrl+C already reaches children in the same terminal; SIGTERM does not, so pass `forward` for it. */
export async function stopChildren(forward: NodeJS.Signals | null, timeoutMs = 20_000) {
  if (forward) for (const child of running) child.kill(forward);
  const deadline = Date.now() + timeoutMs;
  while (running.size && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
  for (const child of running) child.kill("SIGKILL");
}
