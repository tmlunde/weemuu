// Kits on Tools through createApp (lean/kit-routes.ts): the page's one read, install (202) and
// cancel, who has a kit, Remove; the owner only, from an allowed origin; request_tool through
// POST /api/agent/tools/request_tool with the run's own token raises the tool item.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { Cancelled } from "../kits/install.ts";
import { hashPassword } from "../password.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createItems } from "./items.ts";
import { kitRoutes } from "./kit-routes.ts";
import { createLeanKits } from "./kits.ts";
import { leanOwnerHash } from "./owner.ts";
import { taskToolRoutes } from "./task-tools.ts";
import { createWork } from "./work.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("kit routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let data: string;
  let lena: string;
  let token: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    data = await mkdtemp(join(tmpdir(), "kit-routes-"));
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    lena = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Lena', 'live') RETURNING id`)).rows[0]!.id;
    const items = createItems({ pool: db.pool, schema: s });
    const kits = createLeanKits({
      pool: db.pool,
      schema: s,
      dataDir: data,
      platform: "linux-x64",
      locksDir: join(import.meta.dirname, "..", "..", "kits"),
      isInstalled: async () => false,
      // Never settles on its own: the test cancels it.
      install: (_id, o) => new Promise((_resolve, reject) => o.signal.addEventListener("abort", () => reject(new Cancelled()))),
      freeMb: async () => 50_000,
      raise: (o) => items.raise(o),
    });
    const runs = await runStore(db.pool, s);
    const minted = mintToken();
    token = minted.token;
    await runs.open({ agentId: lena, kind: "task", taskId: null, stepId: null, chatId: null, cwd: "/x", model: "m", sessionId: "s", tokenHash: minted.hash, mode: "manual", sandboxed: false });
    const work = createWork({ pool: db.pool, schema: s, items });
    const tools = taskToolRoutes({
      identify: runIdentity(runs),
      work,
      ship: { handIn: async () => Promise.reject(new Error("no")), close: async () => Promise.reject(new Error("no")) },
      items,
      runContext: async () => ({ chatId: null, taskRef: null, projectId: null }),
      agentName: async () => "Lena",
      requestTool: (caller, body, ctx) => kits.request(caller, body, ctx),
    });
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: { routes: kitRoutes({ kits, allowedOrigins: [ORIGIN] }), agentRoutes: tools, ownerPasswordHash: leanOwnerHash(db.pool, s) },
      }),
    );
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    await rm(data, { recursive: true, force: true });
  });

  const call = async (method: string, path: string, body?: unknown, o: { origin?: string; cookie?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { cookie: o.cookie ?? cookie, origin: o.origin ?? ORIGIN, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("reads the page, installs and cancels, sets who has a kit, removes one", async () => {
    const page = await call("GET", "/api/kits");
    expect(page.status).toBe(200);
    expect(page.body.kits.find((k: Body) => k.id === "imagemagick")).toMatchObject({ state: "missing", agents: [{ id: lena, byRole: true }] });
    expect(await call("POST", "/api/kits/jq/install")).toMatchObject({ status: 202, body: { kit: { id: "jq", state: "installing" } } });
    expect(await call("POST", "/api/kits/pandoc/install")).toMatchObject({ status: 409, body: { error: "busy" } });
    expect(await call("POST", "/api/kits/jq/cancel")).toMatchObject({ status: 200 });
    expect(await call("PUT", "/api/kits/jq/agents", { agents: [lena] })).toMatchObject({ status: 200, body: { kit: { agents: [{ id: lena, byRole: false }] } } });
    expect(await call("PUT", "/api/kits/jq/agents", { agents: "all" })).toMatchObject({ status: 400 });
    expect(await call("POST", "/api/kits/jq/remove")).toMatchObject({ status: 200 });
    expect(await call("POST", "/api/kits/nope/install")).toMatchObject({ status: 404 });
  });

  it("watching the work in SolidCraft: off by default, not offered without a Mac and the kit, owner only from an allowed origin", async () => {
    expect((await call("GET", "/api/kits")).body.view).toEqual({ offered: false, on: false });
    expect(await call("PUT", "/api/kits/solidcraft/view", { on: true })).toMatchObject({ status: 409, body: { error: "unsupported" } });
    expect(await call("PUT", "/api/kits/solidcraft/view", { on: "yes" })).toMatchObject({ status: 400 });
    expect(await call("PUT", "/api/kits/solidcraft/view", { on: false })).toMatchObject({ status: 200, body: { view: { offered: false, on: false } } });
    expect((await call("PUT", "/api/kits/solidcraft/view", { on: false }, { cookie: "" })).status).toBe(401);
    expect((await call("PUT", "/api/kits/solidcraft/view", { on: false }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await call("POST", "/api/kits/solidcraft/view", { on: false })).status).toBe(405);
  });

  it("refuses a stranger, another origin and the wrong method", async () => {
    expect((await call("GET", "/api/kits", undefined, { cookie: "" })).status).toBe(401);
    expect((await call("POST", "/api/kits/jq/install", undefined, { origin: "http://evil.example" })).status).toBe(403);
    expect((await call("GET", "/api/kits/jq/install")).status).toBe(405);
    expect((await call("POST", "/api/kits")).status).toBe(405);
  });

  it("request_tool with the run's own token raises Lena's ask; without a token, nothing", async () => {
    const ask = async (body: unknown, bearer: string | null = token) =>
      fetch(`${app.base}/api/agent/tools/request_tool`, { method: "POST", headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) });
    expect((await ask({ kit: "blender", why: "x" }, null)).status).toBe(401);
    const r = await ask({ kit: "blender", why: "A render of the new housing." });
    const got = (await r.json()) as Body;
    expect(r.status, JSON.stringify(got)).toBe(200);
    expect(got).toMatchObject({ shown: "Asked for Blender" });
    const item = (await db.pool.query(`SELECT kind, title, payload FROM ${s}.item WHERE id = $1`, [got.itemId])).rows[0];
    expect(item).toMatchObject({ kind: "tool", title: "Lena asks for Blender", payload: { kit: "blender", agentName: "Lena" } });
  });
});
