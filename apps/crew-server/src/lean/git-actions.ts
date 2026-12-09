// git (docs/plans/acts.md 3): a chat's Weemuu asks weemuu to push its copy of a repo, or to open a
// pull request; weemuu does it after the owner's Allow. The agent never holds a token.
//   push           the copy's HEAD (it must be the commit named) is taken into a repo Weemuu owns
//                  (hire/copygit.ts importCopy: git never runs in the agent's folder), checked
//                  (history shared with the repo, nothing under .github/, no symlink or submodule),
//                  and described on one card: a new branch, a fast-forward, or a force push that
//                  overwrites what the owner sees. Allow pushes exactly that, with a lease on the
//                  tip the card showed (hire/git-push.ts), and the Weemuu goes on with the result.
//   pull_request   a branch on GitHub into another (the default branch when left out)
// From a task (stuck-work §13) a push goes to any branch but the default one, which ships only
// with hand_in and Ship: such as test, for a test site. The task's folder is the copy (its repo's,
// or one of <task>-repos beside it), told apart by the origin in its .git/config, read as text.
// Pictures (stuck-work §13): up to 8 PNG or JPEG files from the Weemuu's folder (look's screens),
// copied out at the ask into <data>/item-pictures/<item>, so the card shows what is pushed.
// At Read (stuck-work §13) the push or pull request asks on its own card every time, in every mode,
// and only the owner answers it (git.owner: the lead never does); Off asks the owner to raise it.
// Who asks: in Auto (the run's own mode) nothing asks: the owner's standing trust (stuck-work.md
// §10), every push, the default branch and force pushes too (with a lease on the tip it saw), and
// pull requests, each logged. In the other modes the default branch and every force push ask every
// time; otherwise, after one Allow in a thread, new branches, fast-forwards and pull requests on
// that repo in that thread run without asking (as ssh's Allow covers a server for a task). The project must be at Work or
// Ship; a lower level asks the owner to raise it, with its page.
// Every push and pull request is logged before and after (audit_event), as the broker's commands are.
// A task's run hands in with hand_in instead.
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import type pg from "pg";
import { crewRepo, gitEnv, gitIn, importCopy, runGit } from "../hire/copygit.ts";
import { leasedPush, type LeasedPush } from "../hire/git-push.ts";
import { badBranch, notHandedOver } from "../hire/handover.ts";
import { plainOnGitHub, plainTitle } from "../hire/branch-push.ts";
import { MAX_STEP_BYTES } from "../hire/integrate.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { atLeast, type Level } from "./access.ts";
import { copyName } from "./chat-repos.ts";
import type { ItemView, LeanItems } from "./items.ts";
import type { ShipGitHub } from "./ship.ts";
import { WorkError } from "./work.ts";

const SHA = /^[0-9a-f]{40}$/;
const WAIT = "End your turn now: Weemuu brings you back here with the owner's answer and what happened.";

export interface GitPush {
  action: "push";
  repo: string;
  branch: string;
  commit: string;
  /** The branch's commit on GitHub when the owner was asked; null: a new branch. */
  tip: string | null;
  force: boolean;
  isDefault: boolean;
  ahead: number;
  /** Force only: the commits on GitHub that go. */
  lost: number;
  files: number;
  /** Weemuu's own repo holding the commit. */
  keep: string;
  standing: boolean;
  /** Below Work: the owner's own card (the lead never answers it, Auto doesn't skip it). */
  owner?: boolean;
  /** From a task: its ref. */
  task?: string;
}
export interface GitPullRequest {
  action: "pull_request";
  repo: string;
  branch: string;
  base: string;
  title: string;
  body: string;
  standing: boolean;
  owner?: boolean;
}
export type GitAction = GitPush | GitPullRequest;

