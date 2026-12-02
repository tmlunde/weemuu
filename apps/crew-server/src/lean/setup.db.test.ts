// Setup (lean/setup.ts and its routes): every step is kept on lean.owner, the
// team's name and goals too (no Paperclip company, no restart), the plan share is owner.plan, and
// the first Tech Lead is a live lean.agent once Claude is signed in. Answers keep the shapes the
// setup page reads (setup-view.ts SetupState, CompanyView).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { leanOwnerHash } from "./owner.ts";
import { createLeanSetup } from "./setup.ts";
import { setupRoutes } from "./setup-routes.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";

describe.skipIf(!testDatabaseUrl)("setup over lean.owner", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let signedIn: boolean;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    signedIn = false;
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash, onboarding) VALUES (true, 'Ada', $1, '{"account":{"doneAt":"2026-12-01T00:00:00.000Z"}}')`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    const setup = createLeanSetup({ pool: db.pool, schema: s, config: { publicUrl: null, setInEnv: { publicUrl: false, ownerPassword: false } }, restart: { mode: "manual" }, checkClaude: async () => ({ installed: true, signedIn }), plans: [{ id: "light" }, { id: "normal" }, { id: "heavy" }] });
    app = await listen(
      createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], firstRun: setup, lean: { routes: setupRoutes({ setup, telegram: null, allowedOrigins: [ORIGIN] }), ownerPasswordHash: leanOwnerHash(db.pool, s) } }),
    );
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const get = async (path: string) => (await fetch(`${app.base}${path}`, { headers: { cookie } })).json();
  const send = (path: string, method: string, body: unknown = {}) => fetch(`${app.base}${path}`, { method, headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify(body) });

  it("walks the steps on lean.owner: state, name, you, progress", async () => {
    expect(await get("/api/setup/state")).toMatchObject({ claimed: true, signedIn: true, ownerName: "Ada", next: "name", companyId: null, steps: { account: { doneAt: "2026-12-01T00:00:00.000Z" }, name: null }, claude: { installed: true, signedIn: false } });
    // Normal until the owner picks: the page reads null as broken limits.
    expect(await get("/api/setup/company")).toEqual({ company: null, goals: [], plan: "normal", plans: [{ id: "light" }, { id: "normal" }, { id: "heavy" }] });
    const named = await send("/api/setup/company", "PUT", { name: "  Photon  " });
    // Saved at once: no Paperclip company, so no restart.
    expect(named.status).toBe(200);
    expect(await named.json()).toMatchObject({ company: { id: "team", name: "Photon", description: "" }, goals: [], plan: "normal" });
    expect((await send("/api/setup/profile", "PUT", { name: "Tor", role: "Founder" })).status).toBe(200);
    expect(await get("/api/setup/profile")).toEqual({ name: "Tor", role: "Founder" });
    expect((await send("/api/setup/progress", "POST", { step: "github", done: true })).status).toBe(200);
    // The server's own steps can't be marked from the page.
    expect((await send("/api/setup/progress", "POST", { step: "name", done: true })).status).toBe(400);
    const st = (await get("/api/setup/state")) as { next: string; ownerName: string; steps: Record<string, unknown> };
    expect(st.next).toBe("claude");
    expect(st.ownerName).toBe("Tor");
    expect(Object.keys(st.steps)).toEqual(["account", "name", "you", "claude", "github", "servers", "telegram"]);
    // No settings row was read or written for any of it.
    expect((await db.pool.query("SELECT count(*)::int AS n FROM settings WHERE key IN ('instance', 'setup')")).rows[0].n).toBe(0);
  });

  it("goals and the plan share go on the owner row; bad input is refused with its words", async () => {
    const r = await send("/api/setup/company", "PUT", { name: "Photon", description: "Sound at sea", goals: [{ title: "Ship the scanner" }, { title: "  " }], plan: "normal" });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ error: "bad_input", message: expect.any(String) });
    const ok = (await (await send("/api/setup/company", "PUT", { name: "Photon", description: "Sound at sea", goals: [{ title: "Ship the scanner" }], plan: "normal" })).json()) as { goals: { id: string; title: string }[] };
    expect(ok).toMatchObject({ company: { name: "Photon", description: "Sound at sea" }, goals: [{ title: "Ship the scanner" }], plan: "normal" });
    expect((await db.pool.query(`SELECT goals, plan FROM ${s}.owner`)).rows[0]).toEqual({ goals: ok.goals, plan: "normal" });
    expect(await (await send("/api/setup/plan", "PUT", { plan: "heavy" })).json()).toMatchObject({ plan: "heavy" });
    expect((await send("/api/setup/plan", "PUT", { plan: "all" })).status).toBe(400);
    expect((await send("/api/setup/company", "PUT", { name: "x".repeat(101) })).status).toBe(400);
    expect((await send("/api/setup/company", "PUT", { name: "Photon", goals: [1, 2, 3, 4].map((n) => ({ title: `g${n}` })) })).status).toBe(400);
    // From another site: refused before anything is read.
    expect((await fetch(`${app.base}/api/setup/plan`, { method: "PUT", headers: { "content-type": "application/json", cookie, origin: "https://evil.example" }, body: '{"plan":"light"}' })).status).toBe(403);
  });

  it("the first Tech Lead joins as a live lean agent once Claude is signed in; only the first skips the trial", async () => {
    expect(await get("/api/setup/lead")).toEqual({ lead: null });
    const early = await send("/api/setup/lead", "POST");
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ error: "claude_signed_out" });
    signedIn = true;
    const joined = (await (await send("/api/setup/lead", "POST")).json()) as { lead: { id: string; name: string; stage: string } };
    expect(joined.lead).toMatchObject({ name: "Duuni", stage: "live" });
    // Twice is the same Lead.
    expect(((await (await send("/api/setup/lead", "POST")).json()) as typeof joined).lead.id).toBe(joined.lead.id);
    const row = (await db.pool.query(`SELECT role, stage, personality FROM ${s}.agent`)).rows;
    expect(row).toHaveLength(1);
    expect(row[0]).toMatchObject({ role: "tech_lead", stage: "live" });
    expect(row[0].personality).toContain("You are Duuni, the team's Tech Lead.");
    await db.pool.query(`UPDATE ${s}.agent SET stage = 'gone', left_at = now()`);
    expect(await (await send("/api/setup/lead", "POST")).json()).toMatchObject({ error: "not_first" });
  });
});
