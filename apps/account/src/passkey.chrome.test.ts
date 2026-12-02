// Passkeys in a real browser (part 8b): Chromium with a virtual authenticator (CDP WebAuthn), the
// stand-in for Google, and the account app over a fresh schema. The owner's invite: Google, then
// Add a passkey, then the hand-off. Coming back: Use a passkey first, then Google (the owner needs
// both). A member who added a passkey signs in with it alone. Skipped without Playwright's Chromium
// or the test database.
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createVault } from "@workforce/crew-server/src/connections/vault.ts";
import { listen, type Running } from "@workforce/crew-server/src/test-helpers.ts";
import { newKeyPair, privateKeyOf, publicKeyOf, signToken, verifyToken, type Role } from "@workforce/shared/signed-token";
import { createAccountApp } from "./app.ts";
import { buildAssets } from "./assets.ts";
import { freshAccountSchema, testDatabaseUrl } from "./db.testkit.ts";
import { FAKE_CLIENT, startFakeGoogle } from "./fake-google.ts";
import { createGoogle } from "./google.ts";
import { createKeys } from "./keys.ts";
import { memorySender } from "./mail.ts";
import { createPasskeys } from "./passkeys.ts";
import { createStore } from "./store.ts";

const CHROMIUM = (() => {
  try {
    const p = chromium.executablePath();
    return existsSync(p) ? p : null;
  } catch {
    return null;
  }
})();
const TEAM = "https://photon.example.com";

describe.skipIf(!CHROMIUM || !testDatabaseUrl)("passkeys with a virtual authenticator", () => {
  let db: Awaited<ReturnType<typeof freshAccountSchema>>;
  let app: Running;
  let google: Awaited<ReturnType<typeof startFakeGoogle>>;
  let browser: Browser;
  let keys: ReturnType<typeof createKeys>;
  const team = newKeyPair();
  let real: ReturnType<typeof createAccountApp> | null = null;

  beforeAll(async () => {
    db = await freshAccountSchema();
    google = await startFakeGoogle();
    const store = createStore(db.pool);
    keys = createKeys(db.pool, createVault(randomBytes(32)));
    await store.addTeam(TEAM, "Photon", team.publicKey);
    app = await listen((req, res) => real!(req, res));
    // WebAuthn needs a secure context: localhost is one, 127.0.0.1 too, but the RP id must match the host.
    const base = app.base.replace("127.0.0.1", "localhost");
    real = createAccountApp({
      publicUrl: base,
      cookieSecure: false,
      store,
      keys,
      google: createGoogle({ endpoints: { authorize: `${google.url}/authorize`, token: `${google.url}/token`, issuers: [google.url] }, redirectUri: `${base}/auth/google/callback`, client: async () => FAKE_CLIENT }),
      googleOrigin: google.url,
      passkeys: createPasskeys({ rpId: "localhost", rpName: "Weemuu", origin: base }),
      mail: memorySender(),
      assets: buildAssets(),
    });
    browser = await chromium.launch({ executablePath: CHROMIUM! });
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    await app?.close();
    await google?.close();
    await db?.drop();
  });

  const base = () => app.base.replace("127.0.0.1", "localhost");
  const invite = (role: Role) => {
    const iat = Math.floor(Date.now() / 1000);
    return signToken({ v: 1, typ: "invite", iss: TEAM, aud: base(), jti: randomBytes(12).toString("base64url"), iat, exp: iat + 3600, role, email: null, team: "Photon", by: "Ada" }, privateKeyOf(team.privatePem));
  };
  /** A page with a virtual platform authenticator (fingerprint that always says yes); hand-offs to the install are caught. */
  async function withAuthenticator(): Promise<{ page: Page; handoffs: string[] }> {
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const handoffs: string[] = [];
    await page.route(`${TEAM}/**`, async (route) => {
      handoffs.push(new URLSearchParams(route.request().postData() ?? "").get("token") ?? "");
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>Photon</title><p>Signed in at Photon</p>" });
    });
    return { page, handoffs };
  }
  async function viaGoogle(page: Page, email: string) {
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByRole("button", { name: "Continue" }).click();
  }
  const claims = async (t: string) => verifyToken(t, { key: publicKeyOf(await keys.publicKey()), typ: "handoff", aud: TEAM });

  it("the owner: Google, Add a passkey, hand-off; back again with the passkey and Google", async () => {
    const { page, handoffs } = await withAuthenticator();
    await page.goto(`${base()}/i/${invite("owner")}`);
    await viaGoogle(page, "ada@example.com");
    await expect.poll(() => page.locator("h1").textContent()).toBe("Add a passkey");
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await expect.poll(() => handoffs.length, { timeout: 10_000 }).toBe(1);
    await page.waitForURL(`${TEAM}/**`);
    expect((await claims(handoffs[0]!)).amr).toEqual(["google", "passkey"]);

    // Coming back in the same browser, signed out: the passkey first, then Google.
    await page.goto(`${base()}/`);
    await page.context().clearCookies();
    await page.goto(`${base()}/`);
    await page.getByRole("button", { name: "Use a passkey" }).click();
    await expect.poll(() => page.locator("h1").textContent()).toBe("One more step");
    await viaGoogle(page, "ada@example.com");
    await expect.poll(() => handoffs.length, { timeout: 10_000 }).toBe(2);
    const c = await claims(handoffs[1]!);
    expect(c.amr.sort()).toEqual(["google", "passkey"]);
    expect(c.invite).toBeNull();
  }, 60_000);

  it("a member adds a passkey the first time, and comes back with the passkey alone", async () => {
    const { page, handoffs } = await withAuthenticator();
    await page.goto(`${base()}/i/${invite("member")}`);
    await viaGoogle(page, "kari@example.com");
    await expect.poll(() => page.locator("h1").textContent()).toBe("Add a passkey");
    await page.getByRole("button", { name: "Add a passkey" }).click();
    await expect.poll(() => handoffs.length, { timeout: 10_000 }).toBe(1);
    await page.waitForURL(`${TEAM}/**`);
    await page.context().clearCookies();
    await page.goto(`${base()}/`);
    await page.getByRole("button", { name: "Use a passkey" }).click();
    await expect.poll(() => handoffs.length, { timeout: 10_000 }).toBe(2);
    expect((await claims(handoffs[1]!))).toMatchObject({ amr: ["passkey"], email: "kari@example.com", invite: null });
  }, 60_000);
});
