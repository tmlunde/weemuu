// Work over lean.task (096): refs per project, one state machine, a thread per task, plans with
// their steps and a plan item, and the end of a task: done or dropped closes its threads and
// ends its task-scoped grants in the same transaction, so the next write on a server asks again.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createWork, mayMove, WorkError } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("lean work (tasks)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let hire: string;
  let project: string;
  let server: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof WorkError ? e.code : String(e)));

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    duuni = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('builder', 'Duuni', 'live', 'manual') RETURNING id`)).id!;
    hire = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Feeni', 'hired') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('Photon Scan', 'PHS', 'work') RETURNING id`)).id!;
    server = (await one(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'earnest03', 'v1.000000000000.x') RETURNING id`)).id!;
  });
  afterEach(async () => db.drop());

  const work = () => createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
  const runOf = async (taskId: string, agentId = duuni) => (await one(`INSERT INTO ${s}.run (agent_id, kind, task_id, cwd, model, session_id) VALUES ($1, 'task', $2, '/tmp', 'm', 's') RETURNING id`, [agentId, taskId])).id!;

  it("names tasks per project, one after another, and gives each a thread with its Weemuu", async () => {
    const w = work();
    const a = await w.create({ projectId: project, title: "Show which posts are sending", agentId: duuni });
    const b = await w.create({ projectId: project, title: "Retry on 502", agentId: duuni });
    expect([a.ref, b.ref]).toEqual(["PHS-1", "PHS-2"]);
    expect(a).toMatchObject({ state: "todo", project: { id: project, name: "Photon Scan", access: "work" }, agent: { id: duuni, name: "Duuni" }, plan: null, handIn: null, running: false });
    const chat = await one(`SELECT task_ref, project_id, title FROM ${s}.chat WHERE id = $1`, [a.chatId]);
    expect(chat).toEqual({ task_ref: "PHS-1", project_id: project, title: "PHS-1 · Show which posts are sending" });
    expect((await one(`SELECT agent_id FROM ${s}.chat_member WHERE chat_id = $1`, [a.chatId])).agent_id).toBe(duuni);
    // A project with no key gets one from its name.
    const other = (await one(`INSERT INTO ${s}.project (name) VALUES ('Lens Model') RETURNING id`)).id!;
    expect((await w.create({ projectId: other, title: "x" })).ref).toMatch(/^L[A-Z0-9]+-1$/);
    expect((await db.pool.query("SELECT action FROM audit_event WHERE action = 'task.created'")).rowCount).toBe(3);
  });

  it("find: the @ list's tasks by ref or a title word, refs first, never a trial", async () => {
    const w = work();
    await w.create({ projectId: project, title: "Show which posts are sending", agentId: duuni });
    await w.create({ projectId: project, title: "Retry on 502", agentId: duuni });
    await w.create({ trial: true, title: "Retry the typo", agentId: hire });
    expect((await w.find("phs-")).map((t) => t.ref).sort()).toEqual(["PHS-1", "PHS-2"]);
    expect(await w.find("retr")).toEqual([{ ref: "PHS-2", title: "Retry on 502", projectId: project }]);
    expect((await w.find("posts")).map((t) => t.ref)).toEqual(["PHS-1"]);
    expect(await w.find("%")).toEqual([]);
    expect(await w.find(" ")).toEqual([]);
  });

  it("a task is a live Weemuu's; a trial is a hire's, with no project, named TRY-n", async () => {
    const w = work();
    expect(await code(w.create({ projectId: project, title: "x", agentId: hire }))).toBe("no_agent");
    expect(await code(w.create({ trial: true, title: "x", agentId: duuni }))).toBe("no_agent");
    expect(await code(w.create({ title: "x" }))).toBe("bad_input");
    // Bob, the easter egg, takes no task.
    const bob = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Bob', 'live') RETURNING id`)).rows[0]!.id;
    expect(await code(w.create({ projectId: project, title: "Test the sign-up page", agentId: bob }))).toBe("no_agent");
    const t = await w.create({ trial: true, title: "Fix the typo in README", agentId: hire, projectId: project });
    expect(t).toMatchObject({ ref: "TRY-1", trial: true, project: null });
    expect((await w.list()).open.map((x) => x.ref)).toEqual([]);
    expect((await w.trialsOf(hire)).map((x) => x.ref)).toEqual(["TRY-1"]);
  });

  it("moves along todo → doing → review → done; never back from the end", async () => {
    expect(mayMove("todo", "doing")).toBe(true);
    expect(mayMove("todo", "review")).toBe(false);
    expect(mayMove("review", "doing")).toBe(true);
    expect(mayMove("done", "doing")).toBe(false);
    const w = work();
    const t = await w.create({ projectId: project, title: "x", agentId: duuni });
    expect(await code(w.setState(t.ref, "review", { actorType: "owner" }))).toBe("bad_state");
    await w.setState(t.ref, "doing", { actorType: "system" });
    await w.setState(t.ref, "review", { actorType: "agent", agentId: duuni });
    const sent = await w.setState(t.ref, "doing", { actorType: "owner" }, { note: "Also the phone layout" });
    expect(sent).toMatchObject({ state: "doing", note: "Also the phone layout", endedAt: null });
    await w.setState(t.ref, "review", { actorType: "agent", agentId: duuni });
    // Only from review: a second "done" press after a send-back changes nothing it shouldn't.
    expect(await code(w.setState(t.ref, "done", { actorType: "owner" }, { from: ["doing"] }))).toBe("bad_state");
    const done = await w.setState(t.ref, "done", { actorType: "owner" });
    expect(done.state).toBe("done");
    expect(done.endedAt).not.toBeNull();
    expect(await code(w.setState(t.ref, "doing", { actorType: "owner" }))).toBe("bad_state");
    expect((await w.list()).finished.map((x) => x.ref)).toEqual([t.ref]);
  });

  it("done: its threads are read-only and its task-scoped grants end, in one transaction with the log", async () => {
    const w = work();
    const t = await w.create({ projectId: project, title: "Pool size", agentId: duuni });
    const side = (await one(`INSERT INTO ${s}.chat (title, task_ref) VALUES ('About PHS-1', 'PHS-1') RETURNING id`)).id!;
    const elsewhere = (await one(`INSERT INTO ${s}.chat (title, task_ref) VALUES ('Other', 'PHS-9') RETURNING id`)).id!;
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level, scope) VALUES ($1, $2, 'write', 'PHS-1'), ($1, $2, 'write', 'PHS-9')`, [server, duuni]);
    await w.setState(t.ref, "doing", { actorType: "system" });
    await w.setState(t.ref, "review", { actorType: "agent", agentId: duuni });
    await w.setState(t.ref, "done", { actorType: "owner" });
    const closed = (await db.pool.query(`SELECT id FROM ${s}.chat WHERE closed_at IS NOT NULL ORDER BY title`)).rows.map((r) => r.id);
    expect(closed.sort()).toEqual([t.chatId, side].sort());
    expect(closed).not.toContain(elsewhere);
    const grants = (await db.pool.query(`SELECT scope, ended_at IS NOT NULL AS ended FROM ${s}."grant" ORDER BY scope`)).rows;
    expect(grants).toEqual([{ scope: "PHS-1", ended: true }, { scope: "PHS-9", ended: false }]);
    // The next write asks again: no live grant for the task.
    const items = createItems({ pool: db.pool, schema: s });
    expect(await items.taskGrant(duuni, server, "PHS-1")).toBe(false);
    const log = (await db.pool.query<{ action: string; details: Record<string, unknown> }>("SELECT action, details FROM audit_event WHERE action IN ('task.done', 'grant.task_ended') ORDER BY seq")).rows;
    expect(log.map((l) => l.action)).toEqual(["task.done", "grant.task_ended"]);
    expect(log[0]!.details).toMatchObject({ threadsClosed: 2, grantsEnded: 1 });
  });

  it("dropped ends it the same way", async () => {
    const w = work();
    const t = await w.create({ projectId: project, title: "x", agentId: duuni });
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level, scope) VALUES ($1, $2, 'write', $3)`, [server, duuni, t.ref]);
    await w.setState(t.ref, "dropped", { actorType: "owner" }, { note: "Not now" });
    expect((await one(`SELECT closed_at IS NOT NULL AS c FROM ${s}.chat WHERE id = $1`, [t.chatId])).c).toBe(true);
    expect((await one(`SELECT ended_at IS NOT NULL AS e FROM ${s}."grant" WHERE scope = $1`, [t.ref])).e).toBe(true);
  });

  it("submit_plan: only on the caller's own running task; a revision with steps and one plan item", async () => {
    const w = work();
    const t = await w.create({ projectId: project, title: "Upload health", agentId: duuni });
    const run = await runOf(t.id);
    expect(await code(w.submitPlan({ runId: run, agentId: duuni }, { summary: "Two steps", steps: ["a", "b"] }))).toBe("bad_state");
    await w.setState(t.ref, "doing", { actorType: "system" });
    expect(await code(w.submitPlan({ runId: run, agentId: hire }, { summary: "x", steps: ["a"] }))).toBe("not_yours");
    expect(await code(w.submitPlan({ runId: run, agentId: duuni }, { summary: "x", steps: [] }))).toBe("bad_input");
    const got = await w.submitPlan({ runId: run, agentId: duuni }, { summary: "Read the posts table, add the column", steps: ["Add last_seen to the posts query", "Show it on the site page"] });
    expect(got.item).toMatchObject({ kind: "plan", state: "open", taskRef: "PHS-1", chatId: t.chatId, payload: { steps: ["Add last_seen to the posts query", "Show it on the site page"], revision: 1 } });
    expect(got.task.plan).toMatchObject({ revision: 1, steps: ["Add last_seen to the posts query", "Show it on the site page"], itemId: got.item.id, state: "open" });
    const again = await w.submitPlan({ runId: run, agentId: duuni }, { summary: "Three", steps: ["a", "b", "c"] });
    expect(again.task.plan?.revision).toBe(2);
    // A refusal says what to send.
    const long = await w.submitPlan({ runId: run, agentId: duuni }, { summary: "x", steps: ["a", "b".repeat(301)] }).catch((e: Error) => e.message);
    expect(long).toBe("Step 2 is over 300 characters: a step is one line. A part with its story and tests goes in parts, each {title, story, design, api, tests}.");
    const noTests = await w.submitPlan({ runId: run, agentId: duuni }, { summary: "x", steps: ["a"], parts: [{ title: "Today", goal: "Story: … Tests: …" }, { title: "World", story: "…", tests: ["x"] }] }).catch((e: Error) => e.message);
    expect(noTests).toMatch(/^Today: give its test criteria in its own field, tests: an array of strings/);
    // A plan that splits the work from the picked design: its parts go on the plan item, checked.
    expect(await code(w.submitPlan({ runId: run, agentId: duuni }, { summary: "Split", steps: ["Split"], parts: [{ title: "Today", story: "As a hiker …" }, { title: "World", story: "As a photographer …", tests: ["Swipe turns"] }] }))).toBe("bad_input");
    const split = await w.submitPlan({ runId: run, agentId: duuni }, { summary: "Split", steps: ["Split"], parts: [{ title: "Today", story: "As a hiker …", tests: ["Golden hour shows"] }, { title: "World", story: "As a photographer …", design: "PHS-1-B1 screen 3", tests: ["Swipe turns"] }] });
    expect(split.item.payload).toMatchObject({ parts: [{ title: "Today", story: "As a hiker …", design: null, api: null, tests: ["Golden hour shows"], who: null }, { title: "World", design: "PHS-1-B1 screen 3" }] });
    // A run that ended can't act any more.
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', ended_at = now() WHERE id = $1`, [run]);
    expect(await code(w.submitPlan({ runId: run, agentId: duuni }, { summary: "x", steps: ["a"] }))).toBe("not_yours");
  });

  it("a hand-in and what GitHub did with it", async () => {
    const w = work();
    const t = await w.create({ projectId: project, title: "x", agentId: duuni });
    await w.addHandIn(t, { agentId: duuni, branch: "work", commit: "a".repeat(40), repo: "tmlunde/crew-sandbox", files: [{ path: "a.ts", added: 3, removed: 1 }], moreFiles: false, report: { changed: "c", howToCheck: "h" } });
    await w.noteHandIn(t, { pushedBranch: "weemuu/duuni/phs-1", pushedCommit: "a".repeat(40), pr: { number: 7, url: "https://github.com/tmlunde/crew-sandbox/pull/7" }, failed: null }, "Pushed");
    expect((await w.get(t.ref)).handIn).toMatchObject({ branch: "work", files: [{ path: "a.ts", added: 3, removed: 1 }], pushedBranch: "weemuu/duuni/phs-1", pr: { number: 7 }, failed: null, mergedAt: null });
    await w.noteHandIn(t, { failed: { code: "reconnect", reason: "Reconnect GitHub", at: "x", tries: 1 } });
    expect((await w.get(t.ref)).handIn?.failed?.code).toBe("reconnect");
    await w.noteHandIn(t, { merged: { commit: "b".repeat(40) }, failed: null });
    expect((await w.get(t.ref)).handIn?.mergedAt).not.toBeNull();
    expect((await w.trail(t.ref)).map((x) => x.summary)).toContain("Pushed");
  });

  it("a push that fails, then goes through, is what the open Ship card shows", async () => {
    const w = work();
    const items = createItems({ pool: db.pool, schema: s });
    const t = await w.create({ projectId: project, title: "x", agentId: duuni });
    await w.addHandIn(t, { agentId: duuni, branch: "work", commit: "a".repeat(40), repo: "tmlunde/crew-sandbox", files: [], moreFiles: false, report: { changed: "c", howToCheck: "h" } });
    const card = await items.raise({ kind: "ship", title: "Duuni handed in", agentId: duuni, taskRef: t.ref, payload: { branch: "work", pr: null, failed: null } });
    await w.noteHandIn(t, { failed: { code: "reconnect", reason: "Reconnect GitHub", at: "x", tries: 1 } });
    expect((await items.get(card.id)).payload).toMatchObject({ branch: "work", pr: null, failed: { code: "reconnect" } });
    await w.noteHandIn(t, { pushedBranch: "weemuu/duuni/phs-1", pr: { number: 7, url: "https://github.com/tmlunde/crew-sandbox/pull/7" }, failed: null });
    expect((await items.get(card.id)).payload).toMatchObject({ branch: "work", pushedBranch: "weemuu/duuni/phs-1", pr: { number: 7 }, failed: null });
  });

  it("What happened: one owner's line per moment, this task's only, though its ref named an earlier task", async () => {
    const w = work();
    const items = createItems({ pool: db.pool, schema: s });
    // An earlier PHS-1, made and removed (the log keeps it).
    const old = await w.create({ projectId: project, title: "Probe", agentId: duuni });
    await w.setState(old.ref, "doing", { actorType: "owner" });
    await db.pool.query(`DELETE FROM ${s}.task WHERE id = $1`, [old.id]);
    const t = await w.create({ projectId: project, title: "Raise the pool", agentId: duuni });
    expect(t.ref).toBe(old.ref);
    await w.setState(t.ref, "doing", { actorType: "owner" });
    const run = await runOf(t.id);
    const plan = await w.submitPlan({ runId: run, agentId: duuni }, { summary: "Raise it", steps: ["a", "b"] });
    await items.answer(plan.item.id, { choice: "yes" }, "web");
    const lines = (await w.trail(t.ref)).map((x) => x.summary);
    expect(lines).toEqual(["You made the task", "Duuni started", "Duuni sent the plan", "You OK'd the plan"]);
    expect(lines.join(" ")).not.toMatch(/Probe|plan:|access:/);
  });
});
