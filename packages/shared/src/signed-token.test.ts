import { describe, expect, it } from "vitest";
import { audienceOf, newKeyPair, peekClaims, privateKeyOf, publicKeyOf, signToken, TokenError, verifyToken, type HandoffClaims, type InviteClaims } from "./signed-token.ts";

const T = 1_800_000_000;
const handoff = (o: Partial<HandoffClaims> = {}): HandoffClaims => ({
  v: 1,
  typ: "handoff",
  iss: "https://weemuu.com",
  aud: "https://photon.example.com",
  jti: "abcdefghijklmnop1234",
  iat: T,
  exp: T + 120,
  sub: "acc-1",
  email: "kari@example.com",
  name: "Kari",
  amr: ["google"],
  invite: null,
  ...o,
});

function code(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    return e instanceof TokenError ? e.code : "other";
  }
  return "none";
}

describe("signed tokens", () => {
  const a = newKeyPair();
  const b = newKeyPair();
  const key = publicKeyOf(a.publicKey);
  const sk = privateKeyOf(a.privatePem);
  const at = { key, typ: "handoff" as const, aud: "https://photon.example.com", now: T * 1000 };

  it("a token signed by the key verifies, with its claims", () => {
    const t = signToken(handoff(), sk);
    expect(verifyToken(t, at).sub).toBe("acc-1");
  });

  it("refuses another key, a changed payload, another audience, another kind, an old or a future token", () => {
    const t = signToken(handoff(), sk);
    expect(code(() => verifyToken(t, { ...at, key: publicKeyOf(b.publicKey) }))).toBe("bad_signature");
    const [, sig] = t.split(".");
    const forged = `${Buffer.from(JSON.stringify(handoff({ sub: "acc-2" }))).toString("base64url")}.${sig}`;
    expect(code(() => verifyToken(forged, at))).toBe("bad_signature");
    expect(code(() => verifyToken(t, { ...at, aud: "https://nova.example.com" }))).toBe("wrong_audience");
    expect(code(() => verifyToken(t, { ...at, typ: "invite" }))).toBe("wrong_kind");
    expect(code(() => verifyToken(t, { ...at, now: (T + 120) * 1000 }))).toBe("expired");
    expect(code(() => verifyToken(signToken(handoff({ iat: T + 600, exp: T + 700 }), sk), at))).toBe("not_yet");
  });

  it("refuses junk without throwing anything but TokenError", () => {
    for (const junk of [undefined, 5, "", "a", "a.b.c", "!!.??", "x".repeat(5000)]) expect(code(() => verifyToken(junk, at))).toMatch(/malformed|bad_signature/);
    expect(peekClaims("a.b.c")).toBeNull();
  });

  it("an invite's claims are checked for shape", () => {
    const inv: InviteClaims = { v: 1, typ: "invite", iss: "https://p.example", aud: "https://weemuu.com", jti: "abcdefghijklmnop1234", iat: T, exp: T + 60, role: "member", email: null, team: "Photon", by: "Ada" };
    expect(verifyToken(signToken(inv, sk), { key, typ: "invite", aud: "https://weemuu.com", now: T * 1000 }).role).toBe("member");
    const bad = { ...inv, role: "root" } as unknown as InviteClaims;
    expect(code(() => verifyToken(signToken(bad, sk), { key, typ: "invite", aud: "https://weemuu.com", now: T * 1000 }))).toBe("malformed");
  });

  it("an audience is an origin", () => {
    expect(audienceOf("https://photon.example.com/")).toBe("https://photon.example.com");
    expect(audienceOf("http://localhost:5590/x")).toBe("http://localhost:5590");
  });
});
