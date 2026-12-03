// The claim through the API: before it, nothing but the claim answers; the claim signs the
// owner in; wrong codes are counted like wrong passwords.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type AppDeps } from "./app.ts";
import { createClaim, newCode, type Claim } from "./claim.ts";
import { freshSchema, testDatabaseUrl } from "./db/testdb.ts";
import { verifyPassword } from "./password.ts";
import { createDbSessionStore, createSessionStore } from "./sessions.ts";
import { listen, sessionCookie, type Running } from "./test-helpers.ts";

const ORIGIN = "http://127.0.0.1:3290";
const PASSWORD = "a long enough password";
const web = realpathSync(mkdtempSync(join(tmpdir(), "crew-claim-web-")));
mkdirSync(web, { recursive: true });
writeFileSync(join(web, "setup.html"), "<!doctype html><title>Setup</title>");
writeFileSync(join(web, "lessons.html"), "<!doctype html><title>Lessons</title>");
afterAll(() => rmSync(web, { recursive: true, force: true }));

const post = (app: Running, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(app.base + path, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });

/** Every route the owner's pages and agents use, as method and path. */
const ROUTES: [string, string][] = [
  ["GET", "/api/session"],
  ["POST", "/api/session"],
  ["DELETE", "/api/session"],
  ["GET", "/api/queue"],
  ["GET", "/api/work"],
  ["GET", "/api/team"],
  ["GET", "/api/usage"],
  ["GET", "/api/chats"],
  ["GET", "/api/setup/tools"],
  ["PUT", "/api/setup/company"],
  ["POST", "/api/hires"],
  ["GET", "/api/projects"],
  ["GET", "/api/agents"],
  ["GET", "/api/tasks/x"],
  ["POST", "/api/agent/tools/propose_task"],
  ["GET", "/api/nope"],
  ["PUT", "/api/setup/state"],
  ["GET", "/api/setup/claim"],
];

describe("before anyone claims (no database)", () => {
  let app: Running;
  beforeEach(async () => {
    app = await listen(createApp({ ownerPasswordHash: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], webDir: web }));
  });
  afterEach(() => app.close());

  it("answers every route but health, state and the claim with 403 not_claimed, and still serves pages", async () => {
    for (const [method, path] of ROUTES) {
      const res = await fetch(app.base + path, { method, headers: { "content-type": "application/json", authorization: "Bearer pcp_x" }, ...(method === "GET" ? {} : { body: "{}" }) });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await res.json()).toEqual({ error: "not_claimed" });
    }
    expect((await fetch(app.base + "/api/health")).status).toBe(200);
    expect((await fetch(app.base + "/setup.html")).status).toBe(200);
    expect(await (await fetch(app.base + "/api/setup/state")).json()).toEqual({ claimed: false, signedIn: false, restart: "manual" });
  });

  it("sends every page but setup's to the claim, and still serves the files pages load", async () => {
    for (const p of ["/", "/lessons.html", "/index.html"]) {
      const res = await fetch(app.base + p, { redirect: "manual" });
      expect(res.status, p).toBe(302);
      expect(res.headers.get("location"), p).toBe("/setup.html");
    }
    expect((await fetch(app.base + "/setup.html", { redirect: "manual" })).status).toBe(200);
  });

  it("says the claim is off without a database", async () => {
    expect((await post(app, "/api/setup/claim", { code: newCode(), name: "Kari", password: PASSWORD })).status).toBe(503);
  });
});

