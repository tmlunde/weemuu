// weemuu.com's sign-in end to end, with a local stand-in for Google and a fake mailbox (part 8b):
// an invite opens, Google signs in, the hand-off is signed for that one install; used, expired and
// someone else's invites, and people not invited, get their pages; the owner is asked for a
// passkey; email links work once.
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createVault } from "@workforce/crew-server/src/connections/vault.ts";
import { listen, type Running } from "@workforce/crew-server/src/test-helpers.ts";
import { newKeyPair, privateKeyOf, publicKeyOf, signToken, verifyToken, type InviteClaims, type Role } from "@workforce/shared/signed-token";
import { createAccountApp } from "./app.ts";
import { buildAssets } from "./assets.ts";
import { freshAccountSchema, testDatabaseUrl } from "./db.testkit.ts";
import { FAKE_CLIENT, startFakeGoogle } from "./fake-google.ts";
import { createGoogle } from "./google.ts";
import { createKeys, type Keys } from "./keys.ts";
import { memorySender } from "./mail.ts";
import { createPasskeys } from "./passkeys.ts";
import { createStore, type Store } from "./store.ts";

const PHOTON = "https://photon.example.com";
const NOVA = "https://nova.example.com";

describe.skipIf(!testDatabaseUrl)("weemuu.com sign-in", () => {
  let db: Awaited<ReturnType<typeof freshAccountSchema>>;
  let app: Running;
  let google: Awaited<ReturnType<typeof startFakeGoogle>>;
  let store: Store;
  let keys: Keys;
  let mail: ReturnType<typeof memorySender>;
  const photon = newKeyPair();
  const nova = newKeyPair();
  const assets = buildAssets();

  beforeAll(async () => {
    google = await startFakeGoogle();
  });
  afterAll(() => google.close());

  beforeEach(async () => {
    db = await freshAccountSchema();
    store = createStore(db.pool);
    keys = createKeys(db.pool, createVault(randomBytes(32)));
    mail = memorySender();
    await store.addTeam(PHOTON, "Photon", photon.publicKey);
    await store.addTeam(NOVA, "Nova", nova.publicKey);
    const base: { url: string } = { url: "" };
    const handler = (req: Parameters<ReturnType<typeof createAccountApp>>[0], res: Parameters<ReturnType<typeof createAccountApp>>[1]) => real(req, res);
    app = await listen(handler);
    base.url = app.base;
    const real = createAccountApp({
      publicUrl: app.base,
      cookieSecure: false,
      store,
      keys,
      google: createGoogle({ endpoints: { authorize: `${google.url}/authorize`, token: `${google.url}/token`, issuers: [google.url] }, redirectUri: `${app.base}/auth/google/callback`, client: async () => FAKE_CLIENT }),
      googleOrigin: google.url,
      passkeys: createPasskeys({ rpId: "127.0.0.1", rpName: "Weemuu", origin: app.base }),
      mail,
      assets,
    });
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });

  let n = 0;
  const invite = (o: Partial<InviteClaims> = {}, key = photon.privatePem) => {
    const iat = Math.floor(Date.now() / 1000);
    return signToken({ v: 1, typ: "invite", iss: PHOTON, aud: app.base, jti: `invite-${String(++n).padStart(12, "0")}`, iat, exp: iat + 86_400, role: "member" as Role, email: null, team: "Photon", by: "Ada", ...o }, privateKeyOf(key));
  };

  /** A browser: keeps the session cookie and follows nothing by itself. */
  function browser() {
    let cookie = "";
    const go = async (path: string, init: RequestInit = {}) => {
      const r = await fetch(path.startsWith("http") ? path : `${app.base}${path}`, { redirect: "manual", ...init, headers: { ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string>) } });
      const set = r.headers.get("set-cookie");
      if (set?.startsWith("wm_session=")) cookie = set.split(";")[0]!;
      return r;
    };
    return {
      go,
      /** Continue with Google as this person, through the stand-in; the page it ends on. */
      async google(email: string, name = "Kari Nordmann"): Promise<{ status: number; text: string }> {
        const start = await go("/auth/google/start", { method: "POST", headers: { origin: app.base, "content-type": "application/x-www-form-urlencoded" }, body: "" });
        expect(start.status).toBe(303);
        const q = new URL(start.headers.get("location")!).searchParams;
        expect(q.get("scope")).toBe("openid email profile");
        const back = await fetch(`${google.url}/authorize`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ redirect_uri: q.get("redirect_uri")!, state: q.get("state")!, nonce: q.get("nonce")!, code_challenge: q.get("code_challenge")!, email, name }).toString() });
        const cb = await go(back.headers.get("location")!.replace(/^http:\/\/[^/]+/, ""));
        if (cb.status !== 303) return { status: cb.status, text: await cb.text() };
        const page = await go(cb.headers.get("location")!);
        const text = await page.text();
        // The first time, someone who isn't an owner is offered a passkey: Not now.
        if (text.includes('action="/auth/passkey/skip"')) {
          expect(text).toContain("Add a passkey");
          await go("/auth/passkey/skip", { method: "POST", headers: { origin: app.base, "content-type": "application/x-www-form-urlencoded" }, body: "" });
          const after = await go("/next");
          return { status: after.status, text: await after.text() };
        }
        return { status: page.status, text };
      },
    };
  }
  const handoffOf = async (html: string) => {
    const token = /name="token" value="([^"]+)"/.exec(html)?.[1];
    const action = /action="([^"]+)\/api\/auth\/handoff"/.exec(html)?.[1];
    expect(token).toBeTruthy();
    return { action, claims: verifyToken(token!.replace(/&amp;/g, "&"), { key: publicKeyOf(await keys.publicKey()), typ: "handoff", aud: action!, now: Date.now() }) };
  };

  it("an invite, Continue with Google, and a hand-off signed for that install only", async () => {
    const b = browser();
    const t = invite();
    const page = await b.go(`/i/${t}`);
    const html = await page.text();
    expect(html).toContain("Ada invited you to");
    expect(html).toContain("<h1>Photon</h1>");
    expect(html).toContain("You join as <b>Member</b>");
    // Nothing from Google at page load: only our own files.
    expect(html).not.toMatch(/googleapis|gstatic|accounts\.google/);
    expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
    const done = await b.google("kari@example.com");
    expect(done.text).toContain("Taking you to Photon");
    const { action, claims } = await handoffOf(done.text);
    expect(action).toBe(PHOTON);
    expect(claims).toMatchObject({ aud: PHOTON, iss: app.base, email: "kari@example.com", name: "Kari Nordmann", amr: ["google"], invite: t.length ? expect.any(String) : null });
    expect(claims.exp - claims.iat).toBe(120);
    // The invite is used: opening it again says so.
    expect(await (await browser().go(`/i/${t}`)).text()).toContain("This invite has been used");
    // Coming back: Google again, and straight to the one team, with no invite.
    const again = await browser().google("kari@example.com");
    expect((await handoffOf(again.text)).claims.invite).toBeNull();
  });

  it("expired, forged and someone else's invites; someone not invited", async () => {
    const iat = Math.floor(Date.now() / 1000) - 10 * 86_400;
    expect(await (await browser().go(`/i/${invite({ iat, exp: iat + 86_400 })}`)).text()).toContain("This invite has expired");
    expect(await (await browser().go(`/i/${invite({}, newKeyPair().privatePem)}`)).text()).toContain("This invite link doesn&#39;t work");
    const b = browser();
    await b.go(`/i/${invite({ email: "marte@example.com" })}`);
    expect((await b.google("kari@example.com")).text).toContain("This invite is for someone else");
    const stranger = await browser().google("stranger@example.com");
    expect(stranger.status).toBe(403);
    expect(stranger.text).toContain("You&#39;re not on a team yet");
    expect(stranger.text).toContain("stranger@example.com");
    expect((await db.pool.query("SELECT 1 FROM account WHERE email = 'stranger@example.com'")).rowCount).toBe(0);
  });

  it("an owner's invite asks for a passkey after Google, before any hand-off", async () => {
    const b = browser();
    await b.go(`/i/${invite({ role: "owner" })}`);
    const after = await b.google("ada@example.com", "Ada");
    expect(after.text).toContain("Add a passkey");
    expect(after.text).toContain("Google ✓ ada@example.com");
    expect(after.text).not.toContain('name="token"');
  });

  it("someone on two teams picks one", async () => {
    const b = browser();
    await b.go(`/i/${invite()}`);
    await b.google("kari@example.com");
    const c = browser();
    await c.go(`/i/${invite({ iss: NOVA, team: "Nova", role: "admin" }, nova.privatePem)}`);
    await c.google("kari@example.com");
    const d = browser();
    const pick = await d.google("kari@example.com");
    expect(pick.text).toContain("Pick a team");
    expect(pick.text).toMatch(/Nova[\s\S]*Admin/);
    const ylId = /action="\/go\/([0-9a-f-]{36})"[\s\S]*?Nova/.exec(pick.text)?.[1];
    const ylTeam = (await store.teamByUrl(NOVA))!;
    const go = await d.go(`/go/${ylTeam.id}`, { method: "POST", headers: { origin: app.base, "content-type": "application/x-www-form-urlencoded" }, body: "" });
    expect(go.status).toBe(303);
    expect(await (await d.go("/next")).text()).toContain("Not now");
    await d.go("/auth/passkey/skip", { method: "POST", headers: { origin: app.base, "content-type": "application/x-www-form-urlencoded" }, body: "" });
    const h = await d.go("/next");
    expect((await handoffOf(await h.text())).claims.aud).toBe(NOVA);
    void ylId;
  });

  it("Email me a link: once, 15 minutes, never saying who has an account", async () => {
    const b = browser();
    await b.go(`/i/${invite()}`);
    const sent = await b.go("/auth/email", { method: "POST", headers: { origin: app.base, "content-type": "application/x-www-form-urlencoded" }, body: "email=kari%40example.com" });
    expect(await sent.text()).toContain("Check your email");
    expect(mail.sent).toHaveLength(1);
    const link = /\/auth\/email\/([A-Za-z0-9_-]{43})/.exec(mail.sent[0]!.text)![0];
    const other = browser();
    const r = await other.go(link);
    expect(r.status).toBe(303);
    expect(await (await other.go("/next")).text()).toContain("Not now");
    await other.go("/auth/passkey/skip", { method: "POST", headers: { origin: app.base, "content-type": "application/x-www-form-urlencoded" }, body: "" });
    const page = await other.go("/next");
    expect((await handoffOf(await page.text())).claims).toMatchObject({ amr: ["email"], email: "kari@example.com" });
    expect(await (await browser().go(link)).text()).toContain("This link has expired");
    // An unknown email gets the same answer, and no mail.
    const s = await browser().go("/auth/email", { method: "POST", headers: { origin: app.base, "content-type": "application/x-www-form-urlencoded" }, body: "email=nobody%40example.com" });
    expect(await s.text()).toContain("Check your email");
    expect(mail.sent).toHaveLength(1);
  });

  it("mails an invite to the one email it names, only when it is signed by its team", async () => {
    const t = invite({ email: "jonas@example.com" });
    const r = await fetch(`${app.base}/api/invite-mail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: t }) });
    expect(r.status).toBe(200);
    expect(mail.sent[0]).toMatchObject({ to: "jonas@example.com", subject: "Ada invited you to Photon on Weemuu" });
    expect(mail.sent[0]!.text).toContain(`/i/${t}`);
    expect((await fetch(`${app.base}/api/invite-mail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: invite({ email: "x@example.com" }, newKeyPair().privatePem) }) })).status).toBe(400);
    expect((await fetch(`${app.base}/api/invite-mail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: invite() }) })).status).toBe(400);
  });

  it("refuses a Google answer with the wrong state, a form from another site, and serves its own font", async () => {
    const b = browser();
    await b.go("/");
    expect((await b.go("/auth/google/callback?code=x&state=nope")).status).toBe(400);
    expect((await b.go("/auth/google/start", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" }, body: "" })).status).toBe(403);
    const css = await (await fetch(`${app.base}/assets/app.css`)).text();
    expect(css).toContain("/assets/fonts/roboto-latin-500-normal.woff2");
    expect(css).not.toMatch(/fonts\.googleapis|gstatic/);
    expect((await fetch(`${app.base}/assets/fonts/roboto-latin-500-normal.woff2`)).headers.get("content-type")).toBe("font/woff2");
  });
});
