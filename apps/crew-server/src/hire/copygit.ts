// Reading an agent's working copy without running git in it. An agent can write its copy's
// .git (all but config and hooks, and the OS sandbox is the only thing stopping those), and git
// run with that folder as its repo follows the folder's config: filters, fsmonitor, url
// rewrites, core.worktree, includes. So Crew never does. Instead:
// - Node reads HEAD, refs and config itself (copyHead, copyConfigProblems), as plain files;
// - the copy's objects are taken once into a bare repo Crew owns (importCopy): after a walk of
//   its .git that refuses any symlink and anything that points elsewhere, one git run packs
//   them (reading only the objects, no commit-graph, no replace refs), and index-pack --strict
//   checks each object as Crew's repo takes it in. Every read after that is of Crew's repo only;
// - the work tree is compared with the committed tree by hashing files in Node (worktreeChanges).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, readdir, readFile, readlink, realpath, rm, rmdir, writeFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { githubRepoOfUrl, isAllowedOrigin, SANDBOX_REPO } from "@workforce/shared/sandbox";

/** Git as Crew runs it: no hooks, no fsmonitor, no transport but local files, no gc. */
export const SAFE_GIT = [
  "-c", "core.hooksPath=/dev/null",
  "-c", "core.fsmonitor=false",
  "-c", "protocol.allow=never",
  "-c", "protocol.file.allow=always",
  "-c", "protocol.ext.allow=never",
  "-c", "gc.auto=0",
  "-c", "maintenance.auto=false",
  "-c", "submodule.recurse=false",
  "-c", "core.protectHFS=true",
  "-c", "core.protectNTFS=true",
  // A commit-graph or multi-pack-index can be forged to lie about history; replace refs swap objects.
  "-c", "core.commitGraph=false",
  "-c", "core.multiPackIndex=false",
  "-c", "core.useReplaceRefs=false",
  "-c", "fetch.writeCommitGraph=false",
];

/** The environment Crew runs git with: none of the owner's own git settings, no prompts. */
export function gitEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: process.env.HOME ?? "/",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_NO_REPLACE_OBJECTS: "1",
    ...extra,
  };
}

