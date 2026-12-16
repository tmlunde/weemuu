// Tidy (docs/plans/tidy.md): Weemuu clears up after its own work, so the disk never fills.
// A server filled up on 15 Dec 2026 (28 GB of task and thread folders, none ever removed), and
// with 0 bytes free Claude Code lost its sign-in. Once an hour, one sweep at a time:
//   ended tasks       a day after done or dropped: what a build makes again (node_modules, .venv…)
//                     14 days after: the whole copy, only when git says nothing in it is unsaved
//   idle threads      the same, 1 and 14 days after their last word; a thread's own loose files
//                     stay while the thread is there, only its saved repo copies go
//   /tmp              Weemuu's own temp folders and the agent user's leftovers, 3 days unchanged,
//                     inside too; never a running run's own
// "Saved" means: no uncommitted or untracked file, no stash, and every branch's tip is on a
// remote branch (GitHub) or in the task's kept hand-in (<data>/handover). Anything else stays,
// and the log says why. Low on disk (under 10 % or 3 GB free), the first stage comes after an hour.
// Files the agent user made, and that Weemuu may not remove, go as that user through the sudoers
// line scripts/agent-user.sh already writes (/bin/bash), and only inside <data>/tasks or /tmp.
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { lstat, readdir, rm, statfs } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type pg from "pg";
import { gitEnv, runGit } from "../hire/copygit.ts";
import { handInDir } from "../hire/handover.ts";
import { runKeyOf, runTmpPath } from "../hire/runconfig.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const TIDY = {
  /** When an ended task's or idle thread's rebuildable folders go. */
  heavyAfterMs: DAY,
  /** The same when the disk is low. */
  heavyAfterLowMs: HOUR,
  /** When a saved copy goes whole. Never sooner, however low the disk. */
  wholeAfterMs: 14 * DAY,
  /** Temp folders in /tmp. */
  tmpAfterMs: 3 * DAY,
  /** Low: under this share free, or under this many bytes. */
  lowShare: 0.1,
  lowBytes: 3 * 2 ** 30,
};

/** Folders a build or an install makes again, by name. Never inside .git. */
export const REBUILDABLE = new Set(["node_modules", ".venv", "venv", "__pycache__", ".next", ".nuxt", ".turbo", ".parcel-cache", ".vite", ".vitest", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".svelte-kit", ".gradle", ".cache"]);
/** How deep the look for them goes, and how many folders at most per sweep root. */
const MAX_DEPTH = 6;
const MAX_DIRS = 50_000;

export interface TidyDeps {
  pool: pg.Pool;
  schema: string;
  dataDir: string;
  /** CREW_AGENT_USER's name, or null when unsandboxed runs aren't set up here. */
  agentUser: string | null;
  /** /tmp, as this machine names it; a test gives its own. */
  tmpRoot?: string;
  now?: () => number;
  /** Free and total bytes where the data folder is. */
  space?: () => Promise<{ free: number; total: number } | null>;
  /** Removes a path as the agent user; true when it is gone. */
  removeAsAgent?: (user: string, path: string) => Promise<boolean>;
  /** Removes the agent user's own entries in /tmp older than `minutes`. */
  tmpAsAgent?: (user: string, tmp: string, minutes: number) => Promise<void>;
  /** This process's uid, to know Weemuu's own temp folders; null where there is none. */
  uid?: number | null;
  log?: (line: string) => void;
}

export interface TidyReport {
  low: boolean;
  free: number | null;
  /** Paths removed, relative to the data folder or /tmp. */
  removed: string[];
  /** Copies kept whole past their time, and why. */
  kept: { path: string; why: string }[];
}

const sh = (cmd: string, args: string[]) =>
  new Promise<number>((resolve) => {
    execFile(cmd, args, { timeout: 10 * 60_000, windowsHide: true }, (e) => resolve(e ? (typeof (e as { code?: unknown }).code === "number" ? ((e as { code: number }).code) : 1) : 0));
  });

/** rm -rf as the agent user (sudo -n -u <user> /bin/bash, the sudoers line agent-user.sh writes). */
const sudoRemove = async (user: string, path: string) => (await sh("sudo", ["-n", "-u", user, "/bin/bash", "-c", 'rm -rf -- "$1"', "tidy", path])) === 0 && !existsSync(path);
/** Removes the entries at the top of $1 that user $2 owns and where nothing, inside either,
 *  changed in the last $3 minutes: a folder a run still writes in stays, however old its top. */
