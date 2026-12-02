// Continue with Google (part 8b): the OAuth 2.0 code flow with PKCE (S256), a state and a nonce.
// Scopes are only openid, email and profile. The ID token comes straight from Google's token
// endpoint over TLS with our client secret, so (OpenID Connect Core 3.1.3.7) its issuer is
// Google's by that channel; we still check iss, aud (our client id), exp, the nonce we sent and
// email_verified. Nothing from Google is loaded in the page: the button is ours, the font is ours.
import { createHash, randomBytes } from "node:crypto";

export const SCOPES = "openid email profile";

export class GoogleError extends Error {
  readonly code: "state" | "exchange" | "token" | "unverified";
  constructor(code: GoogleError["code"]) {
    super(code);
    this.name = "GoogleError";
    this.code = code;
  }
}

export interface GoogleDeps {
  endpoints: { authorize: string; token: string; issuers: string[] };
  redirectUri: string;
  /** The client id and secret, from the vault at each use. */
  client: () => Promise<{ id: string; secret: string } | null>;
  fetch?: typeof fetch;
  now?: () => number;
}

export interface GoogleFlow {
  state: string;
  nonce: string;
  verifier: string;
}

const b64 = (n: number) => randomBytes(n).toString("base64url");

export function createGoogle(d: GoogleDeps) {
  const now = d.now ?? Date.now;
  const f = d.fetch ?? fetch;
  return {
    /** Where to send the browser, and what to keep in its session until it comes back. */
    async start(hint?: string | null): Promise<{ url: string; flow: GoogleFlow } | null> {
      const client = await d.client();
      if (!client) return null;
      const flow = { state: b64(24), nonce: b64(24), verifier: b64(48) };
      const u = new URL(d.endpoints.authorize);
      u.search = new URLSearchParams({
        response_type: "code",
        client_id: client.id,
        redirect_uri: d.redirectUri,
        scope: SCOPES,
        state: flow.state,
        nonce: flow.nonce,
        code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
        code_challenge_method: "S256",
        prompt: "select_account",
        ...(hint ? { login_hint: hint } : {}),
      }).toString();
      return { url: u.toString(), flow };
    },

    /** Google's answer: the code for the person's verified email, name and Google subject. */
    async finish(query: URLSearchParams, flow: GoogleFlow | undefined): Promise<{ sub: string; email: string; name: string }> {
      const state = query.get("state");
      const code = query.get("code");
      if (!flow || !state || state !== flow.state || !code || code.length > 2000) throw new GoogleError("state");
      const client = await d.client();
      if (!client) throw new GoogleError("exchange");
      const r = await f(d.endpoints.token, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: d.redirectUri, client_id: client.id, client_secret: client.secret, code_verifier: flow.verifier }).toString(),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (!r || !r.ok) throw new GoogleError("exchange");
      const body = (await r.json().catch(() => null)) as { id_token?: unknown } | null;
      const claims = readIdToken(body?.id_token);
      if (!claims) throw new GoogleError("token");
      const t = Math.floor(now() / 1000);
      const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!d.endpoints.issuers.includes(String(claims.iss)) || !aud.includes(client.id) || typeof claims.exp !== "number" || claims.exp <= t - 30 || claims.nonce !== flow.nonce || typeof claims.sub !== "string" || typeof claims.email !== "string") throw new GoogleError("token");
      if (claims.email_verified !== true && claims.email_verified !== "true") throw new GoogleError("unverified");
      const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim().slice(0, 200) : claims.email.split("@")[0]!;
      return { sub: claims.sub, email: claims.email.toLowerCase(), name };
    },
  };
}

/** The ID token's claims (the JWT's middle part); null for anything that isn't one. */
export function readIdToken(t: unknown): Record<string, unknown> & { aud?: unknown; iss?: unknown; exp?: unknown; nonce?: unknown; sub?: unknown; email?: unknown; email_verified?: unknown; name?: unknown } | null {
  if (typeof t !== "string" || t.length > 8000) return null;
  const parts = t.split(".");
  if (parts.length !== 3) return null;
  try {
    const c = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as unknown;
    return c && typeof c === "object" && !Array.isArray(c) ? (c as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export type Google = ReturnType<typeof createGoogle>;
