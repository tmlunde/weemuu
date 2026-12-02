// Where Weemuus work: the data folder, the sandbox (crew-sandbox, a trial's repo), seccomp, and
// setup's "Prepare this server" and readiness (can each role be hired here).
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import type pg from "pg";
import { crewDataDir } from "@workforce/shared/sandbox";
import { exitCode, hasOnPath, seccompFromEnv } from "../hire/runconfig.ts";
import { checkSandbox, sandboxPath } from "../hire/sandbox.ts";
import { installSeccomp, SANDBOX_RUNTIME, seccompFromInstance, seccompInstalled, type Seccomp } from "../hire/seccomp.ts";
import { readInstance, updateInstance } from "../instance.ts";
import { createPrepare, readiness } from "../setup/readiness.ts";

/** `repoRoot` is Weemuu's own repo, which holds .env: main.ts works it out from its own folder. */
export async function wireSandbox(o: { pool: pg.Pool; repoRoot: string }) {
  const { pool, repoRoot } = o;
  // The sandbox a trial works in (CREW_SANDBOX_DIR, default in the user's data folder), checked
  // again before every start. Weemuu's repo, which holds .env, is never allowed.
  const sandboxDir = sandboxPath(process.env.CREW_SANDBOX_DIR, repoRoot, process.env, homedir());
  const dataDir = crewDataDir(process.env, homedir());
  // Linux: apply-seccomp for Claude Code's sandbox (hire/seccomp.ts). CREW_SECCOMP_APPLY in
  // .env wins; else the pinned copy Prepare installed, which must still hash to the pin before
  // every start. Fail closed without it. It can change while running (Prepare), so it is read
  // at each use.
  const seccompEnv = seccompFromEnv(process.env);
  let seccompNow: Seccomp | string | undefined = seccompEnv ?? seccompFromInstance((await readInstance(pool)).seccompApply);
  const seccompUsable = (): Seccomp | undefined => (typeof seccompNow === "object" ? seccompNow : undefined);
  // "Prepare this server", as this user: clone crew-sandbox (as `pnpm sandbox` does) and, on
  // Linux without CREW_SECCOMP_APPLY, install the pinned apply-seccomp.
  const cloneSandbox = () =>
    new Promise<boolean>((done) => {
      const child = spawn(process.execPath, ["scripts/sandbox.ts"], { cwd: repoRoot, env: process.env, stdio: "ignore" });
      const timer = setTimeout(() => child.kill(), 5 * 60_000);
      child.on("error", () => (clearTimeout(timer), done(false)));
      child.on("exit", (code) => (clearTimeout(timer), done(code === 0)));
    });
  const prepare = createPrepare(async () => {
    const cloned = (await checkSandbox(sandboxDir, { forbidden: [repoRoot] })).ok || (await cloneSandbox());
    // Installed already (an earlier Prepare, or a second press): nothing to download again.
    if (process.platform !== "linux" || seccompEnv !== undefined || seccompInstalled(seccompUsable())) return cloned;
    try {
      const applyPath = await installSeccomp({ dataDir });
      await updateInstance(pool, (i) => ({ ...i, seccompApply: applyPath }));
      seccompNow = seccompFromInstance(applyPath);
      console.log(`crew-server: installed ${SANDBOX_RUNTIME.name}@${SANDBOX_RUNTIME.version}'s apply-seccomp (sha256 checked)`);
      return cloned;
    } catch (e) {
      console.error(`crew-server: seccomp install failed: ${(e as Error).message}`);
      return false;
    }
  });
  return {
    dataDir,
    /** Starts "Prepare this server"; null while it runs. */
    prepareServer: () => prepare.start(),
    /** Setup's last step: can each role be hired here. Only a closure; it runs when the page asks. */
    readiness: async () => ({
      ...(await readiness({
        platform: process.platform,
        has: (cmd) => hasOnPath(cmd),
        run: exitCode,
        seccomp: seccompNow,
        seccompInEnv: seccompEnv !== undefined,
        sandbox: () => checkSandbox(sandboxDir, { forbidden: [repoRoot] }),
      })),
      prepare: prepare.state(),
    }),
  };
}
