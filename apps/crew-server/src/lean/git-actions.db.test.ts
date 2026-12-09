// The git tool (docs/plans/acts.md 3) against real git: a bare repo for GitHub, Weemuu's clone of
// it, and a thread's copy made as use_repo makes it. Weemuu asks with exactly what will happen,
// pushes only after the Allow, and only over what the owner saw.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { Secret } from "../secret.ts";
import { copyName } from "./chat-repos.ts";
import { createAccess } from "./access.ts";
import { createGitActions } from "./git-actions.ts";
import { createItems } from "./items.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8" }).trim();
const REPO = "example-org/earnest.io";

describe.skipIf(!testDatabaseUrl)("the git tool", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let items: ReturnType<typeof createItems>;
  let gitActions: ReturnType<typeof createGitActions>;
  let deps: () => Parameters<typeof createGitActions>[0];
  let dir: string, gh: string, shared: string, copy: string;
  let chat: string, project: string;
  const prs: { head: string; base: string; title: string }[] = [];
  const caller = { runId: "", agentId: "" };
  const at = (branch: string) => {
    try {
      return git(gh, "rev-parse", `refs/heads/${branch}`);
    } catch {
      return null;
    }
  };
  /** A commit in the thread's copy, on its HEAD. */
  const commit = async (file: string, text: string) => {
    await mkdir(join(copy, file, ".."), { recursive: true });
    await writeFile(join(copy, file), text);
    git(copy, "add", "-A");
    git(copy, "commit", "-q", "-m", `${file}: ${text}`);
    return git(copy, "rev-parse", "HEAD");
  };
  const ctx = () => ({ chatId: chat, taskRef: null });
  const lastAsk = async () => (await items.list()).open.find((i) => i.kind === "git")!;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    items = createItems({ pool: db.pool, schema: s });
    dir = await mkdtemp(join(tmpdir(), "git-tool-"));
    // GitHub: main with two commits, and dev.
    gh = join(dir, "gh.git");
    git(dir, "init", "-q", "--bare", gh);
    git(dir, "init", "-q", "seed");
    const seed = join(dir, "seed");
    await writeFile(join(seed, "README.md"), "earnest.io\n");
    git(seed, "add", "-A");
    git(seed, "commit", "-q", "-m", "one");
    git(seed, "branch", "dev");
    git(seed, "commit", "-q", "--allow-empty", "-m", "two");
    git(seed, "push", "-q", gh, "main", "dev");
    // Weemuu's clone, as hire/work-clone.ts keeps it: no checkout, GitHub's branches as origin/*.
    shared = join(dir, "work");
    git(dir, "clone", "-q", "--no-checkout", gh, shared);
    git(shared, "fetch", "-q", "origin", "+refs/heads/*:refs/remotes/origin/*");
    // The thread's copy, as use_repo makes it.
    const folder = join(dir, "chat");
    await mkdir(folder);
    copy = join(folder, copyName(REPO));
    git(dir, "clone", "-q", "--no-hardlinks", "--no-tags", shared, copy);
    git(copy, "fetch", "-q", "--no-tags", shared, "+refs/remotes/origin/*:refs/remotes/origin/*");
    git(copy, "remote", "set-url", "origin", gh);
    prs.length = 0;
    deps = () => ({
      pool: db.pool,
      schema: s,
      items,
      chatFolder: async () => folder,
      shared: async () => (git(shared, "fetch", "-q", "origin", "+refs/heads/*:refs/remotes/origin/*"), shared),
      keepRoot: join(dir, "handover"),
      remoteUrl: () => gh,
      github: {
        connectionFor: async () => ({ id: "c1" }) as never,
        writeToken: async () => new Secret("t"),
        openPullRequest: async (_c: unknown, pr: { head: string; base: string; title: string }) => (prs.push({ head: pr.head, base: pr.base, title: pr.title }), { url: "https://github.com/example-org/earnest.io/pull/7", number: 7, existed: false }),
      },
    });
    gitActions = createGitActions(deps());
    caller.agentId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0]!.id;
    caller.runId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, status) VALUES ($1, 'chat', 'running') RETURNING id`, [caller.agentId])).rows[0]!.id;
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'work') RETURNING id`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name, default_branch) VALUES ($1, 0, $2, 'main')`, [project, REPO]);
    chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('eu-b-photon02: what the check found') RETURNING id`)).rows[0]!.id;
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it("the screenshot's ask: a test branch from main asks once, with what happens; Allow makes it; the next new branch doesn't ask", async () => {
    git(copy, "switch", "-q", "-c", "test");
    const head = git(copy, "rev-parse", "HEAD");
    const got = await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "test", commit: head, why: "A test branch for EAR-1." });
    expect(got.message).toMatch(/^Weemuu asked the owner/);
    expect(at("test")).toBeNull();
    const ask = await lastAsk();
    expect(ask).toMatchObject({ kind: "git", chatId: chat, title: "Duuni wants to make the branch test on example-org/earnest.io" });
    expect(ask.why).toBe(`A test branch for EAR-1. A new branch at ${head.slice(0, 7)}, the same as main. Allow also lets Duuni push new branches and pull requests on example-org/earnest.io in this conversation without asking; main and force pushes ask every time. No screenshots came with it.`);
    await items.answer(ask.id, { choice: "yes" }, "web");
    expect(await gitActions.allowed((await items.get(ask.id))!)).toEqual({ ok: true, words: `Weemuu pushed ${head.slice(0, 7)} to test on example-org/earnest.io.` });
    expect(at("test")).toBe(head);
    // A push stays pushed.
    await expect(items.undo(ask.id, "web")).rejects.toMatchObject({ code: "answered" });
    // Covered by that Allow: a new commit on test, and a pull request.
    const next = await commit("src/sun.ts", "export const sun = 1;\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "test", commit: next })).message).toMatch(/^Weemuu pushed .* to test .*covers this/);
    expect(at("test")).toBe(next);
    expect((await gitActions.git(caller, ctx(), { action: "pull_request", repo: REPO, branch: "test", title: "Sun" })).message).toMatch(/opened pull request #7/);
    expect(prs).toEqual([{ head: "test", base: "main", title: "Sun" }]);
  });

  it("main asks every time, even after an Allow, and says it's what's live", async () => {
    await db.pool.query(`INSERT INTO ${s}.item (kind, chat_id, title, payload, state, answer, answered_at, answered_by) VALUES ('git', $1, 'earlier', $2, 'yes', '{"choice":"yes"}', now(), 'owner')`, [chat, JSON.stringify({ git: { action: "push", repo: REPO, branch: "old", standing: true } })]);
    const head = await commit("hotfix.txt", "fix\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "main", commit: head })).message).toMatch(/^Weemuu asked the owner/);
    const ask = await lastAsk();
    expect(ask.title).toBe("Duuni wants to push 1 commit to main on example-org/earnest.io");
    expect(ask.why).toMatch(/^This changes main, the default branch: what's live\. main moves on from \w{7} to \w{7}: 1 new commit\. 1 file change\. No screenshots came with it\.$/);
    await items.answer(ask.id, { choice: "yes" }, "web");
    expect((await gitActions.allowed((await items.get(ask.id))!)).ok).toBe(true);
    expect(at("main")).toBe(head);
  });

  it("a branch that went its own way: refused without force; with force it shows what goes, and pushes only over what the owner saw", async () => {
    git(copy, "switch", "-q", "-c", "mine", "origin/dev");
    const head = await commit("a.txt", "mine\n");
    const dev = at("dev")!;
    const plain = await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "main", commit: head });
    expect(plain.message).toMatch(/^main on GitHub has commits your \w{7} doesn't .* ask with force true/);
    await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "main", commit: head, force: true });
    const ask = await lastAsk();
    expect(ask.title).toBe("Duuni wants to force-push main on example-org/earnest.io");
    expect(ask.why).toMatch(/This overwrites main: 1 commit on GitHub go, 1 commit come in\. Weemuu pushes only if main is still at \w{7}\./);
    // Someone pushes to main after the owner was asked: the Allow pushes nothing.
    const seed = join(dir, "seed");
    git(seed, "commit", "-q", "--allow-empty", "-m", "three");
    git(seed, "push", "-q", gh, "main");
    const moved = at("main");
    await items.answer(ask.id, { choice: "yes" }, "web");
    const done = await gitActions.allowed((await items.get(ask.id))!);
    expect(done.ok).toBe(false);
    expect(done.words).toMatch(/changed on GitHub after the owner was asked, so Weemuu didn't push/);
    expect(at("main")).toBe(moved);
    expect(at("dev")).toBe(dev);
  });

  it("in Auto nothing asks: main and a force push go at once, over what it saw, each logged; .github/ is still refused (stuck-work §10)", async () => {
    await db.pool.query(`UPDATE ${s}.run SET mode = 'auto' WHERE id = $1`, [caller.runId]);
    const head = await commit("hotfix.txt", "fix\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "main", commit: head })).message).toMatch(/^Weemuu pushed \w{7} to main .*You work in Auto/);
    expect(at("main")).toBe(head);
    git(copy, "switch", "-q", "-c", "mine", "origin/dev");
    const mine = await commit("a.txt", "mine\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "main", commit: mine })).message).toMatch(/ask with force true/);
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "main", commit: mine, force: true })).message).toMatch(/overwriting what was there.*You work in Auto/);
    expect(at("main")).toBe(mine);
    expect((await gitActions.git(caller, ctx(), { action: "pull_request", repo: REPO, branch: "dev", title: "Dev" })).message).toMatch(/opened pull request #7/);
    expect((await items.list()).open.filter((i) => i.kind === "git")).toEqual([]);
    const logged = (await db.pool.query<{ action: string }>("SELECT action FROM audit_event WHERE target_id = $1 ORDER BY seq", [REPO])).rows.map((r) => r.action);
    expect(logged.filter((x) => x === "git.pushed")).toHaveLength(2);
    const ci = await commit(".github/workflows/x.yml", "on: push\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "ci", commit: ci })).message).toMatch(/\.github\/workflows\/x\.yml can't be pushed/);
  });

  it("refuses .github/, a HEAD that isn't the commit, a repo it has no copy of, and a task's run", async () => {
    const head = await commit(".github/workflows/x.yml", "on: push\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "ci", commit: head })).message).toMatch(/\.github\/workflows\/x\.yml can't be pushed/);
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "x", commit: "a".repeat(40) })).message).toMatch(/^Your copy's HEAD is/);
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: "example-org/nope", branch: "x", commit: head })).message).toMatch(/isn't one of Weemuu's repos/);
    await expect(gitActions.git(caller, { chatId: chat, taskRef: "EAR-1" }, { action: "push", repo: REPO, branch: "x", commit: head })).rejects.toMatchObject({ code: "bad_state" });
    expect((await items.list()).open).toEqual([]);
  });

  it("a project that is Off: asks the owner for Work, with its page; pushes nothing", async () => {
    await db.pool.query(`UPDATE ${s}.project SET access = 'off'`);
    const head = await commit("b.txt", "b\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "b", commit: head })).message).toMatch(/needs the owner to set it to Work/);
    const ask = (await items.list()).open[0]!;
    expect(ask).toMatchObject({ kind: "question", payload: { options: ["Set it to Work", "Not now"], level: { projectId: project, option: 0, to: "work" }, link: { href: `/project.html?id=${project}` } } });
    expect(at("b")).toBeNull();
    // The answer is what it says (stuck-work §2): it sets the project to Work, logged, and the next try asks for the push.
    const answering = createItems({ pool: db.pool, schema: s, access: createAccess({ pool: db.pool, schema: s }) });
    expect(await answering.answer(ask.id, { choice: "Set it to Work" }, "web")).toMatchObject({ state: "yes", answer: { before: "off" } });
    expect((await db.pool.query(`SELECT access, access_by FROM ${s}.project WHERE id = $1`, [project])).rows[0]).toEqual({ access: "work", access_by: "owner" });
    expect((await db.pool.query(`SELECT details->>'via' AS via FROM audit_event WHERE action = 'project.access' ORDER BY seq DESC LIMIT 1`)).rows[0]).toEqual({ via: "allow_card" });
    const again = await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "b", commit: head });
    expect(again.shown).not.toBe("asked you for Work");
    expect(again.message).not.toMatch(/needs the owner to set it to Work/);
    // Undo sets it back.
    await answering.undo(ask.id, "web");
    expect((await db.pool.query(`SELECT access FROM ${s}.project WHERE id = $1`, [project])).rows[0]).toEqual({ access: "off" });
  });

  it("at Read a push asks on its own card every time, Auto too, and is the owner's (stuck-work §13)", async () => {
    await db.pool.query(`UPDATE ${s}.project SET access = 'read'`);
    await db.pool.query(`UPDATE ${s}.run SET mode = 'auto' WHERE id = $1`, [caller.runId]);
    git(copy, "switch", "-q", "-c", "test");
    const head = await commit("t.txt", "t\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "test", commit: head })).message).toMatch(/^Weemuu asked the owner/);
    const ask = await lastAsk();
    expect(ask.payload).toMatchObject({ git: { branch: "test", owner: true, standing: false }, pictures: [] });
    expect(ask.why).toMatch(/^The project is at Read, so this asks you each time, and only you answer it\. .* No screenshots came with it\.$/);
    await items.answer(ask.id, { choice: "yes" }, "web");
    expect((await gitActions.allowed((await items.get(ask.id))!)).ok).toBe(true);
    expect(at("test")).toBe(head);
    // The yes covers nothing more: the next push asks again.
    const next = await commit("t.txt", "t2\n");
    expect((await gitActions.git(caller, ctx(), { action: "push", repo: REPO, branch: "test", commit: next })).message).toMatch(/^Weemuu asked the owner/);
    expect(at("test")).toBe(head);
  });

  it("from a task: its folder's copy to test, with look's screenshots on the card; never the default branch; pictures only from its folder (stuck-work §13)", async () => {
    const task = join(dir, "tasks", "ear-1");
    await mkdir(join(dir, "tasks"), { recursive: true });
    git(dir, "clone", "-q", "--no-hardlinks", "--no-tags", shared, task);
    git(task, "fetch", "-q", "--no-tags", shared, "+refs/remotes/origin/*:refs/remotes/origin/*");
    git(task, "remote", "set-url", "origin", `https://github.com/${REPO}.git`);
    git(task, "switch", "-q", "-c", "ear-1/all");
    await writeFile(join(task, "today.ts"), "export const today = 1;\n");
    git(task, "add", "-A");
    git(task, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "today");
    const head = git(task, "rev-parse", "HEAD");
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("rest of a picture")]);
    await mkdir(join(task, ".look"));
    await writeFile(join(task, ".look", "today.png"), png);
    await writeFile(join(task, ".look", "notes.txt"), "not a picture");
    await writeFile(join(dir, "outside.png"), png);
    await symlink(join(dir, "outside.png"), join(task, ".look", "link.png"));
    const pics = join(dir, "item-pictures");
    const tasked = createGitActions({ ...deps(), taskFolder: async () => task, picturesRoot: pics });
    const tctx = { chatId: chat, taskRef: "EAR-1" };
    await expect(tasked.git(caller, tctx, { action: "push", repo: REPO, branch: "test", commit: head, pictures: [".look/notes.txt"] })).rejects.toMatchObject({ code: "bad_input", message: ".look/notes.txt isn't a PNG or JPEG picture." });
    await expect(tasked.git(caller, tctx, { action: "push", repo: REPO, branch: "test", commit: head, pictures: [".look/link.png"] })).rejects.toMatchObject({ message: ".look/link.png isn't a file in your folder." });
    await expect(tasked.git(caller, tctx, { action: "push", repo: REPO, branch: "test", commit: head, pictures: ["../../outside.png"] })).rejects.toMatchObject({ message: "../../outside.png is outside your folder." });
    expect((await tasked.git(caller, tctx, { action: "push", repo: REPO, branch: "main", commit: head })).message).toMatch(/^main is the default branch: from a task it ships with hand_in/);
    await expect(tasked.git(caller, tctx, { action: "pull_request", repo: REPO, branch: "test", title: "x" })).rejects.toMatchObject({ code: "bad_state" });
    const got = await tasked.git(caller, tctx, { action: "push", repo: REPO, branch: "test", commit: head, why: "EAR-1 on test.earnest.io.", pictures: [".look/today.png"] });
    expect(got.message).toMatch(/^Weemuu asked the owner/);
    const ask = await lastAsk();
    expect(ask).toMatchObject({ taskRef: "EAR-1", payload: { git: { task: "EAR-1", standing: false }, pictures: [{ n: 1, name: "today.png", type: "image/png" }] } });
    expect(ask.why).toMatch(/^EAR-1 on test\.earnest\.io\. A new branch at .* 1 screenshot of what is pushed, below\.$/);
    // Kept as it was asked: the folder may change after.
    expect(await readFile(join(pics, ask.id, "1.png"))).toEqual(png);
    await items.answer(ask.id, { choice: "yes" }, "web");
    expect((await tasked.allowed((await items.get(ask.id))!)).ok).toBe(true);
    expect(at("test")).toBe(head);
  });

  it("an option never lowers a level: at Ship, Set it to Work leaves Ship", async () => {
    await db.pool.query(`UPDATE ${s}.project SET access = 'ship'`);
    const answering = createItems({ pool: db.pool, schema: s, access: createAccess({ pool: db.pool, schema: s }) });
    const q = await answering.raise({ kind: "question", title: "Work?", agentId: caller.agentId, chatId: chat, projectId: project, payload: { options: ["Set it to Work", "Not now"], level: { projectId: project, option: 0, to: "work" } } });
    expect((await answering.answer(q.id, { choice: "Set it to Work" }, "web")).answer).toEqual({ choice: "Set it to Work" });
    expect((await db.pool.query(`SELECT access FROM ${s}.project WHERE id = $1`, [project])).rows[0]).toEqual({ access: "ship" });
    await answering.undo(q.id, "web");
    expect((await db.pool.query(`SELECT access FROM ${s}.project WHERE id = $1`, [project])).rows[0]).toEqual({ access: "ship" });
  });
});
