// A plan's work comes together on one branch, plan/<8 hex>, in the shared crew-sandbox clone
// (plan section "Plan first"). Each step's agent works in its own copy, started from the plan
// branch (startStepCopy); when the step is handed in, Crew brings its commits onto the plan
// branch (integrateStep). The plan branch is what the owner reviews.
//
// A view refresh reads instead (startReadCopy): its agent's copy is a read-only copy of the
// project's clone, only with the owner's read-yes for that project, else of crew-sandbox. Its
// origin is readOrigin (no network, nothing to push to), and it hands in no commits.
//
// Crew runs this outside the sandbox, on git data an agent wrote, so it never runs git with an
// agent's .git as the repo (copygit.ts): that .git's config could run commands (filters,
// fsmonitor, url rewrites) or reach other folders (core.worktree, gitfiles). Instead:
// - a step starts with a fresh .git, cloned by Crew from the shared clone; the old one, and
//   everything else the last step left (.claude too), is deleted as files;
// - a handed-in step's commits are taken into Crew's scratch repo (importCopy: a symlink-free
//   .git, size-capped, every object checked) and read only there: it must build on what it
//   started from and bring no file it mustn't; only then does the shared clone fetch it;
// - the shared clone's checkout is never touched: the plan branch moves by update-ref, a merge
//   is built with merge-tree and commit-tree, and every move checks the tip it expects.
import { lstat, mkdir, mkdtemp, readdir, realpath, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isInside } from "@workforce/shared/sandbox";
import { copyConfigProblems, copyHead, crewRepo, gitEnv, gitIn, importCopy, runGit, type GitOut } from "./copygit.ts";
import { ownCopyPath, readsRoot, type SandboxCheck, type SandboxDir } from "./sandbox.ts";

const PLAN_BRANCH = /^plan\/[0-9a-f]{8}$/;
const AGENT_ID = /^[A-Za-z0-9-]{1,64}$/;
const STEP_ID = /^s\d{1,3}$/;
/** The most a step's new objects may weigh, packed. */
export const MAX_STEP_BYTES = 50 * 1024 * 1024;

export const isPlanBranch = (b: string): boolean => PLAN_BRANCH.test(b);

const CREW = { GIT_AUTHOR_NAME: "Crew", GIT_AUTHOR_EMAIL: "crew@crew.invalid", GIT_COMMITTER_NAME: "Crew", GIT_COMMITTER_EMAIL: "crew@crew.invalid" };

