// Needs you over lean.item (095): one answer and one undo for every kind. An access ask is one
// per Weemuu, server and task; its yes is a task-scoped write grant that ends with the task or
// an Undo; a question's read option raises the project to Read and its Undo puts it back. Every
// answer, grant and undo is in the task log; the Weemuu is resumed after the answer commits.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createAccess } from "./access.ts";
import { createItems, ItemError, scopeOf, type ItemView } from "./items.ts";

describe.skipIf(!testDatabaseUrl)("lean items (Needs you)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let olli: string;
  let server: string;
  let other: string;
  let chat: string;
  let project: string;
  let resumed: { item: ItemView; outcome: string }[];
  let told: string[];
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    olli = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('ops', 'Olli', 'live', 'manual') RETURNING id`)).id!;
    server = (await one(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'photon02', 'v1.000000000000.x') RETURNING id`)).id!;
    other = (await one(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'earnest03', 'v1.000000000000.x') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('Photon Scan', 'PHS', 'off') RETURNING id`)).id!;
    chat = (await one(`INSERT INTO ${s}.chat (title, project_id, task_ref) VALUES ('Pool size', $1, 'PHS-41') RETURNING id`, [project])).id!;
    resumed = [];
    told = [];
  });
  afterEach(async () => db.drop());

  const items = () =>
    createItems({
      pool: db.pool,
      schema: s,
      access: createAccess({ pool: db.pool, schema: s }),
      resume: async (item, outcome) => void resumed.push({ item, outcome }),
      notify: async (item) => void told.push(item.id),
    });
  const ask = (it = items(), o: Partial<{ server: string; command: string; chatId: string | null; scope: string }> = {}) =>
    it.raiseAccess({ agentId: olli, runId: null, chatId: o.chatId === undefined ? chat : o.chatId, projectId: project, taskRef: "PHS-41", scope: o.scope ?? "PHS-41", server: { id: o.server ?? server, label: o.server === other ? "earnest03" : "photon02" }, command: o.command ?? "systemctl restart catalog-api" });
  const log = async () => (await db.pool.query<{ action: string; summary: string; details: Record<string, unknown> }>("SELECT action, summary, details FROM audit_event ORDER BY seq")).rows;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof ItemError ? e.code : String(e)));

  it("a question carries the board made in its thread just before it, so its card shows what it asks about", async () => {
    const board = (await one(`INSERT INTO ${s}.board (ref, project_id, n, kind, title, chat_id, label) VALUES ('PHS-41-B1', $1, NULL, 'prototype', 'Two looks', $2, 'PHS-41 · design') RETURNING id`, [project, chat])).id!;
    await db.pool.query(`INSERT INTO ${s}.board_version (board_id, v, flow, files) VALUES ($1, 1, $2, '[]')`, [board, JSON.stringify({ screens: [{ title: "A · NOW" }, { title: "B · NOW" }], taps: [] })]);
    const q = await items().raise({ kind: "question", agentId: olli, chatId: chat, projectId: project, title: "A or B?", payload: { options: ["A · Calm", "B · Bold"], recommended: 1 } });
    expect(q.board).toEqual({ ref: "PHS-41-B1", label: "PHS-41 · design", kind: "prototype", version: 1, screens: ["A · NOW", "B · NOW"] });
    // Not an access ask, and not a board from another thread.
    const other = (await one(`INSERT INTO ${s}.chat (title, project_id) VALUES ('Elsewhere', $1) RETURNING id`, [project])).id!;
    expect((await items().raise({ kind: "question", agentId: olli, chatId: other, projectId: project, title: "Which?", payload: { options: ["a", "b"] } })).board).toBeNull();
  });

  it("ask_auto: one card the owner answers in one click; its yes puts the Weemuu and its task in Auto, Undo puts both back; asked once a week (stuck-work §13)", async () => {
    const it = items();
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, mode) VALUES ('PHS-41', $1, 41, 'Pool size', 'accept_edits')`, [project]);
    const run = (await one(`INSERT INTO ${s}.run (agent_id, kind, chat_id, mode, status) VALUES ($1, 'task', $2, 'accept_edits', 'running') RETURNING id`, [olli, chat])).id!;
    const ctx = { chatId: chat, taskRef: "PHS-41", projectId: project };
    const got = await it.askAuto({ runId: run, agentId: olli }, "Six Allow cards for npm and node in my own folder.", ctx);
    expect(got.shown).toBe("Asked you for Auto");
    const card = await it.get(got.itemId!);
    expect(card).toMatchObject({ kind: "question", title: "Olli asks to work in Auto", taskRef: "PHS-41", payload: { options: ["Put Olli in Auto", "Not now"], recommended: 0, mode: { agentId: olli, option: 0, to: "auto", taskRef: "PHS-41" } } });
    expect(card.why).toMatch(/^Six Allow cards for npm and node in my own folder\. In Auto, Olli runs .* Undo puts Olli back in Manual\.$/);
    expect((await it.askAuto({ runId: run, agentId: olli }, "again", ctx)).shown).toBe("Asked already");
    // The lead can't answer it for the owner.
    await expect(it.answer(card.id, { choice: "Put Olli in Auto" }, "web", { lead: { id: olli, name: "Duuni" } })).rejects.toMatchObject({ code: "stale" });
    await it.answer(card.id, { choice: "Put Olli in Auto" }, "web");
    expect(await one(`SELECT mode FROM ${s}.agent WHERE id = $1`, [olli])).toEqual({ mode: "auto" });
    expect(await one(`SELECT mode FROM ${s}.task WHERE ref = 'PHS-41'`)).toEqual({ mode: "auto" });
    expect((await log()).find((l) => l.action === "agent.settings")?.summary).toBe("The owner put Olli in Auto, as Olli asked (and PHS-41)");
    await it.undo(card.id, "web");
    expect(await one(`SELECT mode FROM ${s}.agent WHERE id = $1`, [olli])).toEqual({ mode: "manual" });
    expect(await one(`SELECT mode FROM ${s}.task WHERE ref = 'PHS-41'`)).toEqual({ mode: "accept_edits" });
    // Not now: answered this week, so not again.
    await it.answer(card.id, { choice: "Not now" }, "web");
    expect(await one(`SELECT mode FROM ${s}.agent WHERE id = $1`, [olli])).toEqual({ mode: "manual" });
    expect((await it.askAuto({ runId: run, agentId: olli }, "again", ctx)).shown).toBe("Answered this week");
    // A run in Auto already doesn't ask.
    await db.pool.query(`UPDATE ${s}.run SET mode = 'auto' WHERE id = $1`, [run]);
    expect((await it.askAuto({ runId: run, agentId: olli }, "x", ctx)).shown).toBe("In Auto already");
  });

  it("a For you card: Done only once Weemuu's check passes; I can't needs why; never the lead's; Done can't be undone (process.md §For you)", async () => {
    let ok: { ok: true } | { ok: false; why: string } = { ok: false, why: "Weemuu's GitHub App doesn't see example-org/earnestio-web yet." };
    const it = createItems({ pool: db.pool, schema: s, checkForYou: async () => ok, resume: async (item, outcome) => void resumed.push({ item, outcome }) });
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title) VALUES ('PHS-41', $1, 41, 'Pool size')`, [project]);
    const card = await it.raise({ kind: "for_you", title: "For you: Make the repo", agentId: olli, chatId: chat, projectId: project, taskRef: "PHS-41", payload: { steps: ["Make it"], check: { kind: "repo_ready", repo: "example-org/earnestio-web" }, options: ["Done", "I can't"] } });
    await expect(it.answer(card.id, { choice: "Done" }, "web", { lead: { id: olli, name: "Duuni" } })).rejects.toMatchObject({ code: "stale" });
    await expect(it.answer(card.id, { choice: "Done" }, "web")).rejects.toMatchObject({ code: "not_yet", message: "Weemuu's GitHub App doesn't see example-org/earnestio-web yet." });
    expect((await it.get(card.id)).state).toBe("open");
    await expect(it.answer(card.id, { choice: "I can't" }, "web")).rejects.toMatchObject({ code: "bad_input" });
    ok = { ok: true };
    expect(await it.answer(card.id, { choice: "Done" }, "web")).toMatchObject({ state: "yes", answer: { choice: "Done" } });
    await expect(it.undo(card.id, "web")).rejects.toMatchObject({ code: "answered" });
    // I can't, with why: a no the team hears.
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title) VALUES ('PHS-42', $1, 42, 'Domain')`, [project]);
    const dns = await it.raise({ kind: "for_you", title: "For you: Point app.earnest.io", agentId: olli, chatId: chat, projectId: project, taskRef: "PHS-42", payload: { steps: ["Add the CNAME"], options: ["Done", "I can't"] } });
    expect(await it.answer(dns.id, { choice: "I can't", note: "Netim is down" }, "web")).toMatchObject({ state: "no", answer: { choice: "I can't", note: "Netim is down" } });
    expect(resumed.at(-1)).toMatchObject({ outcome: "no" });
  });

  it("the scope: the thread's task, else the thread, else the run", () => {
    expect(scopeOf({ taskRef: "PHS-41", chatId: "c", runId: "r" })).toBe("PHS-41");
    expect(scopeOf({ taskRef: null, chatId: "00000000-0000-4000-8000-000000000001", runId: "r" })).toBe("chat:00000000-0000-4000-8000-000000000001");
    expect(scopeOf({ taskRef: null, chatId: null, runId: "00000000-0000-4000-8000-000000000002" })).toBe("run:00000000-0000-4000-8000-000000000002");
  });

  it("an access ask: one per Weemuu, server and task; a second write joins its command list; told once", async () => {
    const it = items();
    const a = await ask(it);
    expect(a.created).toBe(true);
    expect(a.item).toMatchObject({ kind: "access", state: "open", title: "Olli wants to make changes on server photon02 for this task", taskRef: "PHS-41", chatId: chat, agent: { name: "Olli" }, payload: { server: "photon02", serverId: server, scope: "PHS-41", commands: ["systemctl restart catalog-api"] } });
    const b = await ask(it, { command: "echo DB_POOL_MAX=10 >> /etc/catalog-api.env" });
    expect(b.created).toBe(false);
    expect(b.item.id).toBe(a.item.id);
    expect(b.item.payload.commands).toEqual(["systemctl restart catalog-api", "echo DB_POOL_MAX=10 >> /etc/catalog-api.env"]);
    expect((await ask(it, { server: other })).created).toBe(true);
    expect(told).toHaveLength(2);
    expect((await log()).map((e) => e.action)).toEqual(["item.raised", "item.raised"]);
  });

  it("Allow for this task: a write grant scoped to the task, remembered until the task is done; the Weemuu resumes", async () => {
    const it = items();
    const { item } = await ask(it);
    expect(await it.taskGrant(olli, server, "PHS-41")).toBe(false);
    const got = await it.answer(item.id, { choice: "yes" }, "web");
    expect(got).toMatchObject({ state: "yes", answer: { choice: "yes" }, answeredBy: "owner" });
    expect(await it.taskGrant(olli, server, "PHS-41")).toBe(true);
    expect(await it.taskGrant(olli, server, "PHS-42")).toBe(false);
    expect(await it.taskGrant(olli, other, "PHS-41")).toBe(false);
    // A standing grant is untouched: Connections still shows none.
    expect((await db.pool.query(`SELECT scope, level, item_id FROM ${s}."grant"`)).rows).toEqual([{ scope: "PHS-41", level: "write", item_id: item.id }]);
    expect(resumed).toEqual([{ item: expect.objectContaining({ id: item.id }), outcome: "yes" }]);
    // Answered once: a second press changes nothing.
    expect(await code(it.answer(item.id, { choice: "no" }, "web"))).toBe("answered");
    // The task is done: the grant ends.
    expect(await it.endScope("PHS-41")).toBe(1);
    expect(await it.taskGrant(olli, server, "PHS-41")).toBe(false);
    const actions = (await log()).map((e) => e.action);
    expect(actions).toEqual(["item.raised", "item.answered", "grant.task_added", "grant.task_ended"]);
  });

  it("No, then Undo: the ask is open again; Allow, then Undo: the grant ends; both logged", async () => {
    const it = items();
    const { item } = await ask(it);
    await it.answer(item.id, { choice: "no" }, "telegram");
    expect(await it.taskGrant(olli, server, "PHS-41")).toBe(false);
    expect(resumed.at(-1)?.outcome).toBe("no");
    const undone = await it.undo(item.id, "web");
    expect(undone).toMatchObject({ state: "undone", answer: null, answeredAt: null });
    expect((await it.list()).open.map((i) => i.id)).toEqual([item.id]);
    await it.answer(item.id, { choice: "yes" }, "web");
    expect(await it.taskGrant(olli, server, "PHS-41")).toBe(true);
    await it.undo(item.id, "web");
    expect(await it.taskGrant(olli, server, "PHS-41")).toBe(false);
    expect(await code(it.undo(item.id, "web"))).toBe("not_answered");
    const l = await log();
    expect(l.map((e) => e.action)).toEqual(["item.raised", "item.answered", "item.undone", "item.answered", "grant.task_added", "item.undone", "grant.task_ended"]);
    expect(l[1]!.details).toMatchObject({ via: "telegram", choice: "no", kind: "access" });
  });

  it("a question: an option answers it; its read option raises the project to Read, and Undo puts it back (the bug queue.decide had)", async () => {
    const it = items();
    const q = await it.raise({ kind: "question", agentId: olli, chatId: chat, projectId: project, title: "May I read Photon Scan?", payload: { options: ["Yes, read it", "Go without it"], recommended: 0, read: { projectId: project, option: 0 } } });
    expect(await code(it.answer(q.id, { choice: "Maybe" }, "web"))).toBe("bad_input");
    const a = await it.answer(q.id, { choice: "Yes, read it" }, "web");
    expect(a).toMatchObject({ state: "yes", answer: { choice: "Yes, read it", before: "off" } });
    expect((await one(`SELECT access FROM ${s}.project WHERE id = $1`, [project])).access).toBe("read");
    expect(resumed.at(-1)).toMatchObject({ outcome: "yes" });
    await it.undo(q.id, "web");
    expect((await one(`SELECT access FROM ${s}.project WHERE id = $1`, [project])).access).toBe("off");
    // Free text works on a question too.
    expect(await it.answer(q.id, { text: "Read only the README" }, "web")).toMatchObject({ state: "yes", answer: { text: "Read only the README" } });
  });

  it("a plan OK, a design pick and the old kinds: one answer route; unknown answers refused", async () => {
    const it = items();
    const plan = await it.raise({ kind: "plan", agentId: olli, chatId: chat, title: "Plan: read both pool names", payload: { steps: ["Read both names", "Test"] } });
    expect(await it.answer(plan.id, { choice: "yes", note: "Go" }, "web")).toMatchObject({ state: "yes", answer: { choice: "yes", note: "Go" } });
    const pick = await it.raise({ kind: "design_pick", agentId: olli, title: "Pick a header", payload: { options: [{ id: "a", title: "Ink" }, { id: "b", title: "Spruce" }] } });
    expect(await code(it.answer(pick.id, { choice: "c" }, "web"))).toBe("bad_input");
    expect(await it.answer(pick.id, { choice: "b" }, "web")).toMatchObject({ state: "yes", answer: { choice: "b" } });
    const old = await it.raise({ kind: "proposal", title: "Add CSV export" });
    expect(await code(it.answer(old.id, { choice: "perhaps" }, "web"))).toBe("bad_input");
    expect(await it.answer(old.id, { choice: "no" }, "web")).toMatchObject({ state: "no" });
    expect(await code(it.answer("nope", { choice: "yes" }, "web"))).toBe("not_found");
    // Needs you in one read: open first (oldest first), then the answered ones with Undo.
    const l = await it.list();
    expect(l.open).toEqual([]);
    expect(l.answered.map((i) => i.id).sort()).toEqual([plan.id, pick.id, old.id].sort());
  });

  it("a comment sent back is an item the owner already said yes to, so it can be undone", async () => {
    const it = items();
    const c = await it.raise({ kind: "comment", agentId: olli, title: "Darker, please", payload: { commentId: "x" }, answered: true });
    expect(c).toMatchObject({ state: "yes", answeredBy: "owner" });
    // Undone, a send-back is taken back: it never waits for the owner again.
    expect((await it.undo(c.id, "web")).state).toBe("no");
    expect((await it.list()).open).toEqual([]);
  });

  it("an answer on a task that is done or dropped stands: it says closed, and Undo is refused", async () => {
    const it = items();
    const { item } = await ask(it);
    await it.answer(item.id, { choice: "yes" }, "web");
    expect((await it.get(item.id)).closed).toBe(false);
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, state, created_by, ended_at) VALUES ('PHS-41', $1, 41, 'Pool size', 'done', 'owner', now())`, [project]);
    expect((await it.get(item.id)).closed).toBe(true);
    await expect(it.undo(item.id, "web")).rejects.toMatchObject({ code: "answered" });
    expect((await it.get(item.id)).state).toBe("yes");
  });
});
