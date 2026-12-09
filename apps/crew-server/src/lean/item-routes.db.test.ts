// Part 6's Needs you routes through createApp (lean/item-routes.ts): the page's one read, one
// answer route and one undo route for every kind, the owner only and from an allowed origin, and
// the old answer routes gone (404).
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { itemRoutes } from "./item-routes.ts";
import { createItems } from "./items.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("item routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let items: ReturnType<typeof createItems>;
  let olli: string;
  let pics: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    olli = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Olli', 'live') RETURNING id`)).rows[0]!.id;
    items = createItems({ pool: db.pool, schema: s });
    pics = await mkdtemp(join(tmpdir(), "item-pictures-"));
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: { routes: itemRoutes({ items, allowedOrigins: [ORIGIN], picturesRoot: pics }), ownerPasswordHash: leanOwnerHash(db.pool, s) },
      }),
    );
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    await rm(pics, { recursive: true, force: true });
  });
  const get = async (path: string, c = cookie) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie: c } });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const send = async (path: string, body?: unknown, o: { origin?: string; cookie?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method: "POST", headers: { "content-type": "application/json", cookie: o.cookie ?? cookie, origin: o.origin ?? ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("Needs you in one read; a question answered and undone; a plan OK; one route each, every kind", async () => {
    const q = await items.raise({ kind: "question", agentId: olli, title: "Which bucket?", payload: { options: ["a", "b"], recommended: 1 } });
    const plan = await items.raise({ kind: "plan", agentId: olli, title: "Plan: both names" });
    const list = await get("/api/items");
    expect(list.body).toMatchObject({ open: [{ id: q.id, kind: "question", state: "open", agent: { name: "Olli" } }, { id: plan.id, kind: "plan" }], answered: [] });
    expect((await get(`/api/items/${q.id}`)).body.item).toMatchObject({ id: q.id, payload: { options: ["a", "b"] } });
    expect((await send(`/api/items/${q.id}/answer`, { choice: "b" })).body.item).toMatchObject({ state: "yes", answer: { choice: "b" } });
    expect((await send(`/api/items/${q.id}/answer`, { choice: "a" })).status).toBe(409);
    expect((await send(`/api/items/${q.id}/undo`)).body.item).toMatchObject({ state: "undone", answer: null });
    expect((await send(`/api/items/${plan.id}/answer`, { choice: "yes" })).body.item.state).toBe("yes");
    expect((await get("/api/items")).body).toMatchObject({ open: [{ id: q.id, state: "undone" }], answered: [{ id: plan.id }] });
    expect((await send(`/api/items/${plan.id}/answer`, { choice: "maybe" })).status).toBe(409);
    expect((await send(`/api/items/${q.id}/answer`, { choice: "c" })).body).toMatchObject({ error: "bad_input" });
    expect((await get("/api/items/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("a push card's picture: only one the card names, as an image, the owner's only (stuck-work §13)", async () => {
    const q = await items.raise({ kind: "git", agentId: olli, title: "Olli wants to push to test", payload: { git: { action: "push", branch: "test" }, pictures: [{ n: 1, name: "today.png", type: "image/png" }] } });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    await mkdir(join(pics, q.id));
    await writeFile(join(pics, q.id, "1.png"), png);
    await writeFile(join(pics, q.id, "2.png"), png);
    const r = await fetch(`${app.base}/api/items/${q.id}/pictures/1`, { headers: { cookie } });
    expect([r.status, r.headers.get("content-type"), r.headers.get("x-content-type-options")]).toEqual([200, "image/png", "nosniff"]);
    expect(Buffer.from(await r.arrayBuffer())).toEqual(png);
    // Not named on the card, not a number, someone else's.
    expect((await fetch(`${app.base}/api/items/${q.id}/pictures/2`, { headers: { cookie } })).status).toBe(404);
    expect((await fetch(`${app.base}/api/items/${q.id}/pictures/x`, { headers: { cookie } })).status).toBe(404);
    expect((await fetch(`${app.base}/api/items/${q.id}/pictures/1`, { headers: { cookie: "crew_session=nope" } })).status).toBe(401);
  });

  it("owner only, from an allowed origin; the old answer routes are gone", async () => {
    const q = await items.raise({ kind: "plan", agentId: olli, title: "Plan" });
    expect((await get("/api/items", "crew_session=nope")).status).toBe(401);
    expect((await send(`/api/items/${q.id}/answer`, { choice: "yes" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send(`/api/items/${q.id}/answer`, { choice: "yes" }, { cookie: "crew_session=nope" })).status).toBe(401);
    expect((await items.get(q.id)).state).toBe("open");
    for (const p of ["/api/queue", "/api/queue/x/decision", "/api/queue/x/answers", "/api/questions/x", "/api/questions/x/answer", "/api/questions/x/undo", "/api/lessons/x/answer", "/api/lessons/x/undo"]) expect((await get(p)).status, p).toBe(404);
    expect((await send("/api/queue/x/decision", { decision: "approve" })).status).toBe(404);
  });
});
