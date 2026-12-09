// A follow-on task builds on the work it came from (docs/plans/stuck-work.md §7). EAR-3, proposed
// in EAR-1.3's thread, started from main, without any of EAR-1's work. A task made from a proposal
// in another task's thread (task.came_from.taskRef) now starts its new copy from that task's copy:
// its last commit, fetched from the folder on this machine (no network), on the new task's own
// branch. A note in the copy's .git says so to every later turn of its Weemuu.
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gitEnv, runGit } from "../hire/copygit.ts";

const NOTE = "weemuu-started-from";

export type StartFrom = { ok: true; commit: string } | { ok: false; reason: string };

/** Moves a new copy's branch to the source copy's last commit; the copy must be fresh (nothing of its own yet). */
export async function startFrom(copy: string, source: string, sourceRef: string): Promise<StartFrom> {
  if (!existsSync(join(source, ".git"))) return { ok: false, reason: `${sourceRef} has no copy on this machine` };
  const git = (...a: string[]) => runGit(["-C", copy, ...a], { cwd: copy, env: gitEnv(), timeout: 120_000 });
  const f = await git("fetch", "--quiet", "--no-tags", "--no-recurse-submodules", source, "HEAD");
  if (f.code !== 0) return { ok: false, reason: `fetching ${sourceRef}'s work failed: ${f.err.trim().slice(0, 160)}` };
  const r = await git("reset", "--quiet", "--hard", "FETCH_HEAD");
  if (r.code !== 0) return { ok: false, reason: `moving to ${sourceRef}'s work failed: ${r.err.trim().slice(0, 160)}` };
  const c = await git("rev-parse", "--short=9", "HEAD");
  const commit = c.out.trim();
  await writeFile(join(copy, ".git", NOTE), `${sourceRef} ${commit}\n`, { mode: 0o640 });
  return { ok: true, commit };
}

/** The line a later turn reads: which task's work its copy started from; null when it started from the repo's default branch. */
export async function startedFromLine(copy: string): Promise<string | null> {
  const raw = await readFile(join(copy, ".git", NOTE), "utf8").catch(() => null);
  const m = raw?.trim().match(/^([A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(?:\.[0-9]{1,2})?) ([0-9a-f]{7,40})$/);
  return m ? `This task builds on ${m[1]}'s work: your copy started from its last commit (${m[2]}), not from the default branch. Keep that work; build on it.` : null;
}