export interface GitActionsDeps {
  pool: pg.Pool;
  schema: string;
  items: Pick<LeanItems, "raise">;
  /** The thread's own folder (wire/lean.ts chatFolder), where use_repo put its copies. */
  chatFolder: (chatId: string) => Promise<string>;
  /** A task run's folder (wire/lean.ts runFolder): its repo's copy, the others in <folder>-repos. */
  taskFolder?: (runId: string) => Promise<string | null>;
  /** Where a card's pictures are kept: <data>/item-pictures. */
  picturesRoot?: string;
  /** Weemuu's own clone of the repo, fetched from GitHub now (hire/work-clone.ts ready). */
  shared: (repo: string) => Promise<string>;
  /** Where the commits taken in are kept: <data>/handover. */
  keepRoot: string;
  github: Pick<ShipGitHub, "connectionFor" | "writeToken" | "openPullRequest"> | null;
  remoteUrl?: (repo: string) => string;
  push?: typeof leasedPush;
  /** After a push: Weemuu's clone fetches again (hire/work-clone.ts fetchAfterMerge). */
  afterPush?: (repo: string) => Promise<void>;
  now?: () => number;
}

interface RepoRow {
  full_name: string;
  default_branch: string | null;
  pid: string;
  pname: string;
  access: Level;
}

/** A card's pictures: how many, how big, and what they must start with. */
export const PICTURES = { max: 8, bytes: 5 * 1024 * 1024 } as const;
const PICTURE_KINDS = [
  { ext: "png", type: "image/png", magic: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
  { ext: "jpg", type: "image/jpeg", magic: Buffer.from([0xff, 0xd8, 0xff]) },
] as const;
export interface CardPicture {
  n: number;
  name: string;
  type: string;
}

type Picture = { name: string; type: string; ext: string; bytes: Buffer };

/** The pictures the Weemuu named, read from its own folder (no links, nothing outside it). */
export async function readPictures(folder: string | null, raw: unknown): Promise<Picture[] | string> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > PICTURES.max || !raw.every((x) => typeof x === "string" && x.trim() && x.length <= 400)) return `pictures: up to ${PICTURES.max} paths of PNG or JPEG files in your folder, such as look's.`;
  if (!raw.length) return [];
  if (!folder) return "pictures come from your own folder, and this run has none.";
  const root = await realpath(folder);
  const out = [];
  for (const p of raw as string[]) {
    const abs = resolve(root, p.trim());
    const st = await lstat(abs).catch(() => null);
    if (!st || !st.isFile() || st.isSymbolicLink()) return `${p} isn't a file in your folder.`;
    const real = await realpath(abs);
    if (real !== root && !real.startsWith(root + sep)) return `${p} is outside your folder.`;
    if (st.size > PICTURES.bytes) return `${p} is over 5 MB.`;
    const bytes = await readFile(real);
    const kind = PICTURE_KINDS.find((k) => bytes.subarray(0, k.magic.length).equals(k.magic));
    if (!kind) return `${p} isn't a PNG or JPEG picture.`;
    out.push({ name: p.trim().split("/").pop()!.slice(0, 120), type: kind.type, ext: kind.ext, bytes });
  }
  return out;
}

/** The origin a copy's .git/config names (read as text: git never runs in an agent's folder). */
async function originOf(dir: string): Promise<string | null> {
  const conf = await readFile(join(dir, ".git", "config"), "utf8").catch(() => "");
  const m = /\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/.exec(conf);
  return m ? m[1]! : null;
}
const sameRepo = (url: string | null, repo: string) => !!url && url.toLowerCase().replace(/\.git$/, "").endsWith(`/${repo.toLowerCase()}`);

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const short = (sha: string) => sha.slice(0, 7);

