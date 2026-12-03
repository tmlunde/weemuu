// Part 5's routes through createApp (lean/chat-routes.ts): the pane's one request, a new thread
// with context, post and the stored reply, PATCH, the live stream, the project chat's old routes
// gone, writes refused from another origin, and ask_agent with a run's own token only.
import { BOB_EXCUSES } from "./bob.ts";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createLive } from "../chat/live.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { runner } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { askRoutes, chatRoutes } from "./chat-routes.ts";
import { createChatFiles } from "./chat-files.ts";
import { createLeanChats } from "./chats.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;
const FAKE = String.raw`
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  out({ type: "result", subtype: "success", is_error: false, result: "Echo " + input.trim().split("\n").pop(), session_id: "s" });
});
`;

let dir: string;
let bin: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "chat-routes-"));
  bin = join(dir, "claude");
  await writeFile(`${bin}.js`, FAKE);
  await writeFile(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$0.js" "$@"\n`);
  await chmod(bin, 0o755);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe.skipIf(!testDatabaseUrl)("chat routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let duuni: string;
  let olli: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    duuni = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0]!.id;
    olli = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Olli', 'live') RETURNING id`)).rows[0]!.id;
    const store = await runStore(db.pool, s);
    const live = createLive();
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const chats = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: ["ask_agent"] });
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: { routes: chatRoutes({ chats, live, allowedOrigins: [ORIGIN] }), agentRoutes: askRoutes({ chats, identify: runIdentity(store) }), ownerPasswordHash: leanOwnerHash(db.pool, s) },
      }),
    );
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const get = async (path: string, c = cookie) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie: c } });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const send = async (path: string, method: string, body?: unknown, o: { origin?: string; cookie?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { "content-type": "application/json", cookie: o.cookie ?? cookie, origin: o.origin ?? ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("makes a thread, posts, stores the reply, renames and pins it; the pane is one request", async () => {
    const made = await send("/api/chats", "POST", { members: [duuni], task: "PHO-12", text: "Plan the upload" });
    expect(made.status).toBe(201);
    const id = made.body.thread.id as string;
    expect(made.body.message).toMatchObject({ author: "owner", text: "Plan the upload" });
    for (let i = 0; i < 100 && (await get(`/api/chats/${id}`)).body.messages.length < 2; i++) await new Promise((r) => setTimeout(r, 30));
    const t = await get(`/api/chats/${id}`);
    expect(t.body.thread).toMatchObject({ title: "Plan the upload", task: "PHO-12", readOnly: false, members: [{ name: "Duuni" }] });
    expect(t.body.messages.map((m: Body) => m.text)).toEqual(["Plan the upload", "Echo You: Plan the upload"]);
    expect((await send(`/api/chats/${id}`, "PATCH", { title: "Upload plan", pinned: true, mode: "plan", members: [duuni, olli] })).body.thread).toMatchObject({ title: "Upload plan", pinned: true, members: [{ name: "Duuni" }, { name: "Olli" }] });
    const pane = await get("/api/chats");
    expect(pane.body).toMatchObject({ threads: [{ id, title: "Upload plan" }], agents: [{ name: "Duuni" }, { name: "Olli" }], tasks: [{ ref: "PHO-12" }], leadId: duuni });
    expect((await send(`/api/chats/${id}/messages`, "POST", { text: "" })).body).toMatchObject({ error: "bad_input", field: "text" });
    expect((await send(`/api/chats/${id}`, "PATCH", { pinned: false }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await get("/api/chats", "crew_session=nope")).status).toBe(401);
    const lv = await get(`/api/chats/${id}/live`);
    expect(lv.body).toEqual({ live: null });
    expect((await get("/api/chats/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("the owner adds a project to a thread started without one; never to a task's thread", async () => {
    const pid = (await db.pool.query(`INSERT INTO ${s}.project (name, key) VALUES ('Oldbox', 'HAR') RETURNING id`)).rows[0].id as string;
    const loose = (await send("/api/chats", "POST", { members: [duuni] })).body.thread.id as string;
    const got = await send(`/api/chats/${loose}`, "PATCH", { projectId: pid });
    expect(got.status).toBe(200);
    expect(got.body.thread.project).toMatchObject({ id: pid, name: "Oldbox" });
    expect((await send(`/api/chats/${loose}`, "PATCH", { projectId: "nope" })).status).toBe(400);
    const task = (await send("/api/chats", "POST", { members: [duuni], task: "PHO-13" })).body.thread.id as string;
    expect((await send(`/api/chats/${task}`, "PATCH", { projectId: pid })).status).not.toBe(200);
  });

  it("Bob, the easter egg, answers with an excuse and starts no run", async () => {
    const bob = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Bob', 'live') RETURNING id`)).rows[0]!.id;
    const made = await send("/api/chats", "POST", { members: [bob], text: "Can you check the sign-up page?" });
    expect(made.status).toBe(201);
    const id = made.body.thread.id as string;
    for (let i = 0; i < 100 && (await get(`/api/chats/${id}`)).body.messages.length < 2; i++) await new Promise((r) => setTimeout(r, 30));
    const msgs = (await get(`/api/chats/${id}`)).body.messages as Body[];
    expect(msgs[1]).toMatchObject({ author: "agent", agent: { name: "Bob" } });
    expect(BOB_EXCUSES).toContain(msgs[1]!.text);
    expect(Number((await db.pool.query(`SELECT count(*) FROM ${s}.run WHERE agent_id = $1`, [bob])).rows[0].count)).toBe(0);
  });

  it("the project chat's old routes are gone", async () => {
    for (const p of ["/api/projects/abc/chat", "/api/projects/abc/chat/messages", "/api/projects/abc/chat/live"]) expect((await get(p)).status, p).toBe(404);
  });

  it("ask_agent takes a running Weemuu's own token only, never the owner's session", async () => {
    const top = (await send("/api/chats", "POST", { members: [olli] })).body.thread.id as string;
    const call = (auth: string | null, body: unknown, extra: Record<string, string> = {}) =>
      fetch(`${app.base}/api/agent/tools/ask_agent`, { method: "POST", headers: { "content-type": "application/json", ...(auth ? { authorization: auth } : {}), ...extra }, body: JSON.stringify(body) });
    expect((await call(null, { name: "Duuni", question: "?" }, { cookie })).status).toBe(401);
    const { token, hash } = mintToken();
    await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, chat_id, token_hash) VALUES ($1, 'chat', $2, $3)`, [olli, top, hash]);
    expect((await call(`Bearer ${token}`, { name: "Duuni", question: "?" }, { origin: ORIGIN })).status).toBe(403);
    const ok = await call(`Bearer ${token}`, { name: "Duuni", question: "Was it renamed?" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ answer: "Echo Olli: Was it renamed?" });
    const loop = await call(`Bearer ${token}`, { name: "Olli", question: "?" });
    expect(loop.status).toBe(409);
    expect(await loop.json()).toMatchObject({ error: "loop", message: expect.stringMatching(/yourself/) });
  });
});

// Who sees which thread, through createApp with members:
// a member or an admin sees and writes only the threads they started; the owner's own threads,
// even read by id, answer 404 as if they weren't there. The owner sees every one.
describe.skipIf(!testDatabaseUrl)("chat routes (lean): who sees which thread", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let olli: string;
  const cookies = { owner: "", admin: "", member: "" };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    olli = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Olli', 'live') RETURNING id`)).rows[0]!.id;
    const ids: Record<string, string> = {};
    for (const role of ["owner", "admin", "member"] as const) ids[role] = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.member (role, name) VALUES ($1, $1) RETURNING id`, [role])).rows[0]!.id;
    const store = await runStore(db.pool, s);
    const live = createLive();
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const chats = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [] });
    const sessions = createSessionStore();
    app = await listen(
      createApp({
        ownerPasswordHash: "set",
        sessions,
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: {
          routes: chatRoutes({ chats, live, allowedOrigins: [ORIGIN] }),
          members: {
            who: async (id) => {
              const m = (await db.pool.query<{ role: "owner" | "admin" | "member"; name: string }>(`SELECT role, name FROM ${s}.member WHERE id = $1 AND removed_at IS NULL`, [id])).rows[0];
              return m ? { role: m.role, memberId: id, name: m.name } : null;
            },
            handoff: async () => ({ memberId: ids.member!, joined: false }),
            ownerId: async () => ids.owner!,
            inviteKey: async () => null,
            self: () => "http://127.0.0.1",
          },
        },
      }),
    );
    for (const role of ["owner", "admin", "member"] as const) cookies[role] = `crew_session=${(await sessions.create(ids[role]!)).token}`;
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const call = async (role: keyof typeof cookies, method: string, path: string, body?: unknown) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { cookie: cookies[role], origin: ORIGIN, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("a member reading the owner's private thread by id gets 404, on every route; the owner reads it; the list leaves it out", async () => {
    const owners = (await call("owner", "POST", "/api/chats", { members: [olli], title: "Private with Olli" })).body.thread.id as string;
    const members = (await call("member", "POST", "/api/chats", { members: [olli], title: "Meri's" })).body.thread.id as string;
    const admins = (await call("admin", "POST", "/api/chats", { members: [olli], title: "Aino's" })).body.thread.id as string;
    for (const [role, hidden] of [["member", [owners, admins]], ["admin", [owners, members]]] as const)
      for (const id of hidden) {
        for (const [method, path, body] of [["GET", `/api/chats/${id}`], ["GET", `/api/chats/${id}/live`], ["POST", `/api/chats/${id}/messages`, { text: "hi" }]] as const) {
          const r = await call(role, method, path, body);
          expect(r.status, `${role} ${method} ${path}`).toBe(404);
          expect(r.body).toEqual({ error: "not_found" });
        }
        // Renaming a thread they may not see is the same 404.
        expect((await call(role, "PATCH", `/api/chats/${id}`, { title: "x" })).status).toBe(404);
      }
    // The same 404 as a thread that doesn't exist.
    expect((await call("member", "GET", "/api/chats/00000000-0000-4000-8000-000000000000")).body).toEqual({ error: "not_found" });
    expect((await call("member", "GET", "/api/chats")).body.threads.map((t: Body) => t.id)).toEqual([members]);
    expect((await call("admin", "GET", "/api/chats")).body.threads.map((t: Body) => t.id)).toEqual([admins]);
    expect((await call("owner", "GET", "/api/chats")).body.threads.map((t: Body) => t.id).sort()).toEqual([owners, members, admins].sort());
    expect((await call("member", "GET", `/api/chats/${members}`)).body.thread.title).toBe("Meri's");
    expect((await call("member", "GET", `/api/chats/${members}/live`)).body).toEqual({ live: null });
    for (const id of [owners, members, admins]) expect((await call("owner", "GET", `/api/chats/${id}`)).status).toBe(200);
  });
});

// Attachments (docs/plans/attachments.md, 134): upload, send, serve, and the Weemuu's run reads them.
const SEES = String.raw`
const fs = require("node:fs");
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const args = process.argv.slice(2);
  const at = args.indexOf("--add-dir");
  const folder = at === -1 ? null : args[at + 1];
  const tools = args[args.indexOf("--tools") + 1];
  const seen = folder ? fs.readdirSync(folder).join(",") : "nothing";
  const said = input.includes(folder + "/image.png: a picture. Read it.") ? "told" : "not told";
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Saw " + seen + " with " + tools + ", " + said, session_id: "s" }) + "\n");
});
`;

describe.skipIf(!testDatabaseUrl)("chat attachments (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let duuni: string;
  let data: string;
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    data = await mkdtemp(join(tmpdir(), "chat-files-"));
    const seesBin = join(data, "claude");
    await writeFile(`${seesBin}.cjs`, SEES);
    await writeFile(seesBin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$0.cjs" "$@"\n`);
    await chmod(seesBin, 0o755);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    duuni = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0]!.id;
    const store = await runStore(db.pool, s);
    const live = createLive();
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin: seesBin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: data });
    const chats = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [], files: createChatFiles({ pool: db.pool, schema: s, dataDir: data }) });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: chatRoutes({ chats, live, allowedOrigins: [ORIGIN] }), ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    await rm(data, { recursive: true, force: true });
  });
  const upload = (id: string, bytes: Buffer, name: string, type: string, origin = ORIGIN) =>
    fetch(`${app.base}/api/chats/${id}/files`, { method: "POST", headers: { "content-type": type, "x-file-name": encodeURIComponent(name), cookie, origin }, body: new Uint8Array(bytes) });
  const json = async (r: Response) => ({ status: r.status, body: (await r.json().catch(() => null)) as Body });

  it("a pasted picture: uploaded, sent with no words, shown in the thread, and the Weemuu's run reads it", async () => {
    const made = await json(await fetch(`${app.base}/api/chats`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify({ members: [duuni] }) }));
    const id = made.body.thread.id as string;
    const up = await json(await upload(id, PNG, "image.png", "image/png"));
    expect(up.status).toBe(201);
    expect(up.body.file).toMatchObject({ name: "image.png", type: "image/png", size: PNG.length, show: "image" });
    // Not what it says: refused. Another origin: refused.
    expect((await json(await upload(id, Buffer.from("MZ"), "shot.png", "image/png"))).body).toMatchObject({ error: "bad_input" });
    expect((await upload(id, PNG, "x.png", "image/png", "https://evil.example")).status).toBe(403);
    const fileId = up.body.file.id as string;
    // Renamed by the owner's paste? No: sent as is, with no words.
    const sent = await json(await fetch(`${app.base}/api/chats/${id}/messages`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify({ text: "", files: [fileId] }) }));
    expect(sent.status).toBe(202);
    expect(sent.body.message).toMatchObject({ text: "", attachments: [{ id: fileId, name: "image.png", show: "image" }] });
    let t: Body = {};
    for (let i = 0; i < 100; i++) {
      t = (await json(await fetch(`${app.base}/api/chats/${id}`, { headers: { cookie } }))).body;
      if (t.messages.length >= 2) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(t.thread.title).toBe("image.png");
    expect(t.messages[0]).toMatchObject({ author: "owner", attachments: [{ id: fileId, name: "image.png" }] });
    expect(t.messages[1].text).toBe("Saw image.png with Read, told");
    // Served to the thread's viewer, never run; a second send of the same file is refused.
    const f = await fetch(`${app.base}/api/chats/${id}/files/${fileId}/image.png`, { headers: { cookie } });
    expect(f.status).toBe(200);
    expect(f.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(Buffer.from(await f.arrayBuffer()).equals(PNG)).toBe(true);
    expect((await fetch(`${app.base}/api/chats/${id}/files/${fileId}/other.png`, { headers: { cookie } })).status).toBe(404);
    expect((await fetch(`${app.base}/api/chats/${id}/files/${fileId}/image.png`, { headers: { cookie: "crew_session=nope" } })).status).toBe(401);
    const again = await json(await fetch(`${app.base}/api/chats/${id}/messages`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify({ text: "again", files: [fileId] }) }));
    expect(again.body).toMatchObject({ error: "bad_input", field: "files" });
  });
});
