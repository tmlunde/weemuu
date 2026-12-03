// The coffee chat's routes (C3) through createApp: POST /api/coffee/chats starts one (the owner's),
// POST /api/chats/:id/keep answers Keep it?, GET and DELETE /api/agents/:id/notes list and forget
// what a Weemuu keeps; a foreign origin is refused. The runner is off: no reply is needed here.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createLive } from "../chat/live.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { chatRoutes } from "./chat-routes.ts";
import { createLeanChats } from "./chats.ts";
import { createCompany } from "./company.ts";
import { createKnows } from "./knows.ts";
import { knowsRoutes } from "./knows-routes.ts";
import { createLessons } from "./lessons.ts";
import { createItems } from "./items.ts";
import { createNotes } from "./notes.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("coffee chat routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let kooti: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    kooti = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Kooti', 'live') RETURNING id`)).rows[0]!.id;
    const chats = createLeanChats({ pool: db.pool, schema: s, runner: null, runs: null, live: createLive(), timeoutMs: 1000, tools: [], coffee: { model: "m", tools: ["propose_task"] } });
    const notes = createNotes({ pool: db.pool, schema: s, runClaude: null, runs: null, model: "m" });
    const items = createItems({ pool: db.pool, schema: s });
    const knows = createKnows({ pool: db.pool, schema: s, company: createCompany({ pool: db.pool, schema: s }), lessons: createLessons({ pool: db.pool, schema: s, items }) });
    const routes = [...chatRoutes({ chats, live: createLive(), allowedOrigins: [ORIGIN] }), ...knowsRoutes({ knows, notes, allowedOrigins: [ORIGIN] })];
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const call = async (method: string, path: string, body?: unknown, origin = ORIGIN) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { cookie, origin, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("starts a coffee chat with the line replied to, and answers Keep it?", async () => {
    const r = await call("POST", "/api/coffee/chats", { members: [kooti], seed: { agentId: kooti, text: "If earnest.io could keep only one map layer, which one?" } });
    expect(r.status).toBe(201);
    expect(r.body.thread).toMatchObject({ kind: "coffee", title: "Coffee with Kooti" });
    const t = await call("GET", `/api/chats/${r.body.thread.id}`);
    expect(t.body.messages.map((m: Body) => [m.agent?.name, m.text])).toEqual([["Kooti", "If earnest.io could keep only one map layer, which one?"]]);
    expect((await call("POST", `/api/chats/${r.body.thread.id}/keep`, { choice: "note" })).body.thread.kept).toBe(true);
    expect((await call("POST", `/api/chats/${r.body.thread.id}/keep`, { choice: "maybe" })).status).toBe(400);
    expect((await call("POST", "/api/coffee/chats", { members: [kooti] }, "https://evil.example")).status).toBe(403);
    expect((await call("POST", "/api/coffee/chats", { members: [] })).status).toBe(400);
  });

  it("lists and forgets what a Weemuu keeps", async () => {
    const id = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent_note (agent_id, text) VALUES ($1, 'Likes calm greys.') RETURNING id`, [kooti])).rows[0]!.id;
    expect((await call("GET", `/api/agents/${kooti}/notes`)).body.notes).toMatchObject([{ id, text: "Likes calm greys.", project: null }]);
    expect((await call("DELETE", `/api/agents/${kooti}/notes/${id}`, undefined, "https://evil.example")).status).toBe(403);
    expect((await call("DELETE", `/api/agents/${kooti}/notes/${id}`)).body.notes).toEqual([]);
    expect((await call("DELETE", `/api/agents/${kooti}/notes/${id}`)).status).toBe(404);
  });
});