export function createGitActions(d: GitActionsDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const push = d.push ?? leasedPush;
  const remoteUrl = d.remoteUrl ?? ((r: string) => `https://github.com/${r}.git`);

  async function log(e: Pick<NewEntry, "action" | "summary" | "details" | "agentId" | "runId" | "actorType" | "actorId"> & { repo: string }): Promise<void> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      const { repo, ...rest } = e;
      await appendInTransaction(c, [{ ...rest, at: new Date(now()).toISOString(), taskId: null, targetType: "repo", targetId: repo, decision: null, source: "crew", sourceId: null }]);
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      c.release();
    }
  }

  async function repoRow(name: string): Promise<RepoRow | null> {
    return (await d.pool.query<RepoRow>(
      `SELECT r.full_name, r.default_branch, p.id AS pid, p.name AS pname, p.access FROM ${s}.repo r JOIN ${s}.project p ON p.id = r.project_id WHERE lower(r.full_name) = lower($1) AND NOT p.example LIMIT 1`,
      [name],
    )).rows[0] ?? null;
  }

  const agentName = async (id: string) => (await d.pool.query<{ name: string }>(`SELECT name FROM ${s}.agent WHERE id = $1`, [id])).rows[0]?.name ?? "A Weemuu";

  /** An earlier Allow in this thread on this repo that covers what isn't risky. */
  /** Whether the run works in Auto (its own row's mode: the thread's mode, else its Weemuu's). */
  async function inAuto(runId: string): Promise<boolean> {
    return (await d.pool.query<{ mode: string | null }>(`SELECT mode FROM ${s}.run WHERE id = $1 AND status = 'running'`, [runId])).rows[0]?.mode === "auto";
  }

  async function standing(chatId: string, repo: string): Promise<boolean> {
    return !!(await d.pool.query(`SELECT 1 FROM ${s}.item WHERE kind = 'git' AND state = 'yes' AND chat_id = $1 AND lower(payload->'git'->>'repo') = lower($2) AND (payload->'git'->>'standing')::boolean LIMIT 1`, [chatId, repo])).rowCount;
  }

  /** Raises the ask, or puts this one in place of the one waiting for the same branch. */
  async function ask(caller: { runId: string; agentId: string }, at: { chatId: string; taskRef: string | null }, projectId: string, a: GitAction, title: string, why: string, pics: Picture[]): Promise<string> {
    const chatId = at.chatId;
    const pictures: CardPicture[] = pics.map((p, i) => ({ n: i + 1, name: p.name, type: p.type }));
    const waiting = (await d.pool.query<{ id: string }>(
      `SELECT id FROM ${s}.item WHERE kind = 'git' AND state IN ('open', 'undone') AND chat_id = $1 AND lower(payload->'git'->>'repo') = lower($2) AND payload->'git'->>'branch' = $3 AND payload->'git'->>'action' = $4 LIMIT 1`,
      [chatId, a.repo, a.branch, a.action],
    )).rows[0];
    const id = waiting
      ? (await d.pool.query(`UPDATE ${s}.item SET title = $2, why = $3, payload = $4 WHERE id = $1`, [waiting.id, title, why, JSON.stringify({ git: a, pictures })]), waiting.id)
      : (await d.items.raise({ kind: "git", title, why, agentId: caller.agentId, runId: caller.runId, chatId, projectId, ...(at.taskRef ? { taskRef: at.taskRef } : {}), payload: { git: a, pictures } })).id;
    // The card's pictures, as they were when it asked: the card shows these, whatever the folder holds later.
    if (d.picturesRoot) {
      const dir = join(d.picturesRoot, id);
      await rm(dir, { recursive: true, force: true });
      if (pics.length) {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        for (const [i, p] of pics.entries()) await writeFile(join(dir, `${i + 1}.${p.ext}`), p.bytes, { mode: 0o600 });
      }
    }
    return id;
  }

  async function pushAsk(caller: { runId: string; agentId: string }, where: { chatId: string; copy: string | null; task: string | null }, r: RepoRow, body: Record<string, unknown>): Promise<{ action: GitPush } | { message: string; shown: string }> {
    const chatId = where.chatId;
    const branch = typeof body.branch === "string" ? body.branch.trim() : "";
    const commit = typeof body.commit === "string" ? body.commit.trim().toLowerCase() : "";
    if (!branch || badBranch(branch)) throw new WorkError("bad_input", "branch", "branch: a branch name, such as test or fix/sunrise.");
    if (!SHA.test(commit)) throw new WorkError("bad_input", "commit", "commit: the full 40-character id of your copy's HEAD (git rev-parse HEAD).");
    const copy = where.copy ?? join(await d.chatFolder(chatId), copyName(r.full_name));
    if (!existsSync(join(copy, ".git"))) return { shown: "no copy", message: where.task ? `Your task has no copy of ${r.full_name}.` : `You have no copy of ${r.full_name} here. Call use_repo with ${r.full_name} first, then commit in it.` };
    const reached = await d.shared(r.full_name).catch((e: unknown) => e as Error);
    if (reached instanceof Error) return { shown: "not pushed", message: `${reached.message.slice(0, 300)}. Tell the owner in one line: its GitHub connection may not reach ${r.full_name}.` };
    const shared = reached;
    const sg = (args: string[]) => runGit(["-C", shared, ...args], { cwd: shared, env: gitEnv() });
    const objects = (await sg(["rev-parse", "--path-format=absolute", "--git-path", "objects"])).out.trim();
    const haves = (await sg(["for-each-ref", "--format=%(objectname)", "refs/remotes/origin", "refs/heads"])).out.split("\n").filter((x) => SHA.test(x));
    const keep = join(d.keepRoot, `git-${chatId}-${copyName(r.full_name)}-${commit.slice(0, 12)}`);
    await rm(keep, { recursive: true, force: true });
    const repo = await crewRepo(keep, { borrowFrom: objects });
    const no = async (message: string) => (await rm(keep, { recursive: true, force: true }), { shown: "not pushed", message });
    const got = await importCopy(copy, repo, { haves, maxBytes: MAX_STEP_BYTES });
    if (!got.ok) return no(`Weemuu can't take your commit in: ${got.reason}.`);
    if (got.head !== commit) return no(`Your copy's HEAD is ${short(got.head)}, not ${short(commit)}. Check out what you want pushed, then ask again.`);
    const rev = async (ref: string) => {
      const out = (await sg(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).out.trim();
      return SHA.test(out) ? out : null;
    };
    const defaultBranch = r.default_branch ?? ((await sg(["symbolic-ref", "--quiet", "--short", "HEAD"])).out.trim() || "main");
    const tip = await rev(`refs/remotes/origin/${branch}`);
    if (tip === commit) return no(`${branch} on GitHub is at ${short(commit)} already: nothing to push.`);
    const ff = tip ? (await gitIn(repo, ["merge-base", "--is-ancestor", tip, commit])).code === 0 : true;
    if (!ff && body.force !== true) return no(`${branch} on GitHub has commits your ${short(commit)} doesn't (it's at ${short(tip!)}). Rebase on origin/${branch} and ask again, or ask with force true to overwrite them: the owner sees what goes.`);
    const force = !ff;
    const main = await rev(`refs/remotes/origin/${defaultBranch}`);
    const base = tip ?? (main ? (await gitIn(repo, ["merge-base", main, commit])).out.trim() : "");
    if (!SHA.test(base)) return no(`Your commit doesn't share history with ${r.full_name}'s ${defaultBranch}.`);
    const tree = await gitIn(repo, ["diff-tree", "-r", "-z", "--no-renames", base, commit]);
    if (tree.code !== 0) return no("Weemuu can't read your commit's changes.");
    const raw = tree.out.split("\0").filter((x) => x !== "");
    let files = 0;
    for (let i = 0; i + 1 < raw.length; i += 2) {
      files++;
      const why = notHandedOver(raw[i + 1]!, raw[i]!.split(" ")[1] ?? "");
      if (why) return no(`${raw[i + 1]} can't be pushed: it's ${why}. Take it out of your commit, then ask again.`);
    }
    const count = async (range: string) => Number((await gitIn(repo, ["rev-list", "--count", range])).out.trim()) || 0;
    const isDefault = branch === defaultBranch;
    if (isDefault && where.task) return no(`${branch} is the default branch: from a task it ships with hand_in and the owner's Ship. Push to another branch, such as test.`);
    return { action: { action: "push", repo: r.full_name, branch, commit, tip, force, isDefault, ahead: await count(`${base}..${commit}`), lost: force ? await count(`${commit}..${tip}`) : 0, files, keep, standing: !isDefault && !force && !where.task, ...(where.task ? { task: where.task } : {}) } };
  }

  function words(who: string, a: GitAction, why: string, defaultBranch: string, pictures = 0): { title: string; why: string } {
    const lines = why ? [why] : [];
    if (a.owner) lines.push(`The project is at Read, so this asks you each time, and only you answer it.`);

    if (a.action === "pull_request") {
      lines.push(`From ${a.branch} into ${a.base}: "${a.title}".`);
      lines.push(`Allow also lets ${who} push new branches and pull requests on ${a.repo} in this conversation without asking; ${defaultBranch} and force pushes ask every time.`);
      return { title: `${who} wants to open a pull request on ${a.repo}`, why: lines.join(" ") };
    }
    if (a.isDefault) lines.push(`This changes ${a.branch}, the default branch: what's live.`);
    if (a.force) lines.push(`This overwrites ${a.branch}: ${plural(a.lost, "commit")} on GitHub go, ${plural(a.ahead, "commit")} come in. Weemuu pushes only if ${a.branch} is still at ${short(a.tip!)}.`);
    else if (a.tip) lines.push(`${a.branch} moves on from ${short(a.tip)} to ${short(a.commit)}: ${plural(a.ahead, "new commit")}.`);
    else lines.push(`A new branch at ${short(a.commit)}${a.ahead ? `, ${plural(a.ahead, "commit")} beyond ${defaultBranch}` : `, the same as ${defaultBranch}`}.`);
    if (a.files) lines.push(`${plural(a.files, "file")} change.`);
    if (a.standing) lines.push(`Allow also lets ${who} push new branches and pull requests on ${a.repo} in this conversation without asking; ${defaultBranch} and force pushes ask every time.`);
    lines.push(pictures ? `${plural(pictures, "screenshot")} of what is pushed, below.` : "No screenshots came with it.");
    const title = a.force ? `${who} wants to force-push ${a.branch} on ${a.repo}` : a.tip ? `${who} wants to push ${plural(a.ahead, "commit")} to ${a.branch} on ${a.repo}` : `${who} wants to make the branch ${a.branch} on ${a.repo}`;
    return { title, why: lines.join(" ") };
  }

  /** Does it: the push or the pull request, logged before and after. Words for the Weemuu. */
  async function run(a: GitAction, by: { agentId: string | null; runId: string | null }): Promise<{ ok: boolean; words: string }> {
    const actor = { actorType: "system" as const, actorId: "weemuu", agentId: by.agentId, runId: by.runId };
    const what = a.action === "push" ? `${a.force ? "force-push" : "push"} ${short(a.commit)} to ${a.branch}` : `open a pull request ${a.branch} → ${a.base}`;
    if (!d.github) return { ok: false, words: `Weemuu has no GitHub connection here, so it didn't ${what}.` };
    const c = await d.github.connectionFor(a.repo).catch(() => null);
    if (!c) return { ok: false, words: `No GitHub App connection of Weemuu's can write ${a.repo}, so it didn't ${what}. Tell the owner in one line: they add the repo to the GitHub App on Connections.` };
    await log({ ...actor, repo: a.repo, action: "git.started", summary: `Weemuu starts to ${what} on ${a.repo}`, details: { git: { ...a, keep: undefined } } });
    try {
      if (a.action === "push") {
        const token = await d.github.writeToken(c, a.repo);
        const got: LeasedPush = await push({ repo: a.keep, url: remoteUrl(a.repo), token, commit: a.commit, branch: a.branch, tip: a.tip });
        await log({ ...actor, repo: a.repo, action: got.ok ? "git.pushed" : "git.refused", summary: got.ok ? `Weemuu pushed ${short(a.commit)} to ${a.branch} on ${a.repo}${a.force ? " (forced)" : ""}` : `GitHub didn't take the push to ${a.branch} on ${a.repo}: ${got.code}`, details: got.ok ? { commit: a.commit, branch: a.branch, tip: a.tip, force: a.force } : { code: got.code, detail: got.detail } });
        if (!got.ok) {
          return { ok: false, words: got.code === "moved" ? `${a.branch} changed on GitHub after the owner was asked, so Weemuu didn't push: nothing they didn't see was overwritten. Look at what's there now (use_repo gives your copy as it was; ask the owner if you need a fresh one).` : `GitHub refused the push to ${a.branch}: ${got.detail}.${got.code === "refused" ? " The branch may be protected on GitHub." : ""}` };
        }
        await d.afterPush?.(a.repo).catch(() => undefined);
        await rm(a.keep, { recursive: true, force: true }).catch(() => undefined);
        return { ok: true, words: `Weemuu pushed ${short(a.commit)} to ${a.branch} on ${a.repo}${a.force ? ", overwriting what was there" : ""}.` };
      }
      const who = by.agentId ? await agentName(by.agentId) : "A Weemuu";
      const pr = await d.github.openPullRequest(c, { repo: a.repo, head: a.branch, base: a.base, title: plainTitle(a.title), body: [plainOnGitHub(a.body), "", `Opened by Weemuu for ${plainOnGitHub(who)}, after the owner's yes.`].join("\n") });
      await log({ ...actor, repo: a.repo, action: "git.pull_request", summary: `Weemuu ${pr.existed ? "found" : "opened"} pull request #${pr.number} on ${a.repo}: ${a.branch} → ${a.base}`, details: { number: pr.number, url: pr.url } });
      return { ok: true, words: `Weemuu ${pr.existed ? "found the open" : "opened"} pull request #${pr.number}: ${pr.url}` };
    } catch (e) {
      const why = (e as Error).message.slice(0, 200);
      await log({ ...actor, repo: a.repo, action: "git.refused", summary: `Weemuu couldn't ${what} on ${a.repo}`, details: { why } }).catch(() => undefined);
      return { ok: false, words: `Weemuu couldn't ${what}: ${why}` };
    }
  }

  return {
    /** The git tool: checks, then asks the owner or (an earlier Allow covers it) does it now. */
    async git(caller: { runId: string; agentId: string }, ctx: { chatId: string | null; taskRef: string | null }, body: Record<string, unknown>): Promise<{ message: string; shown: string; itemId?: string }> {
      if (!ctx.chatId) throw new WorkError("bad_state", null, "git is for a conversation or a task's thread.");
      if (ctx.taskRef && body.action !== "push") throw new WorkError("bad_state", null, "In a task, a pull request comes with hand_in. git pushes a branch, such as test.");
      const name = typeof body.repo === "string" ? body.repo.trim() : "";
      const r = name ? await repoRow(name) : null;
      if (!r) return { shown: `${name || "no repo"}: not Weemuu's`, message: `${name || "That"} isn't one of Weemuu's repos.${ctx.taskRef ? "" : " Call use_repo with no repo for the list."}` };
      const who = await agentName(caller.agentId);
      const why = typeof body.why === "string" ? body.why.trim().slice(0, 600) : "";
      // A task's copy: its folder or one beside it in <folder>-repos, whichever is this repo's.
      let copy: string | null = null;
      let folder: string | null;
      if (ctx.taskRef) {
        folder = d.taskFolder ? await d.taskFolder(caller.runId) : null;
        if (!folder) throw new WorkError("bad_state", null, "This run has no task folder.");
        const others = join(`${folder}-repos`, r.full_name.split("/").pop()!);
        copy = sameRepo(await originOf(folder), r.full_name) ? folder : sameRepo(await originOf(others), r.full_name) ? others : null;
        if (!copy) return { shown: "no copy", message: `Your task has no copy of ${r.full_name}.` };
      } else folder = await d.chatFolder(ctx.chatId);
      const pics = await readPictures(folder, body.pictures);
      if (typeof pics === "string") throw new WorkError("bad_input", "pictures", pics);
      if (r.access === "off") {
        // The option sets the level itself (lean/items.ts levelOption), so the answer is what it says.
        const item = await d.items.raise({ kind: "question", title: `${who} wants to push to ${r.full_name}, but ${r.pname} is Off.`, why: `${why ? `${why} ` : ""}Pushing needs the team to see the project: at Read each push asks you, at Work they push in this conversation. Set it to Work sets ${r.pname} to Work now (Undo sets it back); then ${who} asks for the push itself.`, agentId: caller.agentId, runId: caller.runId, chatId: ctx.chatId, projectId: r.pid, payload: { options: ["Set it to Work", "Not now"], recommended: 0, level: { projectId: r.pid, option: 0, to: "work" }, link: { label: `Open ${r.pname}`, href: `/project.html?id=${encodeURIComponent(r.pid)}` } } });
        return { itemId: item.id, shown: "asked you for Work", message: `${r.pname} is at ${r.access}, so pushing needs the owner to set it to Work. Weemuu asked them; their yes sets it, then call git again. ${WAIT}` };
      }
      // Below Work: the owner's own card, each time (stuck-work §13).
      const owner = !atLeast(r.access, "work");
      const defaultBranch = r.default_branch ?? "main";
      let a: GitAction;
      if (body.action === "push") {
        const got = await pushAsk(caller, { chatId: ctx.chatId, copy, task: ctx.taskRef }, r, body);
        if (!("action" in got)) return got;
        a = owner ? { ...got.action, owner: true, standing: false } : got.action;
      } else if (body.action === "pull_request") {
        const branch = typeof body.branch === "string" ? body.branch.trim() : "";
        const base = typeof body.base === "string" && body.base.trim() ? body.base.trim() : defaultBranch;
        const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
        if (!branch || badBranch(branch) || badBranch(base) || branch === base) throw new WorkError("bad_input", "branch", "branch: the branch on GitHub with your work; base: where it goes (left out: the default branch).");
        if (!title) throw new WorkError("bad_input", "title", "title: the pull request's title.");
        a = { action: "pull_request", repo: r.full_name, branch, base, title, body: typeof body.body === "string" ? body.body.trim().slice(0, 4000) : "", standing: !owner, ...(owner ? { owner: true } : {}) };
      } else throw new WorkError("bad_input", "action", "action: push or pull_request.");
      if (!owner && (await inAuto(caller.runId))) {
        const done = await run(a, caller);
        return { shown: done.ok ? "done" : "not done", message: `${done.words} (You work in Auto: the owner lets you push without asking.)` };
      }
      if (a.standing && (await standing(ctx.chatId, r.full_name))) {
        const done = await run(a, caller);
        return { shown: done.ok ? "done" : "not done", message: `${done.words} (The owner's Allow in this conversation covers this.)` };
      }
      const w = words(who, a, why, defaultBranch, pics.length);
      const item = await ask(caller, { chatId: ctx.chatId, taskRef: ctx.taskRef }, r.pid, a, w.title, w.why, pics);
      return { itemId: item, shown: a.action === "push" && (a.isDefault || a.force) ? `asked you: ${a.force ? "force push" : a.branch}` : "asked you", message: `Weemuu asked the owner, with exactly what will happen. ${WAIT}` };
    },
    /** After the owner's Allow (wire/lean.ts resume): makes it once; the words go to the Weemuu. */
    async allowed(item: ItemView): Promise<{ ok: boolean; words: string }> {
      const a = (item.payload as { git?: GitAction }).git;
      if (!a || (a.action !== "push" && a.action !== "pull_request")) return { ok: false, words: "This ask lost what it was for." };
      return run(a, { agentId: item.agent?.id ?? null, runId: null });
    },
  };
}

export type GitActions = ReturnType<typeof createGitActions>;
