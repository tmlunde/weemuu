// Sign-in: the owner's password hash comes from lean.owner (lean/owner.ts)
// instead of the claim's; .env's still wins. The check, the sessions and the 5-tries lockout are
// app.ts's as before. lean/owner.db.test.ts reads the real row.
import { afterEach, describe, expect, it } from "vitest";
import { createApp, type AppDeps } from "./app.ts";
import { hashPassword } from "./password.ts";
import { createSessionStore } from "./sessions.ts";
import { listen, sessionCookie, type Running } from "./test-helpers.ts";

const LEAN_PASSWORD = "the lean owner's password";
const CLAIM_PASSWORD = "the claim's old password";
const ENV_PASSWORD = "the password set in .env";
const [LEAN_HASH, CLAIM_HASH, ENV_HASH] = (await Promise.all([LEAN_PASSWORD, CLAIM_PASSWORD, ENV_PASSWORD].map((p) => hashPassword(p, { cost: 1024 })))) as [string, string, string];
const ORIGIN = "http://127.0.0.1:5173";

let app: Running;
afterEach(() => app.close());

const claim = { passwordHash: () => CLAIM_HASH, check: async () => false, claim: async () => "code_invalid" as const };

async function start(leanHash: () => Promise<string | null>, over: Partial<AppDeps> = {}) {
  app = await listen(createApp({ ownerPasswordHash: null, claim, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: [], ownerPasswordHash: leanHash }, ...over }));
}
const signIn = (password: string) => fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password }) });

describe("sign-in with the lean owner", () => {
  it("takes lean.owner's password, not the claim's; GET and DELETE /api/session work as before", async () => {
    let reads = 0;
    await start(async () => (reads++, LEAN_HASH));
    expect((await signIn(CLAIM_PASSWORD)).status).toBe(401);
    const ok = await signIn(LEAN_PASSWORD);
    expect(ok.status).toBe(200);
    const cookie = sessionCookie(ok);
    expect(await (await fetch(`${app.base}/api/session`, { headers: { cookie } })).json()).toMatchObject({ signedIn: true });
    expect((await fetch(`${app.base}/api/session`, { method: "DELETE", headers: { cookie, origin: ORIGIN } })).status).toBe(204);
    expect((await fetch(`${app.base}/api/session`, { headers: { cookie } })).status).toBe(401);
    // Read at every check, so a password changed in lean.owner counts at once.
    expect(reads).toBeGreaterThanOrEqual(4);
  });

  it(".env's CREW_OWNER_PASSWORD_HASH still wins", async () => {
    await start(async () => LEAN_HASH, { ownerPasswordHash: ENV_HASH });
    expect((await signIn(LEAN_PASSWORD)).status).toBe(401);
    expect((await signIn(ENV_PASSWORD)).status).toBe(200);
  });

  it("no lean owner (or no hash yet): not claimed, even with the claim's old one", async () => {
    await start(async () => null);
    expect(await (await fetch(`${app.base}/api/setup/state`)).json()).toMatchObject({ claimed: false });
    expect((await fetch(`${app.base}/api/shell`)).status).toBe(403);
    expect((await signIn(CLAIM_PASSWORD)).status).toBe(403);
  });

  it("a failed read of lean.owner is no_database, never not claimed or signed in", async () => {
    await start(() => Promise.reject(new Error("connection refused")));
    for (const r of [await fetch(`${app.base}/api/shell`), await signIn(LEAN_PASSWORD)]) {
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: "no_database" });
    }
  });

  it("keeps the lockout: 5 wrong tries, then even the right one waits", async () => {
    await start(async () => LEAN_HASH);
    for (let i = 0; i < 5; i++) expect((await signIn(`wrong ${i}`)).status).toBe(401);
    expect((await signIn(LEAN_PASSWORD)).status).toBe(429);
  });
});
