// Part 4's routes through createApp (lean/team-routes.ts): the three pages' loaders, hire, the
// one PATCH, Let go then a rehire of the same role, the old per-setting routes gone, and a
// write without the owner's session or from another origin refused.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { leanOwnerHash } from "./owner.ts";
import { createLeanTeam } from "./team.ts";
import { teamRoutes } from "./team-routes.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("team routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live')`);
    const team = createLeanTeam({ pool: db.pool, schema: s, defaultModel: "claude-opus-5-5" });
    const routes = teamRoutes({ team, allowedOrigins: [ORIGIN] });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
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

  it("hire, go live, change settings, let go, and hire the same role again", async () => {
    const hiring = await get("/api/hires");
    expect(hiring.body).toMatchObject({ trials: false, sandbox: { ok: true }, hires: [{ name: "Duuni", stage: "live" }] });
    const made = await send("/api/hires", "POST", { role: "ops", name: "Olli", personality: "You are {name}." });
    expect(made.status).toBe(201);
    const id = made.body.hire.id as string;
    // Any number per role (H1): a second Ops, and Who's next? on GET.
    expect((await send("/api/hires", "POST", { role: "ops", name: "Oda", personality: "x" })).status).toBe(201);
    expect((await send("/api/hires", "POST", { role: "ops", name: "oda", personality: "x" })).body).toMatchObject({ error: "name_taken", message: expect.any(String) });
    expect((await get("/api/hires")).body.suggestion).toMatchObject({ role: expect.any(String), way: expect.any(String), name: expect.any(String), why: expect.any(String) });
    expect((await send(`/api/hires/${id}/trial`, "POST", {})).status).toBe(501);
    expect((await get(`/api/hires/${id}/trial`)).body).toEqual({ trial: null, tasks: [] });
    // A hire is live at once (H3); Go live is for an older hire left at stage hired.
    expect((await send(`/api/hires/${id}/live`, "POST", {})).status).toBe(409);
    expect(made.body.hire).toMatchObject({ stage: "live" });

    const team = await get("/api/team");
    expect(team.body.members.map((m: Body) => [m.name, m.mode, m.stage])).toEqual([["Duuni", "manual", "live"], ["Olli", "manual", "live"], ["Oda", "manual", "live"]]);
    const page = await get(`/api/agents/${id}`);
    expect(page.body).toMatchObject({ member: { name: "Olli", role: "Ops" }, skills: ["servers", "deploy"], values: "", notes: [], library: expect.arrayContaining([{ id: "planning", words: expect.any(String) }]) });

    const patched = await send(`/api/agents/${id}`, "PATCH", { mode: "plan", skills: ["servers"], values: "Ask before production.", face: { colour: "#4F6B2E", ears: "long" } });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ member: { mode: "plan" }, skills: ["servers"], values: "Ask before production.", face: { colour: "#4F6B2E", ears: "long" } });
    expect((await get("/api/agents/faces")).body).toEqual({ faces: { [id]: { colour: "#4F6B2E", ears: "long" } } });
    expect((await send(`/api/agents/${id}`, "PATCH", { face: { colour: "red", ears: "long" } })).body).toEqual({ error: "bad_input", field: "face" });
    expect((await send(`/api/agents/${id}`, "PATCH", { mode: "auto" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send(`/api/agents/${id}`, "PATCH", { mode: "auto" }, { cookie: "crew_session=nope" })).status).toBe(401);

    const note = await send("/api/memory", "POST", { scope: "agent", scopeId: id, text: "Uses pnpm" });
    expect((await get(`/api/memory?agent=${id}`)).body.notes).toEqual([expect.objectContaining({ text: "Uses pnpm" })]);
    expect((await send(`/api/memory/${note.body.note.id}/remove`, "POST", {})).status).toBe(200);

    expect((await send(`/api/agents/${id}/pause`, "POST", {})).body.paused).toMatchObject({ by: "owner", canResume: true });
    expect((await send(`/api/agents/${id}/resume`, "POST", {})).body.paused).toBeNull();
    expect((await send(`/api/agents/${id}/let-go`, "POST", {})).body).toEqual({ id, name: "Olli", stage: "gone", cleared: [] });
    expect((await get(`/api/agents/${id}`)).body).toMatchObject({ error: "gone" });
    expect((await get("/api/hires")).body.choices.map((c: Body) => c.id)).toContain("ops");
    expect((await send("/api/hires", "POST", { role: "ops", name: "Olli", personality: "You are {name}." })).status).toBe(201);
  });

  it("the old per-setting routes are gone; a missing Weemuu is 404", async () => {
    for (const p of ["face", "hand", "personality", "model", "freedom"]) expect((await send(`/api/agents/abc/${p}`, "PUT", {})).status, p).toBe(404);
    expect((await get("/api/agents/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});
