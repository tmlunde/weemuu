// Members and invites (part 8b) over the real tables: invites signed and kept as a hash, single
// use and expiring; weemuu.com's hand-off checked for signature, audience, expiry and replay; the
// owner stays; a removed member's sessions end.
import { createHash, type KeyObject } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newKeyPair, privateKeyOf, publicKeyOf, signToken, verifyToken, type HandoffClaims } from "@workforce/shared/signed-token";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { createHandoff } from "../handoff.ts";
import { leanSchema } from "../runs/schema.ts";
import { createDbSessionStore } from "../sessions.ts";
import { createMembers, MemberError, type Members } from "./members.ts";

const ACCOUNT = "https://weemuu.com";
const HERE = "https://photon.example.com";
const T0 = 1_800_000_000_000;

describe.skipIf(!testDatabaseUrl)("members and invites", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let schema: string;
  let members: Members;
  let clock = T0;
  const account = newKeyPair();
  const install = newKeyPair();
  const accountKey: KeyObject = privateKeyOf(account.privatePem);
  let n = 0;
  const handoff = (o: Partial<HandoffClaims> = {}): string => {
    const iat = Math.floor(clock / 1000);
    return signToken({ v: 1, typ: "handoff", iss: ACCOUNT, aud: HERE, jti: `jti-${String(++n).padStart(16, "0")}`, iat, exp: iat + 60, sub: "acc-kari", email: "kari@example.com", name: "Kari Nordmann", amr: ["google"], invite: null, ...o }, accountKey);
  };
  const code = async (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof MemberError ? e.code : String(e)));

  beforeEach(async () => {
    db = await freshSchema();
    schema = await leanSchema(db.pool);
    clock = T0;
    await db.pool.query(`INSERT INTO ${schema}.owner (id, name, team_name) VALUES (true, 'Ada', 'Photon')`);
    const sessions = createDbSessionStore(db.pool, { now: () => clock });
    members = createMembers({
      pool: db.pool,
      schema,
      origins: [HERE, "http://127.0.0.1:5590"],
      account: { url: ACCOUNT, key: publicKeyOf(account.publicKey) },
      signingKey: async () => privateKeyOf(install.privatePem),
      spendJti: (jti, exp) => createHandoff({ pool: db.pool, now: () => clock }).spendJti(jti, exp),
      endSessions: (id) => sessions.endFor(id),
      now: () => clock,
    });
  });
  afterEach(() => db.drop());

  const owner = async () => (await members.who(null))!;

  it("the owner is a member, made from lean.owner, and stays", async () => {
    const o = await owner();
    expect(o).toMatchObject({ role: "owner", name: "Ada" });
    expect((await members.list(o)).members).toEqual([expect.objectContaining({ role: "owner", you: true, linked: false })]);
    expect(await code(members.remove(o, o.memberId!))).toBe("owner_stays");
    expect(await code(members.setRole(o, o.memberId!, { role: "member" }))).toBe("owner_stays");
  });

  it("an invite is signed for weemuu.com, kept only as a hash, and Copy link gives the same link", async () => {
    const o = await owner();
    const { invite, link } = await members.createInvite(o, { role: "member", days: 7 });
    const token = link.slice(`${ACCOUNT}/i/`.length);
    const claims = verifyToken(token, { key: publicKeyOf(install.publicKey), typ: "invite", aud: ACCOUNT, now: clock });
    expect(claims).toMatchObject({ role: "member", email: null, team: "Photon", by: "Ada", iss: HERE });
    expect(claims.exp - claims.iat).toBe(7 * 86_400);
    const row = (await db.pool.query(`SELECT * FROM ${schema}.invite`)).rows[0];
    expect(row.token_hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(row)).not.toContain(token);
    expect((await members.link(o, invite.id)).link).toBe(link);
    expect((await members.list(o)).invites).toEqual([expect.objectContaining({ id: invite.id, role: "member", by: "Ada" })]);
  });

  it("refuses a bad role, days or email; a member can't invite; an admin can't make the owner's invite", async () => {
    const o = await owner();
    expect(await code(members.createInvite(o, { role: "root", days: 7 }))).toBe("bad_input");
    expect(await code(members.createInvite(o, { role: "member", days: 3 }))).toBe("bad_input");
    expect(await code(members.createInvite(o, { role: "member", days: 7, email: "not an email" }))).toBe("bad_input");
    expect(await code(members.createInvite({ role: "member", memberId: "x" }, { role: "member", days: 7 }))).toBe("forbidden");
    expect(await code(members.createInvite({ role: "admin", memberId: o.memberId }, { role: "owner", days: 1 }))).toBe("forbidden");
  });

  it("a hand-off with an invite makes the member once; the same token again is refused (replay)", async () => {
    const o = await owner();
    const { invite } = await members.createInvite(o, { role: "member", days: 7 });
    const t = handoff({ invite: invite.id });
    const got = await members.handoff(t);
    expect(got.joined).toBe(true);
    expect(await members.who(got.memberId)).toMatchObject({ role: "member", name: "Kari Nordmann" });
    expect(await code(members.handoff(t))).toBe("replayed");
    // The invite is used: another hand-off with it (a new token) is refused too.
    expect(await code(members.handoff(handoff({ invite: invite.id, sub: "acc-other", email: "o@example.com" })))).toBe("invite_used");
    // A returning sign-in needs no invite.
    expect((await members.handoff(handoff())).memberId).toBe(got.memberId);
    const kari = (await members.list(o)).members.find((m) => m.role === "member")!;
    expect(kari).toMatchObject({ email: "kari@example.com", methods: ["google"], linked: true });
    expect(kari.lastSeenAt).not.toBeNull();
  });

  it("refuses another install's token, another signer, an old token, a cancelled or expired invite, the wrong email, and someone not invited", async () => {
    const o = await owner();
    expect(await code(members.handoff(handoff({ aud: "https://nova.example.com" })))).toBe("token_invalid");
    const stranger = newKeyPair();
    expect(await code(members.handoff(signToken(verifyToken(handoff(), { key: publicKeyOf(account.publicKey), typ: "handoff", aud: HERE, now: clock }), privateKeyOf(stranger.privatePem))))).toBe("token_invalid");
    const old = handoff();
    clock += 61_000;
    expect(await code(members.handoff(old))).toBe("token_invalid");
    expect(await code(members.handoff(handoff()))).toBe("not_invited");
    const c = await members.createInvite(o, { role: "member", days: 1 });
    await members.cancelInvite(o, c.invite.id);
    expect(await code(members.handoff(handoff({ invite: c.invite.id })))).toBe("invite_cancelled");
    const e = await members.createInvite(o, { role: "member", days: 1 });
    clock += 86_400_000;
    expect(await code(members.handoff(handoff({ invite: e.invite.id })))).toBe("invite_expired");
    const w = await members.createInvite(o, { role: "admin", days: 7, email: "Marte@Example.com" });
    expect(await code(members.handoff(handoff({ invite: w.invite.id })))).toBe("wrong_email");
    expect((await members.handoff(handoff({ invite: w.invite.id, email: "marte@example.com", sub: "acc-marte" }))).joined).toBe(true);
    // The audience may be any of this install's own addresses.
    expect(await code(members.handoff(handoff({ aud: "http://127.0.0.1:5590", sub: "acc-marte", email: "marte@example.com" })))).toBe("ok");
  });

  it("the owner links weemuu.com with a passkey, and comes back only with one", async () => {
    const o = await owner();
    const { invite } = await members.createInvite(o, { role: "owner", days: 1 });
    expect(await code(members.handoff(handoff({ invite: invite.id, sub: "acc-ada", email: "ada@example.com" })))).toBe("passkey_needed");
    const got = await members.handoff(handoff({ invite: invite.id, sub: "acc-ada", email: "ada@example.com", amr: ["google", "passkey"] }));
    expect(got).toEqual({ memberId: o.memberId, joined: false });
    expect(await code(members.handoff(handoff({ sub: "acc-ada", email: "ada@example.com" })))).toBe("passkey_needed");
    expect(await code(members.handoff(handoff({ sub: "acc-ada", email: "ada@example.com", amr: ["google", "passkey"] })))).toBe("ok");
    expect(await code(members.createInvite(o, { role: "owner", days: 1 }))).toBe("already_member");
  });

  it("admins manage members but not the owner; removing someone ends their sessions and keeps them out", async () => {
    const o = await owner();
    const sessions = createDbSessionStore(db.pool, { now: () => clock });
    const a = await members.createInvite(o, { role: "admin", days: 7 });
    const marte = await members.handoff(handoff({ invite: a.invite.id, sub: "acc-marte", email: "marte@example.com", name: "Marte" }));
    const admin = (await members.who(marte.memberId))!;
    const m = await members.createInvite(admin, { role: "member", days: 7 });
    const kari = await members.handoff(handoff({ invite: m.invite.id }));
    expect(await code(members.remove(admin, o.memberId!))).toBe("owner_stays");
    expect(await code(members.setRole(admin, o.memberId!, { role: "admin" }))).toBe("owner_stays");
    expect(await code(members.setRole(admin, kari.memberId, { role: "owner" }))).toBe("bad_input");
    expect((await members.setRole(admin, kari.memberId, { role: "admin" })).role).toBe("admin");
    const { token } = await sessions.create(kari.memberId);
    expect(await members.remove(admin, kari.memberId)).toEqual({ sessionsEnded: 1 });
    expect(await sessions.get(token)).toBeNull();
    expect(await members.who(kari.memberId)).toBeNull();
    expect(await code(members.handoff(handoff()))).toBe("removed");
    expect(await code(members.remove({ role: "member", memberId: kari.memberId }, marte.memberId))).toBe("forbidden");
  });
});
