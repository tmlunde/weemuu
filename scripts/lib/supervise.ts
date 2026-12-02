// Runs a child and starts it again when it exits with code 75 (crew-server asking for a
// restart to apply settings saved in setup). Any other exit passes up as this one's own.
// SIGTERM and SIGINT go to the child, and stop the loop.
import { spawn } from "node:child_process";

export const RESTART_CODE = 75;

export interface SuperviseOptions {
  cmd: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** More restarts than this within `windowMs` means something is wrong: stop with code 1. */
  maxRestarts?: number;
  windowMs?: number;
  log?: (line: string) => void;
}

/** Resolves with the exit code to leave with. */
export function supervise({ cmd, args, cwd, env, maxRestarts = 10, windowMs = 5 * 60_000, log = console.log }: SuperviseOptions): Promise<number> {
  const restarts: number[] = [];
  let stopping = false;
  let child: ReturnType<typeof spawn> | null = null;
  const forward = (sig: NodeJS.Signals) => {
    stopping = true;
    child?.kill(sig);
  };
  process.on("SIGTERM", forward);
  process.on("SIGINT", forward);
  return new Promise((resolve) => {
    const done = (code: number) => {
      process.off("SIGTERM", forward);
      process.off("SIGINT", forward);
      resolve(code);
    };
    const start = () => {
      child = spawn(cmd, args, { cwd, env, stdio: "inherit" });
      child.on("error", (e) => {
        log(`serve: couldn't start ${cmd}: ${e.message}`);
        done(1);
      });
      child.on("exit", (code, signal) => {
        if (code === RESTART_CODE && !stopping) {
          const t = Date.now();
          restarts.push(t);
          while (restarts.length && restarts[0]! < t - windowMs) restarts.shift();
          if (restarts.length > maxRestarts) {
            log(`serve: ${restarts.length} restarts in ${Math.round(windowMs / 1000)} s; stopping`);
            return done(1);
          }
          log("serve: restarting crew-server");
          return start();
        }
        done(code ?? (signal ? 0 : 1));
      });
    };
    start();
  });
}
