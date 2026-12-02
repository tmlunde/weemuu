// A stand-in for Google's sign-in, for dev and tests only (part 8b): a local OpenID Connect
// provider with the two endpoints the account app uses. /authorize shows a form to pick any
// email (no password); /token checks the client, the code and the PKCE verifier and returns an
// ID token with the nonce. Never started unless ACCOUNT_FAKE_GOOGLE is set on a localhost address.
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export const FAKE_CLIENT = { id: "dev-client.apps.example", secret: "dev-secret-not-real" };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function startFakeGoogle(port = 0): Promise<{ url: string; server: Server; close: () => Promise<void> }> {
  const codes = new Map<string, { email: string; name: string; nonce: string; challenge: string; redirect: string; verified: boolean }>();
  let issuer = "";
  const server = createServer((req, res) => {
    void (async () => {
      const u = new URL(req.url ?? "/", "http://localhost");
      const body = async () => {
        const chunks: Buffer[] = [];
        for await (const c of req as AsyncIterable<Buffer>) chunks.push(c);
        return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      };
      if (u.pathname === "/authorize" && req.method === "GET") {
        const q = u.searchParams;
        if (q.get("client_id") !== FAKE_CLIENT.id || q.get("code_challenge_method") !== "S256" || q.get("scope") !== "openid email profile") {
          res.writeHead(400, { "content-type": "text/plain" });
          return res.end("bad request");
        }
        const keep = ["redirect_uri", "state", "nonce", "code_challenge"].map((k) => `<input type="hidden" name="${k}" value="${esc(q.get(k) ?? "")}">`).join("");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(
          `<!doctype html><meta charset="utf-8"><title>Fake Google (dev)</title><body style="font-family:sans-serif;max-width:420px;margin:40px auto"><h1>Fake Google (dev only)</h1><form method="post" action="/authorize">${keep}<p><label>Email <input name="email" type="email" value="${esc(q.get("login_hint") ?? "")}" required></label></p><p><label>Name <input name="name" value=""></label></p><p><label><input type="checkbox" name="unverified"> Email not verified</label></p><p><button type="submit">Continue</button></p></form></body>`,
        );
      }
      if (u.pathname === "/authorize" && req.method === "POST") {
        const f = await body();
        const code = randomBytes(16).toString("hex");
        const email = (f.get("email") ?? "").trim().toLowerCase();
        codes.set(code, { email, name: f.get("name")?.trim() || email.split("@")[0]!, nonce: f.get("nonce") ?? "", challenge: f.get("code_challenge") ?? "", redirect: f.get("redirect_uri") ?? "", verified: !f.get("unverified") });
        const to = new URL(f.get("redirect_uri") ?? "");
        to.search = new URLSearchParams({ code, state: f.get("state") ?? "" }).toString();
        res.writeHead(303, { location: to.toString() });
        return res.end();
      }
      if (u.pathname === "/token" && req.method === "POST") {
        const f = await body();
        const c = codes.get(f.get("code") ?? "");
        codes.delete(f.get("code") ?? "");
        const ok =
          c &&
          f.get("client_id") === FAKE_CLIENT.id &&
          f.get("client_secret") === FAKE_CLIENT.secret &&
          f.get("redirect_uri") === c.redirect &&
          createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url") === c.challenge;
        if (!ok || !c) {
          res.writeHead(400, { "content-type": "application/json" });
          return res.end(JSON.stringify({ error: "invalid_grant" }));
        }
        const now = Math.floor(Date.now() / 1000);
        const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
        const claims = { iss: issuer, aud: FAKE_CLIENT.id, sub: `fake-${createHash("sha256").update(c.email).digest("hex").slice(0, 16)}`, email: c.email, email_verified: c.verified, name: c.name, nonce: c.nonce, iat: now, exp: now + 300 };
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ access_token: "fake", token_type: "Bearer", id_token: `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.fake` }));
      }
      res.writeHead(404);
      res.end();
    })();
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;
  issuer = url;
  return {
    url,
    server,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