export const AGENT_TMP_SCRIPT = `find "$1" -mindepth 1 -maxdepth 1 -user "$2" -mmin +"$3" -print0 2>/dev/null |
  while IFS= read -r -d "" e; do
    [ -z "$(find "$e" -mmin -"$3" -print -quit 2>/dev/null)" ] && rm -rf -- "$e" 2>/dev/null
  done; exit 0`;
/** The agent user's own entries at the top of /tmp, untouched for `minutes`; nobody else's. */
const sudoTmp = async (user: string, tmp: string, minutes: number) => {
  await sh("sudo", ["-n", "-u", user, "/bin/bash", "-c", AGENT_TMP_SCRIPT, "tidy", tmp, user, String(minutes)]);
};

/** True when `path` is `root` or inside it, as written (no .. after join). */
const inside = (root: string, path: string) => {
  const r = relative(root, path);
  return r !== "" && !r.startsWith("..") && !r.startsWith(sep) && !r.split(sep).includes("..");
};

/** Every rebuildable folder under `root`, not following links, not in .git. */
export async function rebuildables(root: string): Promise<string[]> {
  const found: string[] = [];
  let seen = 0;
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || seen > MAX_DIRS) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (!e.isDirectory() || e.name === ".git") continue;
      seen++;
      const p = join(dir, e.name);
      if (REBUILDABLE.has(e.name)) found.push(p);
      else await walk(p, depth + 1);
    }
  };
  await walk(root, 0);
  return found;
}

/** The git copies a folder holds: itself, or its direct children (a -repos folder, a thread's). */
const isCopy = (dir: string) => existsSync(join(dir, ".git"));