export type GitOut = { code: number; out: string; err: string; bytes: Buffer; tooBig: boolean };
/** Git with SAFE_GIT. Output past maxBytes (default 64 MB) stops it, with tooBig set. */
export function runGit(args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; input?: Buffer | string; timeout?: number; maxBytes?: number }): Promise<GitOut> {
  return new Promise((resolve) => {
    // On Linux git also runs under a memory limit (4 GB of address space); macOS has no
    // working equivalent, so there the size checks before any unpacking are what holds.
    const [cmd, argv] = process.platform === "linux" ? ["/bin/sh", ["-c", 'ulimit -v 4194304 && exec git "$@"', "git", ...SAFE_GIT, ...args]] : ["git", [...SAFE_GIT, ...args]];
    const child = execFile(cmd as string, argv as string[], { cwd: o.cwd, env: o.env, timeout: o.timeout ?? 60_000, maxBuffer: o.maxBytes ?? 64 * 1024 * 1024, encoding: "buffer" }, (e, out, err) => {
      const code = (e as { code?: unknown } | null)?.code;
      resolve({ code: e ? (typeof code === "number" ? code : 128) : 0, out: out.toString("utf8"), err: err.toString("utf8"), bytes: out, tooBig: code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" });
    });
    if (o.input !== undefined) child.stdin?.end(o.input);
    else child.stdin?.end();
  });
}

/** Files in a .git that make git look elsewhere, or rewrite history; Crew's copies have none. */
const ELSEWHERE = ["commondir", "config.worktree", "info/grafts", "worktrees", "objects/info/alternates", "objects/info/http-alternates", "shallow"];
const MAX_GIT_ENTRIES = 200_000;

/**
 * What Claude Code's Linux sandbox can leave in a copy: empty files and empty folders, which
 * Crew takes as a rule rather than path by path, since server-side flags change which paths.
 * - Before a sandboxed command, it makes each write-denied path that doesn't exist yet as a
 *   bwrap mount point: an empty file (open "wx", mode 0444) or an empty folder. It removes them
 *   after, but not when Claude Code ends while a command still runs, or is killed.
 * - Behind its flags it also pins paths as it builds its sandbox settings, at every start, before
 *   any command: an empty objects/info/alternates, the folders remotes and branches, and an empty
 *   .claude-sandbox-noreplace folder in info, objects/info and objects/info/commit-graphs.
 *   A copy can have them before its first run. (Claude Code 2.1.329, read from the binary.)
 * - macOS's sandbox makes none.
 * An empty file or folder can't point git anywhere, so at any ELSEWHERE path one is taken, and
 * anything with content, anything inside, or a symlink is still refused. In the work tree, only
 * these two, where the commit has no such path.
 */
export const SANDBOX_PLACEHOLDERS = {
  worktree: new Set([".gitmodules", ".github"]),
};

/**
 * The empty placeholders that break git in a copy (tried with git 2.54): an empty commondir
 * (git refuses the repo), and a lock at the top of .git (config.lock stops config writes,
 * index.lock and HEAD.lock stop commits). The others are harmless, so they're left alone, and
 * Crew doesn't fight the sandbox's own mounts.
 */
const breaksGit = (name: string) => name === "commondir" || name.endsWith(".lock");

/**
 * Removes the empty placeholders that break git (breaksGit) from a copy's .git before a run: one
 * run that ended with a sandboxed command still running would break git for every later one.
 * Only directly in .git, read with lstat (a symlinked copy or .git is left alone), and only when
 * empty. Returns what it removed, relative to the copy.
 */
export async function clearSandboxLeftovers(copyDir: string): Promise<string[]> {
  const plainDir = async (p: string) => {
    const s = await lstat(p).catch(() => null);
    return !!s && s.isDirectory() && !s.isSymbolicLink();
  };
  const gitDir = join(copyDir, ".git");
  if (!(await plainDir(copyDir)) || !(await plainDir(gitDir))) return [];
  const removed: string[] = [];
  for (const name of (await readdir(gitDir)).filter(breaksGit).sort()) {
    const full = join(gitDir, name);
    const s = await lstat(full).catch(() => null);
    if (!s || s.isSymbolicLink()) continue;
    if (s.isFile()) {
      if (s.size !== 0) continue;
      await rm(full);
    } else if (s.isDirectory()) {
      if ((await readdir(full)).length !== 0) continue;
      // rmdir refuses a folder something was put in meanwhile.
      await rmdir(full);
    } else continue;
    removed.push(`.git/${name}`);
  }
  return removed;
}

/** An empty file or an empty folder, as the sandbox leaves its mount points. */
async function emptyPlaceholder(path: string): Promise<boolean> {
  const s = await lstat(path).catch(() => null);
  if (!s || s.isSymbolicLink()) return false;
  if (s.isFile()) return s.size === 0;
  if (s.isDirectory()) return (await readdir(path)).length === 0;
  return false;
}

/**
 * The copy's .git as a short listing (kind, size, mode, name), for a trial report: the copy is
 * removed after the trial, so a refused one can still be looked into. Names only, no contents.
 */
export async function gitListing(copyDir: string, max = 80): Promise<string> {
  const gitDir = join(copyDir, ".git");
  const lines: string[] = [];
  const line = async (rel: string) => {
    const s = await lstat(join(gitDir, rel)).catch(() => null);
    if (!s) return;
    const kind = s.isSymbolicLink() ? "link" : s.isDirectory() ? "dir" : s.isFile() ? "file" : "other";
    lines.push(`${kind} ${s.isFile() ? s.size : "-"} ${(s.mode & 0o7777).toString(8)} ${rel}`);
  };
  const top = await readdir(gitDir).catch(() => null);
  if (!top) return "(no .git to list)";
  for (const name of top.sort()) {
    await line(name);
    // One level into the folders that could point elsewhere, where a refusal comes from.
    if ((name === "worktrees" || name === "info" || name === "modules") && (await lstat(join(gitDir, name)).catch(() => null))?.isDirectory()) {
      for (const sub of (await readdir(join(gitDir, name)).catch(() => [])).sort().slice(0, 20)) await line(`${name}/${sub}`);
    }
    // objects/info, where alternates point git at another repo (not the objects themselves).
    if (name === "objects" && (await lstat(join(gitDir, "objects/info")).catch(() => null))?.isDirectory()) {
      await line("objects/info");
      for (const sub of (await readdir(join(gitDir, "objects/info")).catch(() => [])).sort().slice(0, 20)) await line(`objects/info/${sub}`);
    }
    if (lines.length >= max) break;
  }
  return lines.slice(0, max).join("\n");
}

/**
 * Where a copy's git data is, checked as files: the copy and its .git are plain folders, nothing
 * anywhere under .git is a symlink (a symlinked pack or object would pass off another repo's
 * data), and nothing points git elsewhere (alternates, commondir, grafts, worktrees).
 */
export async function copyGitDir(copyDir: string): Promise<{ gitDir: string; objects: string }> {
  const realDir = async (p: string, what: string) => {
    const s = await lstat(p).catch(() => null);
    if (!s || s.isSymbolicLink() || !s.isDirectory()) throw new Error(`${what} isn't a plain folder`);
  };
  await realDir(copyDir, "The copy");
  const gitDir = join(copyDir, ".git");
  await realDir(gitDir, "The copy's .git");
  const objects = join(gitDir, "objects");
  await realDir(objects, "The copy's git objects");
  if (objects.includes(":")) throw new Error("The copy's path has a colon, which git would split");
  for (const f of ELSEWHERE) {
    if (!(await lstat(join(gitDir, f)).catch(() => null))) continue;
    // Empty, it points nowhere (SANDBOX_PLACEHOLDERS); the walk below refuses any symlink on the way.
    if (await emptyPlaceholder(join(gitDir, f))) continue;
    throw new Error(`The copy's .git has ${f}, which points git at another repo or another history${f === "worktrees" ? ". Remove each worktree you made (git worktree list; git worktree remove --force <path>; then git worktree prune), keep your work on a branch in your folder itself, and hand in again" : ""}`);
  }
  let seen = 0;
  const walk = async (dir: string): Promise<void> => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (++seen > MAX_GIT_ENTRIES) throw new Error("The copy's .git holds too many files");
      const full = join(dir, e.name);
      const st = await lstat(full);
      if (st.isSymbolicLink()) throw new Error(`The copy's .git has a symlink (${full.slice(gitDir.length + 1)})`);
      if (st.isDirectory()) await walk(full);
      else if (!st.isFile()) throw new Error(`The copy's .git has something that isn't a file (${full.slice(gitDir.length + 1)})`);
    }
  };
  await walk(gitDir);
  return { gitDir, objects };
}