/** Git in the shared clone: Crew's own repo, made and kept by Crew and the owner. */
const shared = (dir: string, args: string[], o: { input?: Buffer } = {}) => runGit(["-C", dir, ...args], { cwd: dir, env: gitEnv(CREW), ...o });
async function must(r: Promise<GitOut>, what: string): Promise<string> {
  const out = await r;
  if (out.code !== 0) throw new Error(`Weemuu couldn't ${what}: ${out.err.trim().slice(0, 300)}`);
  return out.out.trim();
}
const rev = async (dir: string, ref: string) => {
  const r = await shared(dir, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return r.code === 0 ? r.out.trim() : null;
};

function checkNames(branch: string, agentId: string, stepId?: string) {
  if (!isPlanBranch(branch)) throw new Error(`${JSON.stringify(branch)} isn't a plan branch`);
  if (!AGENT_ID.test(agentId)) throw new Error(`${JSON.stringify(agentId)} isn't an agent id`);
  if (stepId !== undefined && !STEP_ID.test(stepId)) throw new Error(`${JSON.stringify(stepId)} isn't a step id`);
}
const short = (branch: string) => branch.slice("plan/".length);
/** Where Crew keeps what an agent's step started from (in the shared clone). */
const baseRef = (branch: string, agentId: string) => `refs/crew/bases/${short(branch)}/${agentId}`;

/**
 * Starts a step in the agent's own copy: makes the plan branch if it's new (from the shared
 * clone's HEAD), empties the folder, checks the plan branch out into it from a fresh clone of
 * the shared one kept outside it, moves that clone's .git in, and records what the step
 * starts from.
 */
export async function startStepCopy(o: {
  shared: SandboxDir;
  copyDir: string;
  branch: string;
  agentId: string;
  /**
   * A new plan branch starts here: the plan branch of the work it builds on (a task's build plan
   * on its design plan's, owner's PC-1 case, 29 Nov), when that branch is in the shared clone.
   * Else, and for a plan branch that is there already, nothing changes.
   */
  from?: string;
  /**
   * The repo the owner opened for work that `shared` is Weemuu's clone of (hire/work-clone.ts);
   * the copy's origin may then be that repo. Without it, only crew-sandbox passes.
   */
  workRepo?: string | null;
  /** Tests only: runs after the copy is emptied, before the checkout. */
  beforeCheckout?: () => Promise<void>;
}): Promise<{ base: string }> {
  checkNames(o.branch, o.agentId);
  if (o.from !== undefined && !isPlanBranch(o.from)) throw new Error(`${JSON.stringify(o.from)} isn't a plan branch`);
  const ref = `refs/heads/${o.branch}`;
  if (!(await rev(o.shared, ref))) {
    // Made only if still missing: the empty old value makes update-ref refuse otherwise.
    const from = o.from ? await rev(o.shared, `refs/heads/${o.from}`) : null;
    const head = from ?? (await must(shared(o.shared, ["rev-parse", "--verify", "HEAD^{commit}"]), "read the shared clone"));
    const made = await shared(o.shared, ["update-ref", "-m", "Crew: new plan branch", ref, head, ""]);
    if (made.code !== 0 && !(await rev(o.shared, ref))) throw new Error(`Weemuu couldn't make ${o.branch}: ${made.err.trim()}`);
  }
  const tip = (await rev(o.shared, ref))!;
  const origin = await must(shared(o.shared, ["remote", "get-url", "origin"]), "read the shared clone's origin");

  const top = await lstat(o.copyDir).catch(() => null);
  if (!top || top.isSymbolicLink() || !top.isDirectory()) throw new Error(`The copy ${o.copyDir} isn't a plain folder`);
  const old = await lstat(join(o.copyDir, ".git")).catch(() => null);
  if (old && (old.isSymbolicLink() || !old.isDirectory())) throw new Error("The copy's .git isn't a plain folder; Weemuu won't start a step in it");

  // A fresh .git, cloned by Crew next to the copy (same disk, so it can be moved in whole).
  const tmp = await mkdtemp(join(dirname(o.copyDir), ".crew-git-"));
  try {
    const fresh = join(tmp, "repo");
    await must(runGit(["clone", "--quiet", "--no-checkout", "--no-hardlinks", "--no-tags", o.shared, fresh], { cwd: tmp, env: gitEnv() }), "clone the shared sandbox");
    for (const args of [
      ["remote", "set-url", "origin", origin],
      ["config", "user.name", `Crew agent ${o.agentId}`],
      ["config", "user.email", `${o.agentId}@crew.invalid`],
    ]) await must(runGit(["-C", fresh, ...args], { cwd: tmp, env: gitEnv() }), "set up the fresh copy");
    // Everything the last step left goes, as files (rm never follows a symlink), .claude too:
    // Crew's run config lives outside the copy, and Claude Code makes what it needs again.
    for (const name of await readdir(o.copyDir)) await rm(join(o.copyDir, name), { recursive: true, force: true });
    await o.beforeCheckout?.();
    // The checkout runs with Crew's git folder, still outside the copy, so no config a run
    // could write into the copy meanwhile (filters, attributes, worktree) is ever read. Only
    // then does the folder move in; a .git that appeared meanwhile makes the move fail.
    await must(runGit(["--git-dir", join(fresh, ".git"), "--work-tree", o.copyDir, "checkout", "--quiet", "--force", "-B", o.branch, tip], { cwd: tmp, env: gitEnv() }), "check the plan branch out");
    await rename(join(fresh, ".git"), join(o.copyDir, ".git"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  const problems = await copyConfigProblems(o.copyDir, { workRepo: o.workRepo ?? null });
  if (problems.length) throw new Error(`The fresh copy isn't as Weemuu made it: ${problems.join("; ")}`);
  await must(shared(o.shared, ["update-ref", "-m", "Crew: step started", baseRef(o.branch, o.agentId), tip]), "record the step's start");
  return { base: tip };
}

/** The origin of a project's read-only copy: no network, nothing to push to. */
export const READ_ORIGIN_PREFIX = "weemuu-read-only://project/";
const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export function readOrigin(projectId: string): string {
  if (!PROJECT_ID.test(projectId)) throw new Error(`${JSON.stringify(projectId)} isn't a project id`);
  return `${READ_ORIGIN_PREFIX}${projectId}`;
}

/**
 * Starts a view refresh in the agent's own copy, as a read-only copy of a repo Crew owns: a
 * project's clone (only with the owner's read-yes, plans/steps.ts) or the shared crew-sandbox.
 * Like startStepCopy, the folder is emptied and checked out from a fresh clone kept outside it,
 * whose .git then moves in. The copy's origin is `origin` (readOrigin for a project: no
 * network, no credentials, nothing to push to); it gets no other remote and no branch of the
 * plan. Returns the commit it starts at: a refresh hands in no commits.
 */
export async function startReadCopy(o: { source: string; origin: string; copyDir: string; agentId: string; beforeCheckout?: () => Promise<void> }): Promise<{ base: string }> {
  if (!AGENT_ID.test(o.agentId)) throw new Error(`${JSON.stringify(o.agentId)} isn't an agent id`);
  const top = await lstat(o.copyDir).catch(() => null);
  if (!top || top.isSymbolicLink() || !top.isDirectory()) throw new Error(`The copy ${o.copyDir} isn't a plain folder`);
  const old = await lstat(join(o.copyDir, ".git")).catch(() => null);
  if (old && (old.isSymbolicLink() || !old.isDirectory())) throw new Error("The copy's .git isn't a plain folder; Weemuu won't start a refresh in it");
  const tmp = await mkdtemp(join(dirname(o.copyDir), ".crew-git-"));
  let base: string;
  try {
    const fresh = join(tmp, "repo");
    // From a local folder: git copies objects, never a stored credential (there are none:
    // Weemuu's clones get the token only through the environment, github.ts withGitAuth).
    await must(runGit(["clone", "--quiet", "--no-checkout", "--no-hardlinks", "--no-tags", "--single-branch", "--", o.source, fresh], { cwd: tmp, env: gitEnv() }), "copy the repo");
    for (const args of [
      ["remote", "set-url", "origin", o.origin],
      ["config", "user.name", `Crew agent ${o.agentId}`],
      ["config", "user.email", `${o.agentId}@crew.invalid`],
    ]) await must(runGit(["-C", fresh, ...args], { cwd: tmp, env: gitEnv() }), "set up the read-only copy");
    const branch = await must(runGit(["-C", fresh, "symbolic-ref", "--short", "HEAD"], { cwd: tmp, env: gitEnv() }), "read the repo's branch");
    base = await must(runGit(["-C", fresh, "rev-parse", "--verify", "HEAD^{commit}"], { cwd: tmp, env: gitEnv() }), "read the repo's commit");
    for (const name of await readdir(o.copyDir)) await rm(join(o.copyDir, name), { recursive: true, force: true });
    await o.beforeCheckout?.();
    await must(runGit(["--git-dir", join(fresh, ".git"), "--work-tree", o.copyDir, "checkout", "--quiet", "--force", "-B", branch, base], { cwd: tmp, env: gitEnv() }), "check the repo out");
    await rename(join(fresh, ".git"), join(o.copyDir, ".git"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  const problems = await copyConfigProblems(o.copyDir, o.origin.startsWith(READ_ORIGIN_PREFIX) ? { origin: o.origin } : {});
  if (problems.length) throw new Error(`The fresh copy isn't as Weemuu made it: ${problems.join("; ")}`);
  return { base };
}

/** Why a refresh's copy can't be handed in: it moved off the commit it started at. Read as files. */
export async function readCopyMoved(copyDir: string, base: string): Promise<string | null> {
  let head: string;
  try {
    head = await copyHead(copyDir);
  } catch (e) {
    return `Weemuu can't read the copy's commit: ${e instanceof Error ? e.message : String(e)}`;
  }
  return head === base ? null : `the copy has commits (${head.slice(0, 8)}, it started at ${base.slice(0, 8)}), and a refresh hands in none`;
}

/** A project repo a plan step may read, as plans/reads.ts finds it. */
export type ReadRepo = { projectId: string; repo: string; dir: string };
/** A read-only copy made beside the agent's own copy: where it is, and the commit it holds. */
export type ReadBeside = ReadRepo & { path: string; base: string };

/** The folder of a repo's read-only copy: <reads>/<project>/<repo's name>, a plain name. */
export function readBesidePath(root: string, projectId: string, repo: string, taken: Set<string> = new Set()): string {
  readOrigin(projectId);
  const name = (repo.split("/").pop() ?? "").replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[.-]+/, "").slice(0, 80) || "repo";
  let path = join(root, projectId, name);
  for (let n = 2; taken.has(path); n++) path = join(root, projectId, `${name}-${n}`);
  taken.add(path);
  return path;
}

export type Integrated =
  | { ok: true; commit: string; fastForward: boolean; files: string[] }
  | { ok: false; reason: "conflict" | "refused"; detail: string; files: string[] };

/** Instructions a later agent's Claude Code (or another agent CLI) would read from its folder. */
const INSTRUCTIONS = new Set(["claude.md", "claude.local.md", "agents.md"]);

/**
 * Why a path may not come into a plan: files a later agent's tools would load or follow from
 * its folder. Names are compared NFC-normalised and case-folded, as macOS disks see them.
 */
function notAllowed(path: string, mode: string): string | null {
  if (mode === "120000") return "a symlink";
  if (mode === "160000") return "a submodule";
  const parts = path.normalize("NFC").toLowerCase().split("/");
  const name = parts.at(-1)!;
  if (parts.includes(".claude")) return "Claude Code's settings folder";
  if (parts.includes(".git")) return "git's own folder";
  if (name === ".mcp.json") return "an MCP server list";
  if (name === ".gitmodules") return "a submodule list";
  if (name === ".gitattributes") return "git attributes (filters)";
  if (INSTRUCTIONS.has(name)) return "instructions the next agent would read";
  return null;
}

/**
 * Brings a handed-in step onto the plan branch. The copy's HEAD and objects are read without
 * its config; the step must build on what it started from, bring no file it mustn't, and weigh
 * at most MAX_STEP_BYTES. Only then is it taken into the shared clone and the plan branch
 * fast-forwarded, or merged as Crew. A conflict or a refusal leaves the plan branch as it was,
 * and a refusal takes nothing in.
 */
export async function integrateStep(o: { shared: SandboxDir; copyDir: string; branch: string; agentId: string; stepId: string; scratch: string; maxBytes?: number }): Promise<Integrated> {
  checkNames(o.branch, o.agentId, o.stepId);
  const refused = (detail: string, files: string[] = []): Integrated => ({ ok: false, reason: "refused", detail, files });
  const base = await rev(o.shared, baseRef(o.branch, o.agentId));
  if (!base) return refused(`This agent's step wasn't started from ${o.branch}.`);
  // The scratch repo borrows the shared clone's objects (Crew's own), so the step's base is there.
  const sharedObjects = await must(shared(o.shared, ["rev-parse", "--path-format=absolute", "--git-path", "objects"]), "find the shared clone's objects");
  const repo = await crewRepo(o.scratch, { borrowFrom: sharedObjects });
  const imported = await importCopy(o.copyDir, repo, { haves: [base], maxBytes: o.maxBytes ?? MAX_STEP_BYTES });
  if (!imported.ok) return refused(`Weemuu can't take the step's work in: ${imported.reason}.`);
  const step = imported.head;
  const read = (args: string[]) => gitIn(repo, args);
  if ((await read(["merge-base", "--is-ancestor", base, step])).code !== 0) return refused(`The step's history doesn't build on what it started from (${base.slice(0, 8)}); it was rewritten.`);

  const diff = await read(["diff-tree", "-r", "-z", "--no-renames", base, step]);
  if (diff.code !== 0) return refused(`Weemuu can't read the step's changes: ${diff.err.trim().slice(0, 200)}`);
  const files: string[] = [];
  const raw = diff.out.split("\0").filter((x) => x !== "");
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const mode = raw[i]!.split(" ")[1] ?? "";
    const path = raw[i + 1]!;
    const why = notAllowed(path, mode);
    if (why) return refused(`${path} isn't allowed in a plan: it's ${why}, which could change how the next agent runs.`, [path]);
    files.push(path);
  }
  files.sort();

  // Checked: the shared clone fetches the step from Crew's scratch repo (Crew's config only).
  const stepRef = `refs/crew/steps/${short(o.branch)}/${o.stepId}`;
  await must(gitIn(repo, ["update-ref", stepRef, step]), "mark the step");
  await must(shared(o.shared, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", repo, `+${stepRef}:${stepRef}`]), "take the step into the shared clone");

  const ref = `refs/heads/${o.branch}`;
  const tip = await must(shared(o.shared, ["rev-parse", "--verify", `${ref}^{commit}`]), "read the plan branch");
  if ((await shared(o.shared, ["merge-base", "--is-ancestor", tip, step])).code === 0) {
    await must(shared(o.shared, ["update-ref", "-m", `Crew: step ${o.stepId}`, ref, step, tip]), "move the plan branch");
    return { ok: true, commit: step, fastForward: true, files };
  }
  const merged = await shared(o.shared, ["merge-tree", "--write-tree", "--name-only", "--no-messages", tip, step]);
  const lines = merged.out.split("\n").filter(Boolean);
  if (merged.code === 1) return { ok: false, reason: "conflict", detail: `The step's changes conflict with ${o.branch}.`, files: lines.slice(1).sort() };
  if (merged.code !== 0) throw new Error(`git merge-tree failed: ${merged.err.trim().slice(0, 300)}`);
  const commit = await must(shared(o.shared, ["commit-tree", lines[0]!, "-p", tip, "-p", step, "-m", `Plan ${short(o.branch)}: step ${o.stepId} by ${o.agentId}`]), "make the merge");
  await must(shared(o.shared, ["update-ref", "-m", `Crew: step ${o.stepId}`, ref, commit, tip]), "move the plan branch");
  return { ok: true, commit, fastForward: false, files };
}

/**
 * The plan steps' hooks (plans/steps.ts), on the real folders: the shared clone is checked
 * again before every use, each agent's copy is <data>/sandboxes/<agentId>, and each hand-in
 * gets its own scratch repo under <data>/scratch, removed afterwards.
 *
 * The shared clone is the plan's repo's (plan "Duuni works like Claude Code", part 1): `repo`
 * null or left out is crew-sandbox's clone, as before; a repo the owner opened for work is
 * Weemuu's work clone of it (hire/work-clone.ts), fetched before a new plan branch starts.
 */
export function planBranchHooks(o: {
  sandbox: () => Promise<SandboxCheck>;
  /** Weemuu's work clone of an opened repo, made if missing and fetched when asked, then checked. */
  workClone?: (repo: string, o: { fetch?: boolean }) => Promise<SandboxCheck>;
  dataDir: string;
  reposDir?: string;
  forbidden?: string[];
}) {
  const sharedDir = async (repo?: string | null, fetch = false) => {
    const s = repo ? (o.workClone ? await o.workClone(repo, { fetch }) : { ok: false as const, reason: `Weemuu has no work clones here, so it can't work on ${repo}` }) : await o.sandbox();
    if (!s.ok) throw new Error(s.reason);
    return s.dir;
  };
  /** A project's clone, as Weemuu made it: a plain folder in the repos folder, not near Weemuu's own. */
  const projectDir = async (dir: string): Promise<string> => {
    const st = await lstat(dir).catch(() => null);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) throw new Error("The project's clone isn't a plain folder");
    const real = await realpath(dir);
    if (!o.reposDir) throw new Error("Weemuu has no repos folder, so it makes no read-only copy");
    const bound = await realpath(o.reposDir).catch(() => o.reposDir!);
    if (!isInside(real, bound) || real === bound) throw new Error("The project's clone isn't in Weemuu's repos folder");
    for (const f of o.forbidden ?? []) {
      const other = await realpath(f).catch(() => f);
      if (isInside(real, other) || isInside(other, real)) throw new Error("The project's clone is inside Weemuu's own folder");
    }
    return real;
  };
  return {
    /** A refresh's copy: the project's read-only copy with its yes, else a fresh crew-sandbox one. */
    readCopy: async (s: { agentId: string; project: { id: string; dir: string } | null }) => {
      const copyDir = ownCopyPath(o.dataDir, s.agentId);
      if (s.project) return startReadCopy({ source: await projectDir(s.project.dir), origin: readOrigin(s.project.id), copyDir, agentId: s.agentId });
      const shared = await sharedDir();
      const origin = await must(runGit(["-C", shared, "remote", "get-url", "origin"], { cwd: shared, env: gitEnv() }), "read the shared clone's origin");
      return startReadCopy({ source: shared, origin, copyDir, agentId: s.agentId });
    },
    readCopyMoved: (s: { agentId: string; base: string }) => readCopyMoved(ownCopyPath(o.dataDir, s.agentId), s.base),
    /**
     * A plan step's read-only copies beside its own (safety R1): each repo of a project whose read
     * yes the owner gave, freshly copied from the project's clone into <data>/reads/<agent>, with
     * readOrigin (no network, nothing to push to). Made again at every start, so the copy is at
     * the clone's HEAD; whatever else is in the agent's reads folder goes (a yes taken back, a
     * plan moved out). Its own copy is never touched: the work still writes there.
     */
    readsBeside: async (s: { agentId: string; repos: ReadRepo[] }): Promise<ReadBeside[]> => {
      const root = readsRoot(o.dataDir, s.agentId);
      if (!s.repos.length) {
        await rm(root, { recursive: true, force: true });
        return [];
      }
      await mkdir(root, { recursive: true, mode: 0o700 });
      const st = await lstat(root);
      if (st.isSymbolicLink() || !st.isDirectory()) throw new Error("The agent's reads folder isn't a plain folder");
      const taken = new Set<string>();
      const want = s.repos.map((r) => ({ ...r, path: readBesidePath(root, r.projectId, r.repo, taken) }));
      // What isn't wanted now goes, as files (rm never follows a symlink).
      for (const project of await readdir(root)) {
        const pdir = join(root, project);
        const keep = want.filter((w) => dirname(w.path) === pdir);
        if (!keep.length) {
          await rm(pdir, { recursive: true, force: true });
          continue;
        }
        const pst = await lstat(pdir);
        if (pst.isSymbolicLink() || !pst.isDirectory()) {
          await rm(pdir, { recursive: true, force: true });
          continue;
        }
        for (const name of await readdir(pdir)) if (!keep.some((w) => w.path === join(pdir, name))) await rm(join(pdir, name), { recursive: true, force: true });
      }
      const out: ReadBeside[] = [];
      for (const w of want) {
        await mkdir(w.path, { recursive: true, mode: 0o700 });
        const { base } = await startReadCopy({ source: await projectDir(w.dir), origin: readOrigin(w.projectId), copyDir: w.path, agentId: s.agentId });
        out.push({ ...w, base });
      }
      return out;
    },
    /** The owner took a project's read yes back: every agent's read-only copy of it goes now. */
    dropReads: async (projectId: string): Promise<void> => {
      readOrigin(projectId);
      const all = join(o.dataDir, "reads");
      for (const agent of await readdir(all).catch(() => [] as string[])) await rm(join(all, agent, projectId), { recursive: true, force: true });
    },
    /**
     * Why a Verify, Use or Retro step's copy can't be handed in (S4-commits): its HEAD moved off
     * the plan branch's tip it started at. Those steps bring no commits; read as files, never run.
     */
    tailMoved: async (s: { branch: string; agentId: string; repo?: string | null }): Promise<string | null> => {
      checkNames(s.branch, s.agentId);
      const base = await rev(await sharedDir(s.repo), baseRef(s.branch, s.agentId));
      if (!base) return `the step wasn't started from ${s.branch}`;
      const moved = await readCopyMoved(ownCopyPath(o.dataDir, s.agentId), base);
      return moved ? moved.replace("a refresh hands in none", "a Verify, Use or Retro step hands in none") : null;
    },
    /** The plan branch's tip in the shared clone, or null when it has none (process/push.ts). */
    tip: async (branch: string, repo?: string | null): Promise<string | null> => (isPlanBranch(branch) ? rev(await sharedDir(repo), `refs/heads/${branch}`) : null),
    /** The plan's repo's shared clone, or null while it isn't ready (process/push.ts pushes from it). */
    shared: (repo?: string | null) => sharedDir(repo).catch(() => null),
    /** A new plan branch in a work clone starts from GitHub's latest: fetched first. */
    stepCopy: async (s: { branch: string; agentId: string; from?: string; repo?: string | null }) => {
      let shared = await sharedDir(s.repo);
      if (s.repo && isPlanBranch(s.branch) && !(await rev(shared, `refs/heads/${s.branch}`))) shared = await sharedDir(s.repo, true);
      return startStepCopy({ shared, copyDir: ownCopyPath(o.dataDir, s.agentId), branch: s.branch, agentId: s.agentId, ...(s.from ? { from: s.from } : {}), ...(s.repo ? { workRepo: s.repo } : {}) });
    },
    integrate: async (s: { branch: string; agentId: string; stepId: string; repo?: string | null }): Promise<Integrated> => {
      const shared = await sharedDir(s.repo);
      const root = join(o.dataDir, "scratch");
      await mkdir(root, { recursive: true, mode: 0o700 });
      const scratch = await mkdtemp(join(root, "step-"));
      try {
        return await integrateStep({ shared, copyDir: ownCopyPath(o.dataDir, s.agentId), branch: s.branch, agentId: s.agentId, stepId: s.stepId, scratch });
      } finally {
        await rm(scratch, { recursive: true, force: true });
      }
    },
  };
}