describe.skipIf(!testDatabaseUrl)("claiming through the API", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let claim: Claim;
  let app: Running;
  let clock = 1_800_000_000_000;
  const now = () => clock;
  const start = async (over: Partial<AppDeps> = {}) => {
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim,
        sessions: createDbSessionStore(db.pool, { now }),
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        now,
        ...over,
      }),
    );
  };
  beforeEach(async () => {
    clock = 1_800_000_000_000;
    db = await freshSchema();
    claim = await createClaim({ pool: db.pool, now });
    await start();
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });

  it("claims with a good code: stores a scrypt hash, signs the owner in, and opens every route", async () => {
    const { code } = await claim.issue();
    expect(await (await post(app, "/api/setup/claim/check", { code })).json()).toEqual({ valid: true });
    const res = await post(app, "/api/setup/claim", { code, name: "  Kari  ", password: PASSWORD });
    expect(res.status).toBe(200);
    const cookie = sessionCookie(res);
    const hash = claim.passwordHash()!;
    expect(hash).toMatch(/^scrypt:/);
    expect(await verifyPassword(PASSWORD, hash)).toBe(true);
    expect(claim.ownerName()).toBe("Kari");
    expect(JSON.stringify((await db.pool.query("SELECT value FROM settings WHERE key = 'instance'")).rows)).not.toContain(PASSWORD);
    expect(await (await fetch(app.base + "/api/setup/state", { headers: { cookie } })).json()).toMatchObject({ claimed: true, signedIn: true });
    expect((await fetch(app.base + "/api/session", { headers: { cookie } })).status).toBe(200);
    // Past the gate now: signed out is 401, not 403.
    expect((await fetch(app.base + "/api/queue")).status).toBe(401);
    // And the password signs in like any other.
    expect((await post(app, "/api/session", { password: PASSWORD })).status).toBe(200);
  });

  it("refuses a used, an expired and a wrong code, and a second claim", async () => {
    const used = await claim.issue();
    expect((await post(app, "/api/setup/claim", { code: used.code, name: "Kari", password: PASSWORD })).status).toBe(200);
    expect(await (await post(app, "/api/setup/claim", { code: used.code, name: "Eve", password: PASSWORD })).json()).toEqual({ error: "already_claimed" });
    expect((await post(app, "/api/setup/claim/check", { code: used.code })).status).toBe(409);

    await app.close();
    await db.drop();
    db = await freshSchema();
    claim = await createClaim({ pool: db.pool, now });
    await start();
    const old = await claim.issue();
    clock += 60 * 60 * 1000;
    for (const code of [old.code, newCode(), "nonsense", ""]) {
      const res = await post(app, "/api/setup/claim", { code, name: "Kari", password: PASSWORD });
      expect(res.status, code).toBe(401);
      expect(await res.json()).toEqual({ error: "code_invalid" });
    }
    expect(claim.passwordHash()).toBeNull();
  });

  it("checks the name and password before the code, and says which field", async () => {
    const { code } = await claim.issue();
    for (const [body, field] of [
      [{ code, name: "", password: PASSWORD }, "name"],
      [{ code, name: "x".repeat(81), password: PASSWORD }, "name"],
      [{ code, name: "Ka\nri", password: PASSWORD }, "name"],
      [{ code, name: "Kari", password: "short" }, "password"],
      [{ code, name: "Kari" }, "password"],
    ] as const) {
      const res = await post(app, "/api/setup/claim", body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad_input", field });
    }
    // None of those used the code.
    expect((await post(app, "/api/setup/claim/check", { code })).status).toBe(200);
  });

  it("locks the claim after 5 wrong codes for 15 minutes, and says when to try again", async () => {
    const { code } = await claim.issue();
    for (let i = 0; i < 3; i++) expect((await post(app, "/api/setup/claim", { code: newCode(), name: "Kari", password: PASSWORD })).status).toBe(401);
    for (let i = 0; i < 2; i++) expect((await post(app, "/api/setup/claim/check", { code: newCode() })).status).toBe(401);
    const locked = await post(app, "/api/setup/claim", { code, name: "Kari", password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(await locked.json()).toEqual({
      error: "too_many_attempts",
      retryAfter: 900,
      message: "Too many tries from here. Try again in 15 minutes, or make a new link with weemuu setup-link.",
    });
    expect(locked.headers.get("retry-after")).toBe("900");
    clock += 10 * 60 * 1000;
    expect(((await (await post(app, "/api/setup/claim/check", { code })).json()) as { retryAfter: number }).retryAfter).toBe(300);
    clock += 5 * 60 * 1000 + 1;
    expect((await post(app, "/api/setup/claim", { code, name: "Kari", password: PASSWORD })).status).toBe(200);
  });

  it("locks out one address, not the owner at another (X-Real-IP from a proxy on this machine)", async () => {
    const { code } = await claim.issue();
    const from = (ip: string) => ({ "x-real-ip": ip });
    for (let i = 0; i < 5; i++) expect((await post(app, "/api/setup/claim/check", { code: newCode() }, from("198.51.100.66"))).status).toBe(401);
    expect((await post(app, "/api/setup/claim", { code, name: "Eve", password: PASSWORD }, from("198.51.100.66"))).status).toBe(429);
    // A junk X-Real-IP is ignored: that's the proxy's own address, not locked yet.
    expect((await post(app, "/api/setup/claim/check", { code }, from("not an ip"))).status).toBe(200);
    expect((await post(app, "/api/setup/claim", { code, name: "Kari", password: PASSWORD }, from("203.0.113.5"))).status).toBe(200);
    expect(claim.ownerName()).toBe("Kari");
  });

  it("stops everyone after 50 wrong codes in 15 minutes, as a backstop", async () => {
    for (let ip = 1; ip <= 10; ip++) {
      for (let i = 0; i < 5; i++) expect((await post(app, "/api/setup/claim/check", { code: newCode() }, { "x-real-ip": `198.51.100.${ip}` })).status).toBe(401);
    }
    const res = await post(app, "/api/setup/claim/check", { code: newCode() }, { "x-real-ip": "203.0.113.5" });
    expect(res.status).toBe(429);
    clock += 15 * 60 * 1000 + 1;
    expect((await post(app, "/api/setup/claim/check", { code: newCode() }, { "x-real-ip": "203.0.113.5" })).status).toBe(401);
  });

  it("counts wrong codes sent at the same time", async () => {
    const statuses = await Promise.all(Array.from({ length: 10 }, () => post(app, "/api/setup/claim/check", { code: newCode() }).then((r) => r.status)));
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  });

  it("refuses a claim from another site", async () => {
    const { code } = await claim.issue();
    expect((await post(app, "/api/setup/claim", { code, name: "Kari", password: PASSWORD }, { origin: "https://evil.example" })).status).toBe(403);
    expect(claim.passwordHash()).toBeNull();
  });

  it("lets .env's password hash win: then there is nothing to claim", async () => {
    await app.close();
    await start({ ownerPasswordHash: "scrypt:fromenv" });
    const { code } = await claim.issue();
    expect((await post(app, "/api/setup/claim", { code, name: "Kari", password: PASSWORD })).status).toBe(409);
    expect((await fetch(app.base + "/api/queue")).status).toBe(401);
  });
});
