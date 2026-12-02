// Signed one-time tokens between weemuu.com (apps/account) and an install (crew-server), part 8b.
// Ed25519 over the JSON payload: `<payload base64url>.<signature base64url>`. Each side keeps its
// own private key and knows only the other's public key, so neither holds a secret of the other.
//   invite   signed by an install, opened by weemuu.com: who may join, as what, until when
//   handoff  signed by weemuu.com, spent by one install (aud): this person signed in, just now
// verify() checks the signature, the kind, the audience and the expiry; single use is the
// spender's (it keeps each jti it spent: crew-server handoff.ts, account's used_invite).
// Node only (node:crypto): never imported by the web app.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify as verifySig, type KeyObject } from "node:crypto";

export type TokenKind = "invite" | "handoff";

export interface TokenBase {
  v: 1;
  typ: TokenKind;
  /** Who signed it: an install's address (invite) or weemuu.com's (handoff). */
  iss: string;
  /** Who may spend it: weemuu.com (invite) or one install's address (handoff). */
  aud: string;
  /** One random id per token; the spender keeps it so the token works once. */
  jti: string;
  iat: number;
  exp: number;
}

export type Role = "owner" | "admin" | "member";
export const ROLES: readonly Role[] = ["owner", "admin", "member"];

export interface InviteClaims extends TokenBase {
  typ: "invite";
  role: Role;
  /** Only this email may use it; null: whoever has the link. */
  email: string | null;
  /** The team's name and who invited, for the invite page. */
  team: string;
  by: string;
}

/** How the person proved who they are in this sign-in (RFC 8176 words, ours). */
export type Method = "google" | "passkey" | "email";
export const METHODS: readonly Method[] = ["google", "passkey", "email"];

export interface HandoffClaims extends TokenBase {
  typ: "handoff";
  /** weemuu.com's account id: the same person at every install. */
  sub: string;
  email: string;
  name: string;
  amr: Method[];
  /** The invite this sign-in accepts (its jti), or null for a returning member. */
  invite: string | null;
}

export type Claims = InviteClaims | HandoffClaims;

export class TokenError extends Error {
  readonly code: "malformed" | "bad_signature" | "wrong_kind" | "wrong_audience" | "expired" | "not_yet";
  constructor(code: TokenError["code"]) {
    super(code);
    this.name = "TokenError";
    this.code = code;
  }
}

/** Longest a token may be, so a stranger's input is never parsed at length. */
export const MAX_TOKEN = 2048;
const SKEW_S = 30;
const B64 = /^[A-Za-z0-9_-]+$/;

export function newKeyPair(): { privatePem: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), publicKey: publicKeyText(publicKey) };
}

/** A public key as one line (base64url of its DER), for .env and the team list. */
export function publicKeyText(key: KeyObject): string {
  return key.export({ type: "spki", format: "der" }).toString("base64url");
}

export function privateKeyOf(pem: string): KeyObject {
  return createPrivateKey(pem);
}

export function publicKeyOf(text: string): KeyObject {
  if (!B64.test(text)) throw new TokenError("malformed");
  const k = createPublicKey({ key: Buffer.from(text, "base64url"), format: "der", type: "spki" });
  if (k.asymmetricKeyType !== "ed25519") throw new TokenError("malformed");
  return k;
}

export function signToken(claims: Claims, privateKey: KeyObject): string {
  const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = sign(null, Buffer.from(body, "ascii"), privateKey).toString("base64url");
  return `${body}.${sig}`;
}

/** Reads a token's claims without checking it: only to find which key checks it. */
export function peekClaims(token: unknown): Partial<Claims> | null {
  if (typeof token !== "string" || token.length > MAX_TOKEN) return null;
  const [body, sig, more] = token.split(".");
  if (!body || !sig || more !== undefined || !B64.test(body) || !B64.test(sig)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as unknown;
    return c && typeof c === "object" && !Array.isArray(c) ? (c as Partial<Claims>) : null;
  } catch {
    return null;
  }
}

/**
 * Checks the signature first, then the kind, the audience and the time. Throws TokenError; the
 * spender then refuses a jti it has seen.
 */
export function verifyToken<K extends TokenKind>(token: unknown, o: { key: KeyObject; typ: K; aud: string; now?: number }): Extract<Claims, { typ: K }> {
  if (typeof token !== "string" || token.length > MAX_TOKEN) throw new TokenError("malformed");
  const parts = token.split(".");
  if (parts.length !== 2 || !B64.test(parts[0]!) || !B64.test(parts[1]!)) throw new TokenError("malformed");
  const ok = (() => {
    try {
      return verifySig(null, Buffer.from(parts[0]!, "ascii"), o.key, Buffer.from(parts[1]!, "base64url"));
    } catch {
      return false;
    }
  })();
  if (!ok) throw new TokenError("bad_signature");
  const c = peekClaims(token);
  if (!c || c.v !== 1 || typeof c.jti !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(c.jti) || typeof c.exp !== "number" || typeof c.iat !== "number" || typeof c.iss !== "string") throw new TokenError("malformed");
  if (c.typ !== o.typ) throw new TokenError("wrong_kind");
  if (c.aud !== o.aud) throw new TokenError("wrong_audience");
  const now = Math.floor((o.now ?? Date.now()) / 1000);
  if (c.iat > now + SKEW_S) throw new TokenError("not_yet");
  if (c.exp <= now) throw new TokenError("expired");
  if (c.typ === "handoff") {
    const h = c as Partial<HandoffClaims>;
    if (typeof h.sub !== "string" || typeof h.email !== "string" || typeof h.name !== "string" || !Array.isArray(h.amr) || !h.amr.every((m) => METHODS.includes(m)) || (h.invite !== null && typeof h.invite !== "string")) throw new TokenError("malformed");
  } else {
    const i = c as Partial<InviteClaims>;
    if (!ROLES.includes(i.role as Role) || (i.email !== null && typeof i.email !== "string") || typeof i.team !== "string" || typeof i.by !== "string") throw new TokenError("malformed");
  }
  return c as Extract<Claims, { typ: K }>;
}

/** An address as an audience: its origin only, so a trailing slash or path never matters. */
export function audienceOf(url: string): string {
  return new URL(url).origin;
}