export function createTidy(d: TidyDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const tasks = join(d.dataDir, "tasks");
  const chats = join(tasks, "_chats");
  const tmpRoot = d.tmpRoot ?? (existsSync("/tmp") ? realpathSync("/tmp") : "/tmp");
  const uid = d.uid !== undefined ? d.uid : (process.getuid?.() ?? null);
  const removeAsAgent = d.removeAsAgent ?? sudoRemove;
  const tmpAsAgent = d.tmpAsAgent ?? sudoTmp;
  const space = d.space ?? (() => statfs(d.dataDir).then((f) => ({ free: f.bavail * f.bsize, total: f.blocks * f.bsize }), () => null));
  const log = d.log ?? (() => undefined);
  let busy = false;

  /** Removes one path inside the tasks folder or /tmp: as Weemuu, then as the agent user for what is left. */
  async function remove(path: string, report: TidyReport): Promise<boolean> {
    if (!inside(tasks, path) && !inside(tmpRoot, path)) throw new Error(`tidy: ${path} is outside what it may remove`);
    await rm(path, { recursive: true, force: true }).catch(() => undefined);
    if (existsSync(path) && d.agentUser) {
      await removeAsAgent(d.agentUser, path).catch(() => false);
      await rm(path, { recursive: true, force: true }).catch(() => undefined);
    }
    const gone = !existsSync(path);
    if (gone) report.removed.push(inside(tasks, path) ? relative(d.dataDir, path) : relative(tmpRoot, path));
    else log(`tidy: couldn't remove ${path}`);
    return gone;
  }

  const git = (dir: string, args: string[]) => runGit(["-c", `safe.directory=${dir}`, "-C", dir, ...args], { cwd: dir, env: gitEnv(), timeout: 60_000, maxBytes: 4 * 2 ** 20 });

  /** Null when nothing in the copy is only here; else why it stays. */
  async function unsaved(dir: string, keeps: string[]): Promise<string | null> {
    const status = await git(dir, ["status", "--porcelain", "--untracked-files=all"]);
    if (status.code !== 0) return "git couldn't read it";
    if (status.out.trim()) return "uncommitted changes";
    const stash = await git(dir, ["rev-parse", "--verify", "--quiet", "refs/stash"]);
    if (stash.code === 0) return "a stash";
    const heads = await git(dir, ["for-each-ref", "--format=%(objectname)", "refs/heads"]);
    if (heads.code !== 0) return "git couldn't read its branches";
    const head = await git(dir, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
    const tips = new Set([...heads.out.split("\n"), head.code === 0 ? head.out : ""].map((x) => x.trim()).filter((x) => /^[0-9a-f]{40,64}$/.test(x)));
    for (const sha of tips) {
      const remote = await git(dir, ["branch", "-r", "--contains", sha, "--format=%(refname)"]);
      if (remote.code === 0 && remote.out.trim()) continue;
      let kept = false;
      for (const k of keeps) if ((await git(k, ["cat-file", "-e", `${sha}^{commit}`])).code === 0) kept = true;
      if (!kept) return `commit ${sha.slice(0, 8)} is only here`;
    }
    return null;
  }

  /** The git copies in a folder: the folder itself, or each child folder (all must be copies). */
  async function copiesIn(dir: string): Promise<{ copies: string[]; other: string[] }> {
    if (isCopy(dir)) return { copies: [dir], other: [] };
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const copies: string[] = [];
    const other: string[] = [];
    for (const e of entries) (e.isDirectory() && isCopy(join(dir, e.name)) ? copies : other).push(join(dir, e.name));
    return { copies, other };
  }

  /** The task's kept hand-ins: <data>/handover/<REF> and <REF>--<repo>. */
  async function keepsOf(ref: string): Promise<string[]> {
    const base = handInDir(d.dataDir, ref);
    const root = join(base, "..");
    const name = base.slice(root.length + 1);
    return (await readdir(root).catch(() => [] as string[])).filter((n) => n === name || n.startsWith(`${name}--`)).map((n) => join(root, n));
  }

  async function heavy(dir: string, report: TidyReport) {
    for (const p of await rebuildables(dir)) await remove(p, report);
  }

  /** Ended tasks: their copy (<ref>), their other repos (<ref>-repos) and what else they left (<ref>-*). */
  async function sweepTasks(heavyAfter: number, report: TidyReport) {
    if (!existsSync(tasks)) return;
    const names = (await readdir(tasks, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith(".")).map((e) => e.name);
    if (!names.length) return;
    // Top tasks only (a part works in its whole task's copy). Not while it, a part, or a task
    // that starts from its work is open; not while a repo is still left to ship.
    const ended = (await d.pool.query<{ ref: string; ended_at: Date }>(
      `SELECT t.ref, t.ended_at FROM ${s}.task t
        WHERE t.parent_id IS NULL AND t.state IN ('done', 'dropped') AND t.ended_at < $1
          AND t.ship_left = '[]'::jsonb
          AND NOT EXISTS (SELECT 1 FROM ${s}.task c WHERE c.parent_id = t.id AND c.state NOT IN ('done', 'dropped'))
          AND NOT EXISTS (SELECT 1 FROM ${s}.run r WHERE r.status = 'running' AND (r.task_id = t.id OR r.task_id IN (SELECT id FROM ${s}.task c WHERE c.parent_id = t.id)))
          AND NOT EXISTS (SELECT 1 FROM ${s}.task o WHERE o.state NOT IN ('done', 'dropped') AND o.came_from ->> 'taskRef' = t.ref)`,
      [new Date(now() - heavyAfter)],
    )).rows;
    for (const t of ended) {
      const top = t.ref.toLowerCase();
      const mine = names.filter((n) => n === top || n.startsWith(`${top}-`));
      for (const n of mine) await heavy(join(tasks, n), report);
      if (t.ended_at.getTime() >= now() - TIDY.wholeAfterMs) continue;
      // Whole: its copy and its -repos folder, when every copy in them is saved. Its other
      // folders (pictures, notes an agent left beside it) keep only what the first stage left.
      const keeps = await keepsOf(t.ref);
      const whole = [top, `${top}-repos`].filter((n) => names.includes(n)).map((n) => join(tasks, n));
      let why: string | null = null;
      for (const dir of whole) {
        const { copies, other } = await copiesIn(dir);
        if (other.length) why ??= `${relative(d.dataDir, other[0]!)} isn't a git copy`;
        for (const c of copies) why ??= await unsaved(c, keeps).then((w) => (w ? `${relative(d.dataDir, c)}: ${w}` : null));
      }
      if (why) {
        report.kept.push({ path: relative(d.dataDir, join(tasks, top)), why });
        continue;
      }
      // Still ended, nothing running: a fix part may have opened it since the first look.
      const still = (await d.pool.query(`SELECT 1 FROM ${s}.task t WHERE t.ref = $1 AND t.state IN ('done', 'dropped') AND NOT EXISTS (SELECT 1 FROM ${s}.task c WHERE c.parent_id = t.id AND c.state NOT IN ('done', 'dropped'))`, [t.ref])).rowCount;
      if (!still) continue;
      for (const dir of whole) await remove(dir, report);
    }
  }

  /** Threads' own folders (<data>/tasks/_chats/<id>). */
  async function sweepChats(heavyAfter: number, report: TidyReport) {
    const ids = (await readdir(chats, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && /^[0-9a-f-]{36}$/.test(e.name)).map((e) => e.name);
    if (!ids.length) return;
    const rows = new Map(
      (await d.pool.query<{ id: string; last: Date; running: boolean }>(
        `SELECT c.id, c.last_activity_at AS last, EXISTS (SELECT 1 FROM ${s}.run r WHERE r.chat_id = c.id AND r.status = 'running') AS running FROM ${s}.chat c WHERE c.id = ANY($1::uuid[])`,
        [ids],
      )).rows.map((r) => [r.id, r]),
    );
    for (const id of ids) {
      const dir = join(chats, id);
      const row = rows.get(id);
      if (row?.running) continue;
      // A thread that is gone (deleted with its task): since its folder last changed.
      const last = row ? row.last.getTime() : (await lstat(dir).then((st) => st.mtimeMs, () => now()));
      if (last >= now() - heavyAfter) continue;
      await heavy(dir, report);
      if (last >= now() - TIDY.wholeAfterMs) continue;
      const { copies } = await copiesIn(dir);
      const saved: string[] = [];
      for (const c of copies) {
        const why = await unsaved(c, []);
        if (why) report.kept.push({ path: relative(d.dataDir, c), why });
        else saved.push(c);
      }
      // A thread still there keeps its own files; one that is gone goes whole once all is saved.
      if (!row && saved.length === copies.length) await remove(dir, report);
      else for (const c of saved) if (c !== dir) await remove(c, report);
    }
  }

  /** Weemuu's own temp folders in /tmp, and the agent user's leftovers there. */
  async function sweepTmp(report: TidyReport) {
    const old = now() - TIDY.tmpAfterMs;
    const running = (await d.pool.query<{ agent_id: string; task_id: string | null; chat_id: string | null; sandboxed: boolean | null }>(`SELECT agent_id, task_id, chat_id, sandboxed FROM ${s}.run WHERE status = 'running'`)).rows;
    const busyTmp = new Set<string>();
    for (const r of running) {
      busyTmp.add(runTmpPath(d.dataDir, r.agent_id, tmpRoot));
      if (r.task_id) busyTmp.add(runTmpPath(d.dataDir, `${r.agent_id}-${runKeyOf("task", r.task_id)}`, tmpRoot));
      if (r.chat_id) busyTmp.add(runTmpPath(d.dataDir, `${r.agent_id}-${runKeyOf("chat", r.chat_id)}`, tmpRoot));
    }
    if (uid !== null) {
      for (const e of await readdir(tmpRoot, { withFileTypes: true }).catch(() => [])) {
        if (!e.isDirectory() || !/^(crew-[0-9a-f]{10}|weemuu-[A-Za-z0-9-]+)$/.test(e.name)) continue;
        const p = join(tmpRoot, e.name);
        if (busyTmp.has(p)) continue;
        const st = await lstat(p).catch(() => null);
        if (!st || st.uid !== uid || st.mtimeMs >= old) continue;
        // A folder in use changes inside, if not at its top: its entries' times too.
        const times = await Promise.all((await readdir(p).catch(() => [] as string[])).slice(0, 200).map((n) => lstat(join(p, n)).then((x) => x.mtimeMs, () => 0)));
        if (times.some((m) => m >= old)) continue;
        await remove(p, report);
      }
    }
    // The agent user's own, also while its runs are on (a busy server always has one): only
    // what nothing changed in, inside either, for tmpAfterMs.
    if (d.agentUser) await tmpAsAgent(d.agentUser, tmpRoot, Math.round(TIDY.tmpAfterMs / 60_000)).catch(() => undefined);
  }

  /** One sweep; a second call while one runs does nothing. */
  async function run(): Promise<TidyReport | null> {
    if (busy) return null;
    busy = true;
    try {
      const sp = await space().catch(() => null);
      const low = !!sp && (sp.free < TIDY.lowBytes || sp.free < sp.total * TIDY.lowShare);
      const report: TidyReport = { low, free: sp?.free ?? null, removed: [], kept: [] };
      if (low) log(`tidy: the disk is low, ${(sp!.free / 2 ** 30).toFixed(1)} GB free of ${(sp!.total / 2 ** 30).toFixed(0)} GB`);
      const heavyAfter = low ? TIDY.heavyAfterLowMs : TIDY.heavyAfterMs;
      const step = async (name: string, f: () => Promise<void>) => f().catch((e: unknown) => log(`tidy: ${name} failed: ${e instanceof Error ? e.message : String(e)}`));
      await step("tasks", () => sweepTasks(heavyAfter, report));
      await step("threads", () => sweepChats(heavyAfter, report));
      await step("temp", () => sweepTmp(report));
      if (report.removed.length) log(`tidy: removed ${report.removed.length}: ${report.removed.slice(0, 8).join(", ")}${report.removed.length > 8 ? ", …" : ""}`);
      for (const k of report.kept) log(`tidy: kept ${k.path}: ${k.why}`);
      return report;
    } finally {
      busy = false;
    }
  }

  return { run };
}
