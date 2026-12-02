// Members' routes and weemuu.com's hand-off through createApp (part 8b): the owner invites, the
// person arrives with a signed hand-off and gets a member's session, a member can't manage
// members, and removing them ends their session at once.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newKeyPair, privateKeyOf, publicKeyOf, signToken } from "@workforce/shared/signed-token";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { createHandoff } from "../handoff.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createDbSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { memberRoutes } from "./member-routes.ts";
import { createMembers } from "./members.ts";

const ACCOUNT = "http://localhost:4400";
const PASSWORD = "the owner's long password";
const HASH = await hashPassword(PASSWORD, { cost: 1024 });

describe.skipIf(!testDatabaseUrl)("members' routes and the hand-off", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let app: Running;
  let origin: string;
  const account = newKeyPair();
  const install = newKeyPair();
  const mailed: string[] = [];

  beforeEach(async () => {
    db = await freshSchema();
    const schema = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${schema}.owner (id, name, team_name) VALUES (true, 'Ada', 'Photon')`);
    const sessions = createDbSessionStore(db.pool);
    // The app's own address is only known once it listens: the members service reads it late.
    const origins: string[] = [];
    const members = createMembers({
      pool: db.pool,
      schema,
      origins,
      account: { url: ACCOUNT, key: publicKeyOf(account.publicKey) },
      signingKey: async () => privateKeyOf(install.privatePem),
      spendJti: (j, e) => createHandoff({ pool: db.pool }).spendJti(j, e),
      endSessions: (id) => sessions.endFor(id),
    });
    const routes = memberRoutes({ members, mailInvite: async (l) => (mailed.push(l), true), allowedOrigins: origins });
    app = await listen(
      createApp({ ownerPasswordHash: HASH, sessions, cookieSecure: false, allowedOrigins: origins, lean: { routes, members, accountUrl: ACCOUNT } }),
    );
    origin = app.base;
    origins.push(origin);
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });

  const json = (cookie: string, method = "GET", body?: unknown) => ({ method, headers: { cookie, origin, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const handoffToken = (invite: string | null, jti: string) => {
    const iat = Math.floor(Date.now() / 1000);
    return signToken({ v: 1, typ: "handoff", iss: ACCOUNT, aud: origin, jti, iat, exp: iat + 60, sub: "acc-kari", email: "kari@example.com", name: "Kari", amr: ["google"], invite }, privateKeyOf(account.privatePem));
  };
  const post = (token: string) => fetch(`${app.base}/api/auth/handoff`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: ACCOUNT }, body: new URLSearchParams({ token }).toString() });

  it("invite, hand-off, a member's session; replay refused; removed means signed out", async () => {
    const ownerCookie = sessionCookie(await fetch(`${app.base}/api/session`, json("", "POST", { password: PASSWORD })));
    const made = await fetch(`${app.base}/api/members/invites`, json(ownerCookie, "POST", { role: "member", days: 7, email: "kari@example.com" }));
    expect(made.status).toBe(201);
    const { invite, link, mailed: wasMailed } = (await made.json()) as { invite: { id: string }; link: string; mailed: boolean };
    expect(link.startsWith(`${ACCOUNT}/i/`)).toBe(true);
    expect(wasMailed).toBe(true);
    expect(mailed).toEqual([link]);

    const token = handoffToken(invite.id, "jti-aaaaaaaaaaaaaaaa1");
    const arrived = await post(token);
    expect(arrived.status).toBe(200);
    expect(await arrived.text()).toContain('url=/?welcome=1"');
    const kari = sessionCookie(arrived);
    expect(await (await fetch(`${app.base}/api/session`, { headers: { cookie: kari } })).json()).toMatchObject({ role: "member", name: "Kari" });
    // A member doesn't manage members.
    expect((await fetch(`${app.base}/api/members`, { headers: { cookie: kari } })).status).toBe(403);
    expect((await fetch(`${app.base}/api/members/invites`, json(kari, "POST", { role: "admin", days: 7 }))).status).toBe(403);

    // The same token again goes back to weemuu.com's page.
    const again = await post(token);
    expect(again.status).toBe(303);
    expect(again.headers.get("location")).toBe(`${ACCOUNT}/oops/link_invalid`);
    // A junk token too, and an invite used once is used.
    expect((await post("junk")).headers.get("location")).toBe(`${ACCOUNT}/oops/link_invalid`);

    const list = (await (await fetch(`${app.base}/api/members`, { headers: { cookie: ownerCookie } })).json()) as { members: { id: string; role: string }[] };
    const id = list.members.find((m) => m.role === "member")!.id;
    expect((await fetch(`${app.base}/api/members/${id}`, json(ownerCookie, "DELETE"))).status).toBe(200);
    expect((await fetch(`${app.base}/api/session`, { headers: { cookie: kari } })).status).toBe(401);
    expect((await post(handoffToken(null, "jti-aaaaaaaaaaaaaaaa2"))).headers.get("location")).toBe(`${ACCOUNT}/oops/removed`);
  });

  it("Copy link and Cancel; a cancelled invite sends the person to its page", async () => {
    const ownerCookie = sessionCookie(await fetch(`${app.base}/api/session`, json("", "POST", { password: PASSWORD })));
    const { invite, link } = (await (await fetch(`${app.base}/api/members/invites`, json(ownerCookie, "POST", { role: "admin", days: 1 }))).json()) as { invite: { id: string }; link: string };
    expect(await (await fetch(`${app.base}/api/members/invites/${invite.id}/link`, { headers: { cookie: ownerCookie } })).json()).toEqual({ link });
    expect((await fetch(`${app.base}/api/members/invites/${invite.id}`, json(ownerCookie, "DELETE"))).status).toBe(200);
    expect((await fetch(`${app.base}/api/members/invites/${invite.id}/link`, { headers: { cookie: ownerCookie } })).status).toBe(404);
    expect((await post(handoffToken(invite.id, "jti-aaaaaaaaaaaaaaaa3"))).headers.get("location")).toBe(`${ACCOUNT}/oops/invite_cancelled`);
  });

  it("the install's invite key is public", async () => {
    expect(await (await fetch(`${app.base}/api/auth/invite-key`)).json()).toMatchObject({ iss: origin });
  });
});
