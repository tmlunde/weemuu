// Part 8's Tools routes through createApp (lean/tool-routes.ts): the page's one read, a grant per
// Weemuu, an MCP server added and removed, the owner only and from an allowed origin, and the
// old kit and package routes gone (404).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { leanOwnerHash } from "./owner.ts";
import { toolRoutes } from "./tool-routes.ts";
import { createLeanTools } from "./tools.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("tool routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let duuni: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    duuni = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0]!.id;
    const tools = createLeanTools({ pool: db.pool, schema: s });
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: { routes: toolRoutes({ tools, allowedOrigins: [ORIGIN] }), ownerPasswordHash: leanOwnerHash(db.pool, s) },
      }),
    );
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });

  const call = async (method: string, path: string, body?: unknown, o: { origin?: string; cookie?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { cookie: o.cookie ?? cookie, origin: o.origin ?? ORIGIN, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("reads the page, gives Duuni a tool, adds and removes an MCP server", async () => {
    const page = await call("GET", "/api/tools");
    expect(page.status).toBe(200);
    expect(page.body.agents[0]).toMatchObject({ id: duuni, name: "Duuni", roleLabel: "Tech Lead" });
    const lesson = page.body.tools[0];
    expect(await call("PUT", `/api/tools/${lesson.id}/grants`, { agents: [duuni] })).toMatchObject({ status: 200, body: { tool: { agents: [duuni] } } });
    const added = await call("POST", "/api/tools", { name: "notes", command: "notes-mcp --read-only", agents: [duuni] });
    expect(added).toMatchObject({ status: 201, body: { tool: { kind: "mcp", command: "notes-mcp --read-only", agents: [duuni] } } });
    expect(await call("POST", "/api/tools", { name: "notes", command: "x" })).toMatchObject({ status: 409, body: { error: "taken" } });
    expect(await call("POST", `/api/tools/${added.body.tool.id}/remove`)).toMatchObject({ status: 200 });
    expect((await call("GET", "/api/tools")).body.tools).toHaveLength(1);
  });

  it("refuses a stranger, another origin and a bad grant; the old routes are gone", async () => {
    const lesson = (await call("GET", "/api/tools")).body.tools[0];
    expect((await call("GET", "/api/tools", undefined, { cookie: "" })).status).toBe(401);
    expect((await call("PUT", `/api/tools/${lesson.id}/grants`, { agents: [duuni] }, { origin: "http://evil.test" })).status).toBe(403);
    expect((await call("PUT", `/api/tools/${lesson.id}/grants`, { agents: ["x"] })).status).toBe(400);
    expect((await call("GET", "/api/tools")).body.tools[0].agents).toEqual([]);
    for (const p of ["/api/tools/search", "/api/tools/add", "/api/tools/cad/roles", "/api/tools/cad/install", "/api/tools/added/x/roles"]) expect((await call("POST", p, {})).status, p).toBe(404);
  });
});
