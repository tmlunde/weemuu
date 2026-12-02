// The claude processes a restart left behind (part 8, closing Step 0's doubt): markLost marks
// their runs lost and revokes their tokens, but the processes could go on working in their
// copies. Each is stopped as runClaude stops a run (SIGINT to its process group, SIGTERM after
// the grace, SIGKILL after twice that), and only while its pid is still that run's claude: before
// every signal the pid's command line must still name the runner's binary and the run's own
// session id. A pid that ended, or was reused by anything else, is left alone.
import { execFile } from "node:child_process";
import { basename } from "node:path";

export type Leftover = { id: string; pid: number | null; sessionId: string | null };

/** A pid's command line, or null when it is gone (ps -o command=, on macOS and Linux). */
export function commandOf(pid: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("ps", ["-o", "command=", "-p", String(pid)], { timeout: 5000 }, (err, out) => resolve(err ? null : out.trim() || null));
  });
}

/** Whether a command line is this run's claude: the runner's binary, and its session id as an argument. */
export function isRunsClaude(command: string | null, bin: string, sessionId: string): boolean {
  if (!command) return false;
  const words = command.split(/\s+/);
  const name = basename(bin);
  return words.some((w) => basename(w) === name || basename(w).startsWith(`${name}.`)) && words.includes(sessionId) && (words.includes("--session-id") || words.includes("--resume"));
}

export async function killLeftovers(
  lost: readonly Leftover[],
  o: { bin: string; graceMs?: number; command?: (pid: number) => Promise<string | null>; kill?: (pid: number, sig: NodeJS.Signals) => void; sleep?: (ms: number) => Promise<void>; log?: (line: string) => void },
): Promise<string[]> {
  const grace = o.graceMs ?? 10_000;
  const command = o.command ?? commandOf;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const kill =
    o.kill ??
    ((pid: number, sig: NodeJS.Signals) => {
      try {
        process.kill(-pid, sig);
      } catch {
        process.kill(pid, sig);
      }
    });
  const stopped: string[] = [];
  await Promise.all(
    lost.map(async (r) => {
      if (!r.pid || r.pid <= 1 || r.pid === process.pid || !r.sessionId) return;
      const pid = r.pid;
      const still = async () => isRunsClaude(await command(pid).catch(() => null), o.bin, r.sessionId!);
      let signalled = false;
      for (const [sig, wait] of [["SIGINT", grace], ["SIGTERM", grace], ["SIGKILL", 0]] as const) {
        if (!(await still())) break;
        try {
          kill(pid, sig);
          signalled = true;
        } catch {
          break; // Gone between the check and the signal.
        }
        if (wait) await sleep(wait);
      }
      if (signalled) {
        stopped.push(r.id);
        o.log?.(`stopped the claude a restart left running for run ${r.id} (pid ${pid})`);
      }
    }),
  );
  return stopped;
}
