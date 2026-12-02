// weemuu.com (apps/account, part 8b): one central sign-in for every team. People open an invite,
// sign in with Google, a passkey or an email link, and are handed to their team's install with a
// signed one-time token. Only invited people get in: an account is made only while opening a valid
// invite. A team's owner confirms with a passkey after Google (or an email link).
// Routes (pages are server-made, pages.ts):
//   GET  /                         Welcome back, or straight on when signed in
//   GET  /i/:invite                an invite (checked with its team's key); /i: the one in progress
//   POST /auth/google/start        → Google (PKCE, state, nonce); GET /auth/google/callback
//   POST /auth/passkey/options|verify, /auth/passkey/add/options|add   (JSON, the page's script)
//   GET|POST /auth/email, GET /auth/email/:token                       (a link, 15 minutes, once)
//   GET  /next                     the next step: the owner's passkey, the picker, or the hand-off
//   POST /go/:team                 picked a team; POST /auth/sign-out
//   GET  /oops/:code               what went wrong (an install sends people here too)
//   POST /api/invite-mail {token}  an install asks us to mail an invite to its one email
//   GET  /.well-known/weemuu-handoff-key   the public key installs check hand-offs with
import { randomBytes } from "node:crypto";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { HttpError, readBytes, readCookie, readJson, sendJson } from "@workforce/crew-server/src/http-core.ts";
import { peekClaims, publicKeyOf, signToken, TokenError, verifyToken, type InviteClaims, type Method } from "@workforce/shared/signed-token";
import type { Asset } from "./assets.ts";
import type { Google } from "./google.ts";
import { GoogleError } from "./google.ts";
import type { Keys } from "./keys.ts";
import type { Sender } from "./mail.ts";
import { emailPage, handoffPage, oopsPage, passkeyPage, secondStepPage, signInPage, teamsPage, type InviteView, type Oops } from "./pages.ts";
import type { Passkeys } from "./passkeys.ts";
import { PasskeyError } from "./passkeys.ts";
import { SESSION_TTL_MS, type Account, type SessionRow, type Store, type Team } from "./store.ts";

export const COOKIE = "wm_session";
const HANDOFF_TTL_S = 120;
const WINDOW_MS = 15 * 60 * 1000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,63}$/;

export interface AccountDeps {
  publicUrl: string;
  cookieSecure: boolean;
  store: Store;
  keys: Pick<Keys, "signingKey" | "publicKey">;
  google: Google;
  /** Google's authorize origin: the sign-in forms may lead there (CSP form-action). */
  googleOrigin: string;
  passkeys: Passkeys;
  mail: Sender;
  assets: Map<string, Asset>;
  now?: () => number;
}

const ROLE = (r: unknown): InviteView["role"] => (r === "owner" || r === "admin" ? r : "member");

