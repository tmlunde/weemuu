// The claim (lean/claim.ts): POST /api/setup/claim writes the owner's name and
// password hash to lean.owner, the row sign-in reads, so a fresh lean install can sign in. The
// code is used once and every other code retired; a second claim is already_claimed; the old
// settings.instance is never written.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createClaim } from "../claim.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { leanClaim } from "./claim.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "a long enough password";

describe.skipIf(!testDatabaseUrl)("the lean claim (lean.owner)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
  });
  afterEach(async () => {
    await app?.close();
    await db.drop();
  });

  async function start() {
    const claim = await createClaim({ pool: db.pool });
    app = await listen(
      createApp({ ownerPasswordHash: null, claim, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: [], ownerPasswordHash: leanOwnerHash(db.pool, s), claim: leanClaim(db.pool, s) } }),
    );
    return claim;
  }
  const post = (path: string, body: unknown) => fetch(`${app.base}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) });

  it("claims into lean.owner, signs in with that password, and only once", async () => {
    const claim = await start();
    const { code } = await claim.issue();
    const spare = await claim.issue();
    expect(await (await fetch(`${app.base}/api/setup/state`)).json()).toMatchObject({ claimed: false });
    const r = await post("/api/setup/claim", { code, name: "Ada", password: PASSWORD });
    expect(r.status).toBe(200);
    expect(sessionCookie(r)).toMatch(/crew_session=/);
    const owner = (await db.pool.query(`SELECT name, password_hash, onboarding FROM ${s}.owner`)).rows[0];
    expect(owner).toMatchObject({ name: "Ada", onboarding: { account: { doneAt: expect.any(String) } } });
    expect(owner.password_hash).toMatch(/^scrypt/);
    // The old settings row is never written: the lean owner is the one source.
    expect((await db.pool.query("SELECT count(*)::int AS n FROM settings WHERE key = 'instance'")).rows[0].n).toBe(0);
    // Signed out, the password from the claim signs in.
    const signIn = await post("/api/session", { password: PASSWORD });
    expect(signIn.status).toBe(200);
    expect((await post("/api/session", { password: "not the password at all" })).status).toBe(401);
    // A second claim, even with a fresh code: already claimed. The spare code was retired.
    expect((await post("/api/setup/claim", { code: spare.code, name: "Someone", password: PASSWORD })).status).toBe(409);
    expect(await leanClaim(db.pool, s)({ code: spare.code, name: "x", passwordHash: "y" })).toBe("already_claimed");
    expect((await db.pool.query(`SELECT name FROM ${s}.owner`)).rows[0].name).toBe("Ada");
  });

  it("a wrong or used code claims nothing", async () => {
    const claim = await start();
    expect((await post("/api/setup/claim", { code: "MUU-AAAA-BBBB", name: "T", password: PASSWORD })).status).toBe(401);
    expect(await leanClaim(db.pool, s)({ code: "not a code", name: "T", passwordHash: "h" })).toBe("code_invalid");
    const { code } = await claim.issue();
    await db.pool.query("UPDATE setup_code SET used_at = now()");
    expect(await leanClaim(db.pool, s)({ code, name: "T", passwordHash: "h" })).toBe("code_invalid");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.owner WHERE password_hash IS NOT NULL`)).rows[0].n).toBe(0);
  });

  it("two claims at once: one wins", async () => {
    const claim = await start();
    const { code } = await claim.issue();
    const c = leanClaim(db.pool, s);
    const results = await Promise.all([c({ code, name: "A", passwordHash: "ha" }), c({ code, name: "B", passwordHash: "hb" })]);
    expect(results.filter((r) => r === "claimed")).toHaveLength(1);
  });
});
