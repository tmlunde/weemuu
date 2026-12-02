import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HEALTH_PATH } from "@workforce/shared";
import { createApp, type AppDeps } from "./app.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { createSessionStore, SESSION_TTL_MS } from "./sessions.ts";
import { listen, sessionCookie, type Running } from "./test-helpers.ts";

const PASSWORD = "correct horse battery staple";
// Low cost keeps the tests fast; real hashes use the default cost.
const HASH = await hashPassword(PASSWORD, { cost: 1024 });

let clock = 1_800_000_000_000;
let app: Running;

function deps(over: Partial<AppDeps> = {}): AppDeps {
  return {
    ownerPasswordHash: HASH,
    sessions: createSessionStore({ now: () => clock }),
    // One owner route, standing in for the lean routes: it answers only past the sign-in check.
    lean: { routes: [async (_req, res, path) => (path === "/api/shell" ? (res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}'), true) : false)] },
    cookieSecure: false,
    allowedOrigins: ["http://127.0.0.1:5173"],
    now: () => clock,
    ...over,
  };
}

async function start(over: Partial<AppDeps> = {}) {
  app = await listen(createApp(deps(over)));
}

const signIn = (password: string, headers: Record<string, string> = {}) =>
  fetch(`${app.base}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ password }),
  });

beforeEach(() => start());
afterEach(() => app.close());

describe("password hashing", () => {
  it("verifies the right password and rejects others", async () => {
    expect(await verifyPassword(PASSWORD, HASH)).toBe(true);
    expect(await verifyPassword("wrong", HASH)).toBe(false);
    expect(await verifyPassword(PASSWORD, "not-a-hash")).toBe(false);
  });

  it("salts every hash", async () => {
    expect(await hashPassword(PASSWORD, { cost: 1024 })).not.toBe(HASH);
  });
});

describe("owner sign-in", () => {
  it("keeps the health check public", async () => {
    expect((await fetch(app.base + HEALTH_PATH)).status).toBe(200);
  });

  it("reports signed out without a session", async () => {
    const res = await fetch(`${app.base}/api/session`);
    expect(res.status).toBe(401);
  });

  it("refuses a wrong password", async () => {
    const res = await signIn("wrong");
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("signs in with the right password and sets a locked-down cookie", async () => {
    const res = await signIn(PASSWORD);
    expect(res.status).toBe(200);
    const set = res.headers.get("set-cookie") ?? "";
    expect(set).toMatch(/^crew_session=[A-Za-z0-9_-]{43};/);
    expect(set).toMatch(/; HttpOnly/);
    expect(set).toMatch(/; SameSite=Strict/);
    expect(set).toMatch(/; Path=\//);
    expect(set).not.toMatch(/; Secure/);
  });

  it("answers with where to go next only when it is a path on this site (no open redirect)", async () => {
    const withNext = (next: unknown) =>
      fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD, next }) }).then((r) => r.json());
    expect(await withNext("/n.html?PHO-12")).toMatchObject({ signedIn: true, next: "/n.html?PHO-12" });
    for (const bad of ["https://evil.example/", "//evil.example", "/\\evil.example", "javascript:alert(1)", 7]) expect((await withNext(bad)).next).toBeNull();
    expect((await (await signIn(PASSWORD)).json()).next).toBeNull();
  });

  it("marks the cookie Secure when configured", async () => {
    await app.close();
    await start({ cookieSecure: true });
    expect((await signIn(PASSWORD)).headers.get("set-cookie")).toMatch(/; Secure/);
  });

  it("knows the owner while the session lasts, then forgets", async () => {
    const cookie = sessionCookie(await signIn(PASSWORD));
    const me = await fetch(`${app.base}/api/session`, { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ signedIn: true, expiresAt: new Date(clock + SESSION_TTL_MS).toISOString(), role: "owner", name: "Owner" });

    clock += SESSION_TTL_MS + 1;
    expect((await fetch(`${app.base}/api/session`, { headers: { cookie } })).status).toBe(401);
  });

  it("signs out and the old cookie stops working", async () => {
    const cookie = sessionCookie(await signIn(PASSWORD));
    const out = await fetch(`${app.base}/api/session`, { method: "DELETE", headers: { cookie } });
    expect(out.status).toBe(204);
    expect(out.headers.get("set-cookie")).toMatch(/^crew_session=; .*Max-Age=0/);
    expect((await fetch(`${app.base}/api/session`, { headers: { cookie } })).status).toBe(401);
  });

  it("ignores a made-up cookie", async () => {
    const cookie = `crew_session=${"a".repeat(43)}`;
    expect((await fetch(`${app.base}/api/session`, { headers: { cookie } })).status).toBe(401);
  });

  it("refuses sign-in before anyone has claimed this Weemuu", async () => {
    await app.close();
    await start({ ownerPasswordHash: null });
    const res = await signIn(PASSWORD);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "not_claimed" });
  });

  it("signs in with the password the claim stored when .env has none", async () => {
    await app.close();
    await start({ ownerPasswordHash: null, claim: { passwordHash: () => HASH, check: async () => false, claim: async () => "already_claimed" } });
    expect((await signIn(PASSWORD)).status).toBe(200);
  });

  it("says when to try again after too many wrong passwords", async () => {
    for (let i = 0; i < 5; i++) await signIn("wrong");
    const res = await signIn(PASSWORD);
    expect(await res.json()).toEqual({ error: "too_many_attempts", retryAfter: 900 });
    expect(res.headers.get("retry-after")).toBe("900");
  });

  it("slows down guessing: 5 wrong passwords lock sign-in for 15 minutes", async () => {
    for (let i = 0; i < 5; i++) expect((await signIn("wrong")).status).toBe(401);
    expect((await signIn(PASSWORD)).status).toBe(429);
    clock += 15 * 60 * 1000 + 1;
    expect((await signIn(PASSWORD)).status).toBe(200);
  });

  it("counts wrong passwords sent at the same time: no more than 5 are checked", async () => {
    const statuses = await Promise.all(Array.from({ length: 12 }, () => signIn("wrong").then((r) => r.status)));
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
    expect((await signIn(PASSWORD)).status).toBe(429);
  });

  it("refuses a sign-in from another site", async () => {
    const res = await signIn(PASSWORD, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it("accepts a sign-in from the web app's origin", async () => {
    expect((await signIn(PASSWORD, { origin: "http://127.0.0.1:5173" })).status).toBe(200);
  });

  it("refuses a sign-in that isn't JSON (no plain form posts)", async () => {
    const res = await fetch(`${app.base}/api/session`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `password=${encodeURIComponent(PASSWORD)}`,
    });
    expect(res.status).toBe(415);
  });

  it("refuses a body that is too large", async () => {
    expect((await signIn("x".repeat(20_000))).status).toBe(413);
  });

  it("refuses broken JSON", async () => {
    const res = await fetch(`${app.base}/api/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(res.status).toBe(400);
  });
});

describe("owner-only routes", () => {
  it("need a session", async () => {
    expect((await fetch(`${app.base}/api/shell`)).status).toBe(401);
  });

  it("answer with a session", async () => {
    const cookie = sessionCookie(await signIn(PASSWORD));
    const res = await fetch(`${app.base}/api/shell`, { headers: { cookie } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("are a 404 past the session check when no route answers", async () => {
    const cookie = sessionCookie(await signIn(PASSWORD));
    expect((await fetch(`${app.base}/api/paperclip/status`, { headers: { cookie } })).status).toBe(404);
  });
});