export function createAccountApp(d: AccountDeps): RequestListener {
  const now = d.now ?? Date.now;
  const store = d.store;
  const tries = new Map<string, number[]>();
  /** Counts a try from one address (or for one key); false when there were too many in 15 minutes. */
  const allow = (key: string, max: number) => {
    const since = now() - WINDOW_MS;
    const list = (tries.get(key) ?? []).filter((t) => t > since);
    if (list.length >= max) return false;
    list.push(now());
    tries.set(key, list);
    return true;
  };

  const csp = (formTo: string[] = []) =>
    `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' ${[d.googleOrigin, ...formTo].join(" ")}`;
  const html = (res: ServerResponse, body: string, status = 200, formTo: string[] = []) => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": csp(formTo) });
    res.end(body);
  };
  const redirect = (res: ServerResponse, to: string, cookie?: string) => {
    res.writeHead(303, { location: to, "cache-control": "no-store", ...(cookie ? { "set-cookie": cookie } : {}) });
    res.end();
  };
  const cookieOf = (token: string) => [`${COOKIE}=${token}`, "HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${SESSION_TTL_MS / 1000}`].concat(d.cookieSecure ? ["Secure"] : []).join("; ");

  /** The browser's session here, made when it has none. */
  async function session(req: IncomingMessage): Promise<{ token: string; s: SessionRow; set?: string }> {
    const have = readCookie(req, COOKIE);
    const s = await store.session(have);
    if (have && s) return { token: have, s };
    const token = await store.newSession();
    return { token, s: (await store.session(token))!, set: cookieOf(token) };
  }

  function checkOrigin(req: IncomingMessage) {
    if (req.headers.origin !== d.publicUrl) throw new HttpError(403, "origin_not_allowed");
  }
  async function form(req: IncomingMessage): Promise<URLSearchParams> {
    const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "application/x-www-form-urlencoded") throw new HttpError(415, "form_required");
    return new URLSearchParams((await readBytes(req, 4096)).toString("utf8"));
  }

  /** An invite, checked with its team's key: the team and claims, or why not. */
  async function openInvite(token: string): Promise<{ team: Team; claims: InviteClaims } | { oops: Oops; by?: string; team?: string }> {
    const peek = peekClaims(token);
    const team = typeof peek?.iss === "string" ? await store.teamByUrl(peek.iss) : null;
    if (!team) return { oops: "invite_invalid" };
    let claims: InviteClaims;
    try {
      claims = verifyToken(token, { key: publicKeyOf(team.inviteKey), typ: "invite", aud: d.publicUrl, now: now() });
    } catch (e) {
      if (e instanceof TokenError && e.code === "expired") {
        const p = peek as Partial<InviteClaims>;
        return { oops: "invite_expired", by: String(p.by ?? ""), team: team.name };
      }
      return { oops: "invite_invalid" };
    }
    if (await store.inviteUsed(claims.jti)) return { oops: "invite_used", team: team.name };
    return { team, claims };
  }
  const inviteView = (c: InviteClaims, team: Team): InviteView => ({
    team: c.team || team.name,
    by: c.by,
    role: ROLE(c.role),
    until: new Date(c.exp * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
  });

  /** The owner's steps before the hand-off: a passkey (added the first time), and Google or an email link. */
  async function ownerStep(a: Account, s: SessionRow, via: string): Promise<string | null> {
    if (!(await store.passkeys(a.id)).length) return passkeyPage("add", a.email, via);
    if (!s.amr.includes("passkey")) return passkeyPage("confirm", a.email, via);
    if (!s.amr.includes("google") && !s.amr.includes("email")) return secondStepPage(a.email);
    return null;
  }

  /** Anyone else is offered a passkey once, the first time, until they add one or say Not now. */
  async function offerPasskey(a: Account, s: SessionRow): Promise<boolean> {
    return !s.flow.noPasskey && !s.amr.includes("passkey") && !(await store.passkeys(a.id)).length;
  }

  async function handoff(res: ServerResponse, a: Account, s: SessionRow, team: { id: string; url: string; name: string }, invite: string | null) {
    const iat = Math.floor(now() / 1000);
    const token = signToken(
      { v: 1, typ: "handoff", iss: d.publicUrl, aud: team.url, jti: randomBytes(18).toString("base64url"), iat, exp: iat + HANDOFF_TTL_S, sub: a.id, email: a.email, name: a.name, amr: s.amr as Method[], invite },
      await d.keys.signingKey(),
    );
    return html(res, handoffPage(team, token, a.email), 200, [team.url]);
  }

  /** Where a signed-in browser goes next. */
  async function next(res: ServerResponse, token: string, s: SessionRow): Promise<void> {
    const a = s.accountId ? await store.account(s.accountId) : null;
    const via = s.amr.includes("google") ? "Google" : s.amr.includes("email") ? "Email" : "Passkey";
    if (s.flow.invite) {
      const inv = await openInvite(s.flow.invite);
      if ("oops" in inv) {
        await store.setFlow(token, { ...s.flow, invite: undefined });
        return html(res, oopsPage(inv.oops, { ...(inv.by ? { by: inv.by } : {}), ...(inv.team ? { team: inv.team } : {}) }), 410);
      }
      if (!a) return html(res, signInPage(inviteView(inv.claims, inv.team)));
      if (inv.claims.email && inv.claims.email !== a.email.toLowerCase()) return html(res, oopsPage("wrong_email", { email: a.email }), 403);
      if (inv.claims.role === "owner") {
        const step = await ownerStep(a, s, via);
        if (step) return html(res, step);
      } else if (await offerPasskey(a, s)) return html(res, passkeyPage("offer", a.email, via));
      if (!(await store.useInvite(inv.claims.jti, inv.team.id, a.id, new Date(inv.claims.exp * 1000)))) return html(res, oopsPage("invite_used", { team: inv.team.name }), 410);
      await store.link(a.id, inv.team.id, inv.claims.role);
      await store.setFlow(token, {});
      return handoff(res, a, s, inv.team, inv.claims.jti);
    }
    if (!a) return html(res, signInPage(null));
    const teams = await store.teamsOf(a.id);
    if (!teams.length) return html(res, oopsPage("not_invited", { email: a.email }), 403);
    const chosen = s.flow.team ? teams.find((t) => t.id === s.flow.team) : teams.length === 1 ? teams[0] : undefined;
    if (!chosen) return html(res, teamsPage(a.email, teams.map((t) => ({ id: t.id, name: t.name, url: t.url, role: t.role }))));
    if (chosen.role === "owner") {
      const step = await ownerStep(a, s, via);
      if (step) return html(res, step);
    } else if (await offerPasskey(a, s)) return html(res, passkeyPage("offer", a.email, via));
    await store.setFlow(token, {});
    return handoff(res, a, s, chosen, null);
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = req.method ?? "GET";

    if (path.startsWith("/assets/")) {
      const a = d.assets.get(path.slice("/assets/".length));
      if (!a || (method !== "GET" && method !== "HEAD")) throw new HttpError(404, "not_found");
      res.writeHead(200, { "content-type": a.type, "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" });
      res.end(method === "HEAD" ? undefined : a.body);
      return;
    }
    if (path === "/.well-known/weemuu-handoff-key") return sendJson(res, 200, { iss: d.publicUrl, key: await d.keys.publicKey() });
    if (path === "/healthz") return sendJson(res, 200, { status: "ok", service: "account" });

    if (path === "/api/invite-mail") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      const body = (await readJson(req, 4096)) as { token?: unknown } | null;
      const token = typeof body?.token === "string" ? body.token : "";
      const inv = await openInvite(token);
      if ("oops" in inv || !inv.claims.email) throw new HttpError(400, "invite_invalid");
      if (!allow(`mail:${inv.team.id}`, 30)) throw new HttpError(429, "too_many_attempts");
      await d.mail.send({
        to: inv.claims.email,
        subject: `${inv.claims.by} invited you to ${inv.claims.team} on Weemuu`,
        text: `${inv.claims.by} invited you to join ${inv.claims.team} as ${ROLE(inv.claims.role)}.\n\nOpen this link to join:\n${d.publicUrl}/i/${token}\n\nIt works once, until ${inviteView(inv.claims, inv.team).until}.`,
      });
      return sendJson(res, 200, { sent: true });
    }

    const oops = /^\/oops\/([a-z_]{1,40})$/.exec(path);
    if (oops) {
      const known: Oops[] = ["invite_expired", "invite_used", "invite_cancelled", "not_invited", "wrong_email", "removed", "link_invalid", "passkey_needed", "already_member"];
      return html(res, oopsPage(known.includes(oops[1] as Oops) ? (oops[1] as Oops) : "link_invalid"), 400);
    }

    const inviteMatch = /^\/i\/([A-Za-z0-9_.-]{20,2048})$/.exec(path);
    if (inviteMatch) {
      const inv = await openInvite(inviteMatch[1]!);
      if ("oops" in inv) return html(res, oopsPage(inv.oops, { ...(inv.by ? { by: inv.by } : {}), ...(inv.team ? { team: inv.team } : {}) }), 410);
      const { token, s, set } = await session(req);
      await store.setFlow(token, { invite: inviteMatch[1]! });
      res.setHeader("set-cookie", set ?? cookieOf(token));
      // Signed in already (another team, or the owner linking): straight on.
      if (s.accountId) return next(res, token, { ...s, flow: { invite: inviteMatch[1]! } });
      return html(res, signInPage(inviteView(inv.claims, inv.team)));
    }

    if (path === "/" || path === "/next" || path === "/i") {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      const { token, s, set } = await session(req);
      if (set) res.setHeader("set-cookie", set);
      return next(res, token, s);
    }

    if (path === "/auth/google/start") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const { token, s, set } = await session(req);
      const a = s.accountId ? await store.account(s.accountId) : null;
      const inv = s.flow.invite ? peekClaims(s.flow.invite) : null;
      const started = await d.google.start(a?.email ?? ((inv as Partial<InviteClaims> | null)?.email || null));
      if (!started) return html(res, oopsPage("google"), 503);
      await store.setFlow(token, { ...s.flow, google: started.flow });
      return redirect(res, started.url, set);
    }
    if (path === "/auth/google/callback") {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      const token = readCookie(req, COOKIE);
      const s = await store.session(token);
      if (!token || !s) return html(res, oopsPage("google"), 400);
      let who: { sub: string; email: string; name: string };
      try {
        who = await d.google.finish(url.searchParams, s.flow.google);
      } catch (e) {
        if (e instanceof GoogleError) return html(res, oopsPage("google"), 400);
        throw e;
      }
      await store.setFlow(token, { ...s.flow, google: undefined });
      let a = (await store.accountByIdentity("google", who.sub)) ?? (await store.accountByEmail(who.email));
      if (!a) {
        const inv = s.flow.invite ? await openInvite(s.flow.invite) : null;
        // Only an open invite makes an account.
        if (!inv || "oops" in inv) return html(res, oopsPage(inv && "oops" in inv ? inv.oops : "not_invited", { email: who.email }), 403);
        a = await store.createAccount(who.email, who.name);
      }
      await store.linkIdentity("google", who.sub, a.id);
      await store.signedIn(token, a.id, "google");
      return redirect(res, "/next");
    }

    if (path === "/auth/passkey/options" || path === "/auth/passkey/add/options") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const { token, s, set } = await session(req);
      if (set) res.setHeader("set-cookie", set);
      if (path === "/auth/passkey/options") {
        const o = await d.passkeys.signInOptions();
        await store.setFlow(token, { ...s.flow, challenge: { value: o.challenge, kind: "sign_in" } });
        return sendJson(res, 200, o);
      }
      const a = s.accountId ? await store.account(s.accountId) : null;
      if (!a) return sendJson(res, 401, { error: "signed_out", next: "/" });
      const o = await d.passkeys.addOptions(a, await store.passkeys(a.id));
      await store.setFlow(token, { ...s.flow, challenge: { value: o.challenge, kind: "add" } });
      return sendJson(res, 200, o);
    }
    if (path === "/auth/passkey/verify" || path === "/auth/passkey/add") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const token = readCookie(req, COOKIE);
      const s = await store.session(token);
      if (!token || !s) return sendJson(res, 401, { error: "signed_out", next: "/" });
      const ip = req.socket.remoteAddress ?? "?";
      if (!allow(`passkey:${ip}`, 20)) throw new HttpError(429, "too_many_attempts");
      const body = await readJson(req, 16 * 1024);
      const want = path === "/auth/passkey/add" ? "add" : "sign_in";
      const challenge = s.flow.challenge?.kind === want ? s.flow.challenge.value : undefined;
      // A challenge answers once.
      await store.setFlow(token, { ...s.flow, challenge: undefined });
      try {
        if (want === "add") {
          if (!s.accountId) return sendJson(res, 401, { error: "signed_out", next: "/" });
          await store.addPasskey(await d.passkeys.added(body, challenge, s.accountId));
          await store.signedIn(token, s.accountId, "passkey");
        } else {
          const got = await d.passkeys.signedIn(body, challenge, (id) => store.passkey(id));
          await store.usedPasskey(got.passkey.id, got.counter);
          await store.signedIn(token, got.passkey.accountId, "passkey");
        }
      } catch (e) {
        if (!(e instanceof PasskeyError)) throw e;
        return sendJson(res, 400, { error: e.code, message: e.code === "unknown" ? "That passkey isn't one Weemuu knows. Continue with Google, or ask for an invite." : "That didn't work. Try again." });
      }
      return sendJson(res, 200, { next: "/next" });
    }

    if (path === "/auth/email") {
      const { token, s, set } = await session(req);
      if (set) res.setHeader("set-cookie", set);
      const inv = s.flow.invite ? await openInvite(s.flow.invite) : null;
      const view = inv && !("oops" in inv) ? inviteView(inv.claims, inv.team) : null;
      if (method === "GET") return html(res, emailPage(null, view));
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const email = (await form(req)).get("email")?.trim().toLowerCase() ?? "";
      if (!EMAIL.test(email)) return html(res, emailPage(null, view), 400);
      const ip = req.socket.remoteAddress ?? "?";
      // Always the same answer, so the page never says who has an account.
      if (allow(`email:${ip}`, 10) && (await store.emailsSentSince(email, new Date(now() - WINDOW_MS))) < 3) {
        const known = await store.accountByEmail(email);
        const forInvite = inv && !("oops" in inv) && (!inv.claims.email || inv.claims.email === email) ? s.flow.invite! : null;
        if (known || forInvite) {
          const link = await store.newEmailLink(email, forInvite);
          await d.mail.send({ to: email, subject: "Your Weemuu sign-in link", text: `Open this link to sign in to Weemuu. It works once, for 15 minutes:\n${d.publicUrl}/auth/email/${link}\n\nDidn't ask for it? You can ignore this email.` }).catch(() => undefined);
        }
      }
      void token;
      return html(res, emailPage(email, view));
    }
    const emailLink = /^\/auth\/email\/([A-Za-z0-9_-]{43})$/.exec(path);
    if (emailLink) {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      const got = await store.spendEmailLink(emailLink[1]!);
      if (!got) return html(res, oopsPage("email_link"), 410);
      const { token, s, set } = await session(req);
      if (set) res.setHeader("set-cookie", set);
      let a = await store.accountByEmail(got.email);
      if (!a) {
        const inv = got.invite ? await openInvite(got.invite) : null;
        if (!inv || "oops" in inv) return html(res, oopsPage(inv && "oops" in inv ? inv.oops : "not_invited", { email: got.email }), 403);
        a = await store.createAccount(got.email, got.email.split("@")[0]!);
      }
      await store.linkIdentity("email", got.email, a.id);
      if (got.invite) await store.setFlow(token, { ...s.flow, invite: got.invite });
      await store.signedIn(token, a.id, "email");
      return redirect(res, "/next");
    }

    if (path === "/auth/passkey/skip") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const token = readCookie(req, COOKIE);
      const s = await store.session(token);
      if (token && s) await store.setFlow(token, { ...s.flow, noPasskey: true });
      return redirect(res, "/next");
    }
    const go = /^\/go\/([0-9a-f-]{36})$/.exec(path);
    if (go) {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const token = readCookie(req, COOKIE);
      const s = await store.session(token);
      if (!token || !s?.accountId) return redirect(res, "/");
      await store.setFlow(token, { ...s.flow, team: go[1]! });
      return redirect(res, "/next");
    }
    if (path === "/auth/sign-out") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const token = readCookie(req, COOKIE);
      if (token) await store.endSession(token);
      return redirect(res, "/", `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
    }
    throw new HttpError(404, "not_found");
  }

  return (req, res) => {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("x-frame-options", "DENY");
    // same-origin, not no-referrer: a form posted here must carry its Origin (checkOrigin), and no-referrer makes it "null".
    res.setHeader("referrer-policy", "same-origin");
    res.setHeader("cross-origin-opener-policy", "same-origin");
    res.setHeader("content-security-policy", csp());
    route(req, res).catch((err: unknown) => {
      const [status, code] = err instanceof HttpError ? [err.status, err.code] : [500, "internal"];
      if (status === 500) console.error("account: request failed:", err instanceof Error ? err.name : typeof err);
      if (!res.headersSent) sendJson(res, status, { error: code });
      else res.end();
    });
  };
}