const SHA = /^[0-9a-f]{40}$/;
const REF = /^refs\/[A-Za-z0-9._/-]+$/;

/** The commit a copy's HEAD names, read as files; null when it has none yet. */
export async function copyHead(copyDir: string): Promise<string> {
  const { gitDir } = await copyGitDir(copyDir);
  return headIn(gitDir);
}

/**
 * The commit a copy's HEAD names, read as files, without copyGitDir's look at the whole .git: only
 * to see whether a folder holds work not handed in (wire/lean.ts pendingRepos). Nothing is taken
 * from it; the hand-in still goes through copyGitDir.
 */
export async function headOnly(copyDir: string): Promise<string> {
  const gitDir = join(copyDir, ".git");
  const s = await lstat(gitDir).catch(() => null);
  if (!s || s.isSymbolicLink() || !s.isDirectory()) throw new Error("The copy's .git isn't a plain folder");
  return headIn(gitDir);
}

async function headIn(gitDir: string): Promise<string> {
  const readSmall = async (p: string) => {
    const s = await lstat(p).catch(() => null);
    if (!s) return null;
    if (s.isSymbolicLink() || !s.isFile() || s.size > 1_000_000) throw new Error(`The copy's ${p.slice(gitDir.length + 1)} isn't a plain file`);
    return (await readFile(p, "utf8")).trim();
  };
  let ref = "HEAD";
  for (let depth = 0; depth < 5; depth++) {
    if (ref !== "HEAD" && (!REF.test(ref) || ref.includes("..") || ref.includes("//") || ref.endsWith("/") || ref.endsWith(".lock"))) throw new Error(`The copy's HEAD names an odd ref`);
    const text = await readSmall(join(gitDir, ...ref.split("/")));
    const found = text ?? (ref === "HEAD" ? null : await packedRef(gitDir, ref, readSmall));
    if (found === null) throw new Error(`The copy's ${ref} doesn't exist`);
    if (SHA.test(found)) return found;
    const m = /^ref: (\S+)$/.exec(found);
    if (!m) throw new Error(`The copy's ${ref} isn't a commit or a ref`);
    ref = m[1]!;
  }
  throw new Error("The copy's HEAD goes round in circles");
}

