// Delete for good and Start over (task-delete.ts), and their owner routes (work-routes.ts): what
// goes, what stays (runs, the log, a Weemuu's Always allow, other tasks), and when they refuse.
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createItems } from "./items.ts";
import { leanOwnerHash } from "./owner.ts";
import { createTaskDelete } from "./task-delete.ts";
import { createWork } from "./work.ts";
import { workRoutes } from "./work-routes.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
const there = (p: string) => stat(p).then(() => true, () => false);

describe.skipIf(!testDatabaseUrl)("delete a task for good, start one over", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let kiko: string;
  let project: string;
  let server: string;
  /** A thread of no task, where a board of one was shown too. */
  let elsewhere: string;
  let work: ReturnType<typeof createWork>;
  let del: ReturnType<typeof createTaskDelete>;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const count = async (sql: string, args: unknown[] = []) => Number((await one<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`, args)).n);

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = await mkdtemp(join(tmpdir(), "task-delete-"));
    kiko = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('builder', 'Kiko', 'live', 'manual') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'read') RETURNING id`)).id!;
    server = (await one(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'eu-a-earnest02', 'v1.000000000000.x') RETURNING id`)).id!;
    work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    elsewhere = (await one(`INSERT INTO ${s}.chat (title, project_id) VALUES ('elsewhere', $1) RETURNING id`, [project])).id!;
    del = createTaskDelete({ pool: db.pool, schema: s, dataDir: dir });
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  /** A task as the first EAR-1 left it: two parts, a board, cards, a child thread, a grant, folders. */
  async function worked(title: string, always = true) {
    const t = await work.create({ projectId: project, title, agentId: kiko }, { actorType: "owner" });
    const p1 = await work.createPart(t.ref, { title: "Today", story: "As a photographer…", tests: ["It opens"], step: "build" }, { actorType: "owner" });
    const p2 = await work.createPart(t.ref, { title: "Map", story: "As a photographer…", tests: ["It opens"], step: "build" }, { actorType: "owner" });
    const items = createItems({ pool: db.pool, schema: s });
    const q = await items.raise({ kind: "question", title: "Which?", agentId: kiko, chatId: t.chatId, taskRef: t.ref, projectId: project });
    const part = await items.raise({ kind: "question", title: "Part ask", agentId: kiko, chatId: (await work.get(p1.ref)).chatId, taskRef: p1.ref, projectId: project });
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'owner', 'text', 'Build the design')`, [t.chatId]);
    const child = (await one(`INSERT INTO ${s}.chat (title, project_id, parent_chat_id, peer_agent_id) VALUES ('ask', $1, $2, $3) RETURNING id`, [project, t.chatId, kiko])).id!;
    const board = (await one(`INSERT INTO ${s}.board (ref, project_id, kind, title, chat_id, agent_id, task_id, label) VALUES ($1, $2, 'images', 'First look', $3, $4, $5, $6) RETURNING id`, [`${t.ref}-B1`, project, t.chatId, kiko, t.id, `${t.ref} · build`])).id!;
    await mkdir(join(dir, "boards", board, "v1"), { recursive: true });
    // Its card in the thread, and in another thread it was shown in: both go with the board.
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, agent_id, kind, body, board_id) VALUES ($1, 'agent', $3, 'board', 'First look', $2)`, [t.chatId, board, kiko]);
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, agent_id, kind, body, board_id) VALUES ($1, 'agent', $3, 'board', 'First look', $2)`, [elsewhere, board, kiko]);
    await db.pool.query(`INSERT INTO ${s}."grant" (id, connection_id, agent_id, level, scope, item_id) VALUES (gen_random_uuid(), $1, $2, 'write', $3, $4)`, [server, kiko, t.ref, q.id]);
    // Kiko's own Always allow, from a card of this task: it stays.
    if (always) await db.pool.query(`INSERT INTO ${s}."grant" (id, connection_id, agent_id, level, item_id) VALUES (gen_random_uuid(), $1, $2, 'read', $3)`, [server, kiko, part.id]);
    const run = (await one(`INSERT INTO ${s}.run (agent_id, kind, task_id, chat_id, cwd, model, session_id, status, ended_at) VALUES ($1, 'task', $2, $3, '/tmp', 'm', 's', 'done', now()) RETURNING id`, [kiko, t.id, t.chatId])).id!;
    const folder = join(dir, "tasks", t.ref.toLowerCase());
    await mkdir(join(folder, "src"), { recursive: true });
    await writeFile(join(folder, "src", "a.js"), "x");
    await mkdir(`${folder}-repos`, { recursive: true });
    await mkdir(join(dir, "item-pictures", q.id), { recursive: true });
    return { t, parts: [p1.ref, p2.ref], q, part, child, board, run, folder };
  }

  it("deletes a dropped task with its parts, threads, cards, boards, task grants and folders; runs, the log, Always allow and other tasks stay", async () => {
    const a = await worked("Wake me: real pushes");
    const b = await worked("Keep signed in", false);
    await expect(del.remove(a.t.ref)).rejects.toMatchObject({ code: "bad_state", message: "EAR-1 is todo: drop it first." });
    await expect(del.remove(a.parts[0]!)).rejects.toMatchObject({ code: "bad_input" });
    await work.setState(a.t.ref, "dropped", { actorType: "owner" });
    // A run still going: not until it stops.
    await db.pool.query(`UPDATE ${s}.run SET status = 'running', ended_at = NULL WHERE id = $1`, [a.run]);
    await expect(del.remove(a.t.ref)).rejects.toMatchObject({ code: "busy" });
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', ended_at = now() WHERE id = $1`, [a.run]);

    const got = await del.remove(a.t.ref);
    expect(got).toMatchObject({ tasks: ["EAR-1", "EAR-1.1", "EAR-1.2"], cards: 2 });
    expect(got.threads).toBe(4);
    expect(await count(`${s}.task WHERE ref LIKE 'EAR-1%'`)).toBe(0);
    expect(await count(`${s}.chat WHERE task_ref LIKE 'EAR-1%' OR id = $1`, [a.child])).toBe(0);
    expect(await count(`${s}.item WHERE task_ref LIKE 'EAR-1%'`)).toBe(0);
    expect(await count(`${s}.board WHERE id IS NOT NULL AND task_id IS NULL AND chat_id IS NULL`)).toBe(0);
    expect(await count(`${s}."grant" WHERE scope = 'EAR-1'`)).toBe(0);
    expect(await one(`SELECT item_id FROM ${s}."grant" WHERE scope IS NULL AND agent_id = $1`, [kiko])).toEqual({ item_id: null });
    expect(await one(`SELECT task_id, chat_id FROM ${s}.run WHERE id = $1`, [a.run])).toEqual({ task_id: null, chat_id: null });
    expect([await there(a.folder), await there(`${a.folder}-repos`), await there(join(dir, "item-pictures", a.q.id)), await there(join(dir, "boards", a.board))]).toEqual([false, false, false, false]);
    expect(got.boards).toBe(1);
    // Its cards went with it, also the one in another thread; b's two stay.
    expect(await count(`${s}.message WHERE kind = 'board'`)).toBe(2);
    expect(await count(`${s}.message WHERE chat_id = $1`, [elsewhere])).toBe(1);
    const log = await one<{ summary: string; details: { tasks: string[] } }>(`SELECT summary, details FROM audit_event WHERE action = 'task.deleted'`);
    expect(log.summary).toBe('The owner deleted EAR-1 "Wake me: real pushes" and its 2 parts for good');
    expect(log.details.tasks).toEqual(["EAR-1", "EAR-1.1", "EAR-1.2"]);
    // The other task is untouched.
    expect(await count(`${s}.task WHERE ref LIKE 'EAR-2%'`)).toBe(3);
    expect(await count(`${s}.item WHERE task_ref LIKE 'EAR-2%'`)).toBe(2);
    expect(await there(b.folder)).toBe(true);
    // A task's number isn't given again: the next is EAR-3.
    expect((await work.create({ projectId: project, title: "New" }, { actorType: "owner" })).ref).toBe("EAR-3");
  });

  it("starts a task over: back at Brief with the owner's words as the thread's one message; its parts, boards, cards and folders go", async () => {
    const a = await worked("Fresh look for the earnest.io main app");
    await expect(del.startOver(a.t.ref, "short")).rejects.toMatchObject({ code: "bad_input" });
    const brief = "A new web app at app.earnest.io, in a new repo, on the earnest.io APIs. Four touches from me.";
    const got = await del.startOver(a.t.ref, brief);
    expect(got.tasks).toEqual(["EAR-1.1", "EAR-1.2"]);
    const t = await work.get(a.t.ref);
    expect(t).toMatchObject({ ref: "EAR-1", title: "Fresh look for the earnest.io main app", goal: brief, state: "doing", step: "brief", parts: [], chatId: a.t.chatId });
    expect((await db.pool.query(`SELECT author, body FROM ${s}.message WHERE chat_id = $1`, [a.t.chatId])).rows).toEqual([{ author: "owner", body: brief }]);
    expect(await count(`${s}.chat WHERE id = $1`, [a.child])).toBe(0);
    expect(await count(`${s}.item WHERE task_ref LIKE 'EAR-1%'`)).toBe(0);
    expect(await there(a.folder)).toBe(false);
    expect((await one(`SELECT summary FROM audit_event WHERE action = 'task.started_over'`)).summary).toBe("The owner started EAR-1 over: back at Brief, its 2 parts gone");
    await work.setState(a.t.ref, "dropped", { actorType: "owner" });
    await expect(del.startOver(a.t.ref, brief)).resolves.toBeTruthy();
  });

  it("the routes: the owner's only, from an allowed origin", async () => {
    const a = await worked("Keep signed in");
    await work.setState(a.t.ref, "dropped", { actorType: "owner" });
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    const app: Running = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: {
          routes: workRoutes({ work, gate: {} as never, ship: {} as never, items: createItems({ pool: db.pool, schema: s }), itemsOf: async () => [], team: async () => [], projects: async () => [], month: async () => ({ runs: 0, usd: 0 }), allowedOrigins: [ORIGIN], taskDelete: del }),
          ownerPasswordHash: leanOwnerHash(db.pool, s),
        },
      }),
    );
    try {
      const cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
      const post = (path: string, o: { origin?: string; cookie?: string; body?: unknown } = {}) =>
        fetch(`${app.base}${path}`, { method: "POST", headers: { "content-type": "application/json", cookie: o.cookie ?? cookie, origin: o.origin ?? ORIGIN }, body: JSON.stringify(o.body ?? {}) });
      expect((await post("/api/tasks/EAR-1/delete", { cookie: "crew_session=nope" })).status).toBe(401);
      expect((await post("/api/tasks/EAR-1/delete", { origin: "https://evil.example" })).status).toBe(403);
      expect(await count(`${s}.task`)).toBe(3);
      const r = await post("/api/tasks/EAR-1/delete");
      expect(r.status).toBe(200);
      expect(((await r.json()) as { removed: { tasks: string[] } }).removed.tasks).toEqual(["EAR-1", "EAR-1.1", "EAR-1.2"]);
      expect((await post("/api/tasks/EAR-1/delete")).status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