async function packedRef(gitDir: string, ref: string, readSmall: (p: string) => Promise<string | null>): Promise<string | null> {
  const packed = await readSmall(join(gitDir, "packed-refs"));
  for (const line of (packed ?? "").split("\n")) {
    const [sha, name] = line.trim().split(" ");
    if (name === ref && sha && SHA.test(sha)) return sha;
  }
  return null;
}

/** The only settings Crew's copies have; anything else means someone changed them. */
const ALLOWED: Record<string, RegExp> = {
  core: /^(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode)$/,
  user: /^(name|email)$/,
  'remote "origin"': /^(url|fetch|tagopt)$/,
};
const BRANCH = /^branch "[A-Za-z0-9._/-]+"$/;

/**
 * What's wrong with a copy's git settings, read as a file: an origin that isn't crew-sandbox
 * (or `workRepo`, a repo the owner opened for work, when the caller read that yes just now), or
 * any setting Crew didn't make (filters, url rewrites, includes, core.worktree, fsmonitor…).
 * With `origin`, the copy must be the read-only copy of a project Weemuu made, whose origin is
 * exactly that (integrate.ts readOrigin), and never crew-sandbox's.
 */
export async function copyConfigProblems(copyDir: string, o: { origin?: string; workRepo?: string | null } = {}): Promise<string[]> {
  const { gitDir } = await copyGitDir(copyDir);
  const path = join(gitDir, "config");
  const s = await lstat(path).catch(() => null);
  if (!s || s.isSymbolicLink() || !s.isFile() || s.size > 64_000) return ["its git settings file isn't a plain file"];
  const problems: string[] = [];
  let section = "";
  const origins: string[] = [];
  for (const raw of (await readFile(path, "utf8")).split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const head = /^\[([A-Za-z0-9.-]+)(?: "([^"\\\n]*)")?\]$/.exec(line);
    if (head) {
      section = head[2] === undefined ? head[1]!.toLowerCase() : `${head[1]!.toLowerCase()} "${head[2]}"`;
      if (!ALLOWED[section] && !BRANCH.test(section)) problems.push(`it has git settings Weemuu didn't make ([${section}])`);
      continue;
    }
    const kv = /^([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$/.exec(line);
    if (!kv || line.endsWith("\\")) {
      problems.push("its git settings file has a line Weemuu can't read");
      continue;
    }
    const key = kv[1]!.toLowerCase();
    const allowed = BRANCH.test(section) ? /^(remote|merge)$/ : ALLOWED[section];
    if (!allowed?.test(key)) {
      if (ALLOWED[section] || BRANCH.test(section)) problems.push(`it has a git setting Weemuu didn't make (${section}.${key})`);
      continue;
    }
    if (section === 'remote "origin"' && key === "url") origins.push((kv[2] ?? "").replace(/^"(.*)"$/, "$1"));
    if (section === "core" && key === "bare" && (kv[2] ?? "").trim() !== "false") problems.push("its git settings make it a bare repo");
  }
  if (o.origin !== undefined) {
    if (origins.length !== 1 || origins[0] !== o.origin) problems.push(`its origin isn't the read-only copy Weemuu made (${origins.join(", ") || "none"})`);
  } else if (origins.length !== 1 || !isAllowedOrigin(origins[0]!, o.workRepo ? [SANDBOX_REPO, o.workRepo] : [SANDBOX_REPO])) {
    problems.push(`its origin isn't ${o.workRepo ? `crew-sandbox or ${o.workRepo}` : "crew-sandbox"} (${origins.join(", ") || "none"})`);
  }
  return [...new Set(problems)];
}

/**
 * The GitHub repo (owner/name) a copy's origin names, read from its git settings as a file;
 * null when it names none (or several, or isn't a plain copy). The gate uses it to tell a copy a
 * real-repo plan step left behind (an opened repo) from crew-sandbox's, before a sandbox start.
 */
export async function copyOriginRepo(copyDir: string): Promise<string | null> {
  try {
    const { gitDir } = await copyGitDir(copyDir);
    const path = join(gitDir, "config");
    const s = await lstat(path).catch(() => null);
    if (!s || s.isSymbolicLink() || !s.isFile() || s.size > 64_000) return null;
    let section = "";
    const urls: string[] = [];
    for (const raw of (await readFile(path, "utf8")).split("\n")) {
      const line = raw.trim();
      const head = /^\[([A-Za-z0-9.-]+)(?: "([^"\\\n]*)")?\]$/.exec(line);
      if (head) {
        section = head[2] === undefined ? head[1]!.toLowerCase() : `${head[1]!.toLowerCase()} "${head[2]}"`;
        continue;
      }
      const kv = /^url\s*=\s*(.*)$/i.exec(line);
      if (kv && section === 'remote "origin"') urls.push(kv[1]!.replace(/^"(.*)"$/, "$1"));
    }
    return urls.length === 1 ? githubRepoOfUrl(urls[0]!) : null;
  } catch {
    return null;
  }
}

/** A bare repo Crew owns (made once): where a copy's objects are taken in and read. */
export async function crewRepo(dir: string, o: { borrowFrom?: string } = {}): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if (!(await lstat(join(dir, "HEAD")).catch(() => null))) {
    const made = await runGit(["init", "--quiet", "--bare", dir], { cwd: dir, env: gitEnv() });
    if (made.code !== 0) throw new Error(`Weemuu couldn't make its scratch repo: ${made.err.trim()}`);
  }
  // Crew's own objects (the shared clone's) only: what a step builds on resolves here.
  if (o.borrowFrom) await writeFile(join(dir, "objects/info/alternates"), `${o.borrowFrom}\n`);
  return dir;
}

/** Git in a repo Crew owns. */
export const gitIn = (repo: string, args: string[], o: { input?: Buffer | string; maxBytes?: number } = {}): Promise<GitOut> =>
  runGit(args, { cwd: repo, env: gitEnv({ GIT_DIR: repo }), ...o });

export type Imported = { ok: true; head: string } | { ok: false; reason: string };

/** Caps on what git may unpack from an agent's objects: per object, and all together. */
export const MAX_OBJECT_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_SNAPSHOT_BYTES = 200 * 1024 * 1024;

/** Reads a regular file without following a symlink swapped in, at most `cap` bytes. */
async function readPlain(path: string, cap: number): Promise<Buffer> {
  const fh = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new Error(`${path} isn't a plain file`);
    if (st.size > cap) throw new Error("the copy's git objects are too big");
    const data = Buffer.alloc(st.size);
    let got = 0;
    while (got < st.size) {
      const { bytesRead } = await fh.read(data, got, st.size - got, got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    return data.subarray(0, got);
  } finally {
    await fh.close();
  }
}

/**
 * Copies a copy's objects into a folder Crew owns, so git never reads the copy's own folder (an
 * agent still running could change it between a check and the read): loose objects and packs
 * only, each opened without following symlinks and checked to be a plain file. objects/info
 * (alternates and the like) and anything else is left behind.
 */
export async function snapshotObjects(objects: string, dest: string): Promise<void> {
  let total = 0;
  const top = await realpath(objects);
  const copyOne = async (rel: string) => {
    const data = await readPlain(join(objects, rel), MAX_SNAPSHOT_BYTES - total);
    total += data.length;
    await writeFile(join(dest, rel), data, { flag: "wx", mode: 0o600 });
  };
  for (const e of await readdir(objects, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    if (/^[0-9a-f]{2}$/.test(e.name) || e.name === "pack") {
      const dir = join(objects, e.name);
      const entries = await readdir(dir);
      if ((await realpath(dir)) !== join(top, e.name)) throw new Error("the copy's git objects changed while Weemuu read them");
      await mkdir(join(dest, e.name), { mode: 0o700 });
      for (const f of entries) {
        if (e.name === "pack" ? /^pack-[0-9a-f]{40}\.(pack|idx)$/.test(f) : /^[0-9a-f]{38}$/.test(f)) await copyOne(join(e.name, f));
      }
    }
  }
}

/** Reads a git varint size from a pack object header. */
function varint(buf: Buffer, at: number): { value: number; at: number } {
  let value = 0;
  let shift = 0;
  for (;;) {
    if (at >= buf.length) throw new Error("a git object is cut short");
    const b = buf[at++]!;
    value += (b & 0x7f) * 2 ** shift;
    shift += 7;
    if (!(b & 0x80)) return { value, at };
    if (shift > 49) throw new Error("a git object declares an impossible size");
  }
}

/**
 * Checks every object in a pack against the caps before git unpacks any: what an object or a
 * delta declares it unpacks to (a small pack can declare gigabytes), and the total. Inflates
 * each object's data at most to the cap.
 */
export function packProblem(buf: Buffer, caps = { object: MAX_OBJECT_BYTES, total: MAX_TOTAL_BYTES }): string | null {
  try {
    if (buf.length < 32 || buf.toString("latin1", 0, 4) !== "PACK") return "it isn't a git pack";
    const version = buf.readUInt32BE(4);
    if (version !== 2 && version !== 3) return "it's a git pack of an unknown version";
    const count = buf.readUInt32BE(8);
    let at = 12;
    let total = 0;
    for (let n = 0; n < count; n++) {
      const first = buf[at++]!;
      const type = (first >> 4) & 7;
      let size = first & 0x0f;
      if (first & 0x80) {
        const rest = varint(buf, at);
        size += rest.value * 16;
        at = rest.at;
      }
      if (type === 6) {
        while (buf[at++]! & 0x80) if (at >= buf.length) return "a git object is cut short";
      } else if (type === 7) at += 20;
      else if (type < 1 || type > 4) return "it holds an object of an unknown type";
      if (size > caps.object) return `an object declares ${size} bytes, over the ${caps.object} cap`;
      const r = inflateSync(buf.subarray(at), { info: true, maxOutputLength: caps.object + 1 }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
      if (r.buffer.length !== size) return "an object isn't the size it declares";
      at += r.engine.bytesWritten;
      let result = size;
      if (type === 6 || type === 7) {
        const base = varint(r.buffer, 0);
        const out = varint(r.buffer, base.at);
        if (base.value > caps.object || out.value > caps.object) return `a delta declares ${Math.max(base.value, out.value)} bytes, over the ${caps.object} cap`;
        result = out.value;
      }
      total += result;
      if (total > caps.total) return `its objects add up to over ${caps.total} bytes`;
    }
    return null;
  } catch (e) {
    return e instanceof RangeError || (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? "an object unpacks to more than it may" : `Weemuu couldn't read it (${e instanceof Error ? e.message : String(e)})`;
  }
}

/** Checks a snapshot's loose objects and packs against the caps (packProblem). */
async function snapshotProblem(dir: string): Promise<string | null> {
  for (const sub of await readdir(dir)) {
    for (const f of await readdir(join(dir, sub))) {
      const data = await readFile(join(dir, sub, f));
      if (sub === "pack") {
        if (f.endsWith(".pack")) {
          const p = packProblem(data);
          if (p) return `a pack in the copy: ${p}`;
        }
        continue;
      }
      let raw: Buffer;
      try {
        raw = inflateSync(data, { maxOutputLength: MAX_OBJECT_BYTES + 64 });
      } catch {
        return "a loose object in the copy unpacks to more than it may, or isn't one";
      }
      const m = /^(commit|tree|blob|tag) (\d+)\0/.exec(raw.toString("latin1", 0, 40));
      if (!m || Number(m[2]) > MAX_OBJECT_BYTES) return "a loose object in the copy isn't one, or is too big";
    }
  }
  return null;
}

/**
 * Takes the commits a copy's HEAD reaches (but not those of `haves`, which Crew has) into a
 * repo Crew owns, and says which commit HEAD is. The copy's .git is walked first (copyGitDir),
 * its objects are packed by one git run that reads nothing else of it, and index-pack --strict
 * checks every object as Crew's repo takes it in. Packs over maxBytes are refused.
 */
export async function importCopy(copyDir: string, repo: string, o: { haves?: string[]; maxBytes: number }): Promise<Imported> {
  let objects: string;
  let head: string;
  try {
    ({ objects } = await copyGitDir(copyDir));
    head = await copyHead(copyDir);
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
  // The copy's objects, copied into Crew's own folder and checked before git reads any.
  const snap = await mkdtemp(join(repo, "snapshot-"));
  let pack: GitOut;
  try {
    try {
      await snapshotObjects(objects, snap);
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    }
    const bad = await snapshotProblem(snap);
    if (bad) return { ok: false, reason: bad };
    const borrowed = await readFile(join(repo, "objects/info/alternates"), "utf8").catch(() => "");
    const env = gitEnv({ GIT_DIR: repo, GIT_OBJECT_DIRECTORY: snap, ...(borrowed.trim() ? { GIT_ALTERNATE_OBJECT_DIRECTORIES: borrowed.trim() } : {}) });
    const input = [head, ...(o.haves ?? []).map((h) => `^${h}`)].join("\n") + "\n";
    pack = await runGit(["pack-objects", "--stdout", "--revs", "--quiet"], { cwd: repo, env, input, maxBytes: o.maxBytes });
  } finally {
    await rm(snap, { recursive: true, force: true });
  }
  if (pack.tooBig) return { ok: false, reason: `the work is over ${Math.round(o.maxBytes / 1024 / 1024)} MB packed` };
  if (pack.code !== 0) return { ok: false, reason: `Weemuu couldn't pack the copy's commits: ${pack.err.trim().slice(0, 200)}` };
  const packBad = packProblem(pack.bytes);
  if (packBad) return { ok: false, reason: `the copy's commits: ${packBad}` };
  const taken = await gitIn(repo, ["index-pack", "--stdin", "--strict", "--fix-thin"], { input: pack.bytes });
  if (taken.code !== 0) return { ok: false, reason: `the copy's git objects didn't pass git's checks: ${taken.err.trim().slice(0, 200)}` };
  if ((await gitIn(repo, ["cat-file", "-e", `${head}^{commit}`])).code !== 0) return { ok: false, reason: "the copy's commit didn't come across whole" };
  return { ok: true, head };
}

const MAX_FILES = 20_000;
const MAX_BYTES = 200 * 1024 * 1024;

/**
 * Paths in the copy's work tree that differ from the committed tree (git ls-tree -r -z), by
 * hashing files in Node: new, changed (content or the executable bit), or missing. Its .git and
 * Claude Code's .claude are left out. Symlinks are compared, never followed.
 */
export async function worktreeChanges(copyDir: string, lsTree: string): Promise<string[]> {
  const committed = new Map<string, { mode: string; sha: string }>();
  for (const rec of lsTree.split("\0").filter(Boolean)) {
    const m = /^(\d{6}) \w+ ([0-9a-f]{40})\t([\s\S]+)$/.exec(rec);
    if (m) committed.set(m[3]!, { mode: m[1]!, sha: m[2]! });
  }
  const changed = new Set<string>();
  let files = 0;
  let bytes = 0;
  const blob = (data: Buffer) => createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
  const top = await realpath(copyDir);
  async function walk(dir: string, rel: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    // A folder swapped for a symlink since its lstat would list another folder: not read.
    if ((await realpath(dir)) !== (rel ? join(top, rel) : top)) throw new Error(`${rel} changed while Weemuu read it`);
    for (const e of entries) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && (e.name === ".git" || e.name === ".claude")) continue;
      // An empty mount point Claude Code's sandbox left (SANDBOX_PLACEHOLDERS), where the commit has nothing.
      if (!rel && SANDBOX_PLACEHOLDERS.worktree.has(e.name) && !committed.has(e.name) && ![...committed.keys()].some((p) => p.startsWith(`${e.name}/`)) && (await emptyPlaceholder(join(dir, e.name)))) continue;
      if (++files > MAX_FILES) throw new Error(`more than ${MAX_FILES} files`);
      const full = join(dir, e.name);
      const s = await lstat(full);
      let now: { mode: string; sha: string };
      if (s.isSymbolicLink()) now = { mode: "120000", sha: blob(Buffer.from(await readlink(full), "utf8")) };
      else if (s.isDirectory()) {
        await walk(full, path);
        continue;
      } else if (s.isFile()) {
        // Opened without following a symlink swapped in since the lstat; read as the handle says.
        const fh = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
          const st = await fh.stat();
          if (!st.isFile()) throw new Error(`${path} changed while Weemuu read it`);
          bytes += st.size;
          if (bytes > MAX_BYTES || st.size > MAX_BYTES) throw new Error("more than 200 MB of files");
          const data = Buffer.alloc(st.size);
          let got = 0;
          while (got < st.size) {
            const { bytesRead } = await fh.read(data, got, st.size - got, got);
            if (!bytesRead) break;
            got += bytesRead;
          }
          now = { mode: st.mode & 0o111 ? "100755" : "100644", sha: blob(data.subarray(0, got)) };
        } finally {
          await fh.close();
        }
      } else now = { mode: "other", sha: "" };
      const was = committed.get(path);
      if (!was || was.mode !== now.mode || was.sha !== now.sha) changed.add(path);
      committed.delete(path);
    }
  }
  try {
    await walk(copyDir, "");
  } catch (e) {
    return [`(Weemuu couldn't read every file: ${e instanceof Error ? e.message : String(e)})`];
  }
  // What's committed but gone from the work tree (submodule entries have no files to compare).
  for (const [path, v] of committed) if (v.mode !== "160000" && !path.startsWith(".claude/") && path !== ".claude") changed.add(path);
  return [...changed].sort();
}


/**
 * The owner/name a copy's origin names, from its .git/config read as text (never git in the copy):
 * https://github.com/o/n(.git), git@github.com:o/n.git, or a path ending in o/n(.git). Null when
 * there is no origin or it doesn't end in two names.
 */
export function repoOfOrigin(config: string): string | null {
  const at = config.search(/^\[remote "origin"\]\s*$/m);
  if (at < 0) return null;
  const section = config.slice(at).split(/\n(?=\[)/)[0] ?? "";
  const url = /^\s*url\s*=\s*(\S+)\s*$/m.exec(section)?.[1];
  if (!url) return null;
  const parts = url.replace(/\.git\/?$/, "").replace(/\/+$/, "").split(/[/:]/).filter(Boolean);
  const [owner, name] = parts.slice(-2);
  return owner && name && /^[\w.-]+$/.test(owner) && /^[\w.-]+$/.test(name) ? `${owner}/${name}` : null;
}
