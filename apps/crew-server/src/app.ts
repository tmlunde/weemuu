import { randomBytes } from "node:crypto";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { isIP } from "node:net";
import { HEALTH_PATH, type HealthResponse } from "@workforce/shared";
import type { Claim } from "./claim.ts";
import type { Handoff } from "./handoff.ts";
import { COOKIE, HttpError, NEXT, type PlainRoute, type Route, type RouteContext, handled, objectBody, readBytes, readCookie, readJson, sendJson } from "./http.ts";
import type { Members } from "./lean/members.ts";
import { MemberError } from "./lean/members.ts";
import { mayReach, setWho, type Who } from "./lean/who-may.ts";
import { safeNext } from "./next-path.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import type { SessionStore } from "./sessions.ts";
import { type AddressDeps, reachedAs } from "./setup/address.ts";
import { type ClaudeSetup, ClaudeSetupError, type ClaudeTeam } from "./setup/claude-setup.ts";
import type { Restart } from "./setup/restart.ts";
import { setupAddressRoutes } from "./setup/routes.ts";
import { pageRedirect, serveWeb } from "./web.ts";

/** First run's state and the Address step's saves (lean/setup.ts over lean.owner). */
export interface FirstRun {
  /** Throws when Postgres can't be reached. */
  ping(): Promise<void>;
  state(signedIn: boolean): Promise<unknown>;
  markDone(body: unknown, value?: string): Promise<unknown>;
  savePublicUrl(publicUrl: string): Promise<void>;
}

export interface AppDeps {
  /** From .env (CREW_OWNER_PASSWORD_HASH); wins over lean.owner's. */
  ownerPasswordHash: string | null;
  /** First run: the one-time setup code (claim.ts). Null without a database. */
  claim?: Pick<Claim, "passwordHash" | "check" | "claim"> | null;
  /** First run's state (lean/setup.ts over lean.owner); null without a database. */
  firstRun?: FirstRun | null;
  /** The Address step: DNS and https checks, and what this server already uses. */
  address?: { deps: AddressDeps; publicUrl: string | null; setInEnv: boolean; platform: NodeJS.Platform } | null;
  /** The one-time token that carries the owner's sign-in to the new address. */
  handoff?: Pick<Handoff, "issue" | "spend"> | null;
  /** Setup's Claude step: install, and the relayed sign-in. */
  claudeSetup?: Pick<ClaudeSetup, "status" | "install" | "update" | "login" | "code"> | null;
  /** The team's own sign-in (CREW_AGENT_USER's): null when unsandboxed runs are Weemuu's own user's. */
  claudeTeam?: ClaudeTeam | null;
  /** Setup's last step: can each role be hired here. */
  readiness?: (() => Promise<unknown>) | null;
  /** Starts "Prepare this server"; null while it runs. */
  prepareServer?: (() => { prepare: unknown } | null) | null;
  /** This run's id in /api/health (random when not given). */
  instanceId?: string;
  /** How a setting that needs a fresh start is applied. Without it: restart by hand. */
  restart?: Restart | null;
  sessions: SessionStore;
  cookieSecure: boolean;
  /** Browser origins allowed to sign in and change things. Requests without an Origin header are allowed. */
  allowedOrigins: string[];
  /** The built web app's folder (real, absolute path) to serve at /; null leaves pages to Vite. */
  webDir?: string | null;
  /** The routes (src/lean/, wire/lean.ts), tried in order after the sign-in check. */
  lean?: {
    routes: PlainRoute[];
    /** The owner's password hash from lean.owner (lean/owner.ts), read at every check. .env's CREW_OWNER_PASSWORD_HASH still wins. */
    ownerPasswordHash?: () => Promise<string | null>;
    /**
     * The claim into lean.owner (lean/claim.ts): with it, POST /api/setup/claim writes the password
     * where sign-in reads it. The code check (setup_code) and the lockouts stay app.ts's.
     */
    claim?: (input: { code: string; name: string; passwordHash: string }) => Promise<"claimed" | "code_invalid" | "already_claimed">;
    /** Agent tool routes that take a run's own token (src/broker/, lean/task-tools.ts), never a session. */
    agentRoutes?: PlainRoute[];
    /**
     * Members (part 8b, lean/members.ts): whose session a request is, weemuu.com's hand-off, and
     * the install's invite key. Without it every session is the owner's.
     */
    members?: Pick<Members, "who" | "handoff" | "ownerId" | "inviteKey" | "self"> | null;
    /** weemuu.com's address: a hand-off that fails sends the person back to its error page. */
    accountUrl?: string;
  } | null;
  now?: () => number;
}

/**
 * Sent with every response, pages and API alike. The web app loads only its own files and
 * talks only to its own origin, and no other site may frame it. Forms post only to Weemuu,
 * and to github.com for Connect GitHub: GitHub's manifest flow takes the app's manifest as a
 * posted form (connections/github-app.ts). Pictures may also be blob: URLs, the page's own
 * files in memory: a pasted screenshot's chip shows it before it is uploaded (web attach.ts).
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self' https://github.com; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};
const MAX_FAILURES = 5;
/** Claim tries from all addresses together, per 15 minutes: the backstop behind the per-address limit. */
const MAX_CLAIM_TRIES_ALL = 50;
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * The client's address: the socket's, or X-Real-IP when the socket is a proxy on this
 * machine (nginx sets it), as with X-Forwarded-Proto.
 */
function clientIp(req: IncomingMessage): string {
  const socket = req.socket.remoteAddress ?? "unknown";
  if (!LOOPBACK_ADDRESSES.has(socket)) return socket;
  const real = String(req.headers["x-real-ip"] ?? "").trim();
  return isIP(real) ? real : socket;
}
const MIN_PASSWORD = 12;
const MAX_NAME = 80;
/** What answers before anyone has claimed this Weemuu (besides the built web app's files). */
const BEFORE_CLAIM = new Set(["GET /api/health", "GET /api/setup/state", "POST /api/setup/claim", "POST /api/setup/claim/check"]);
const LOCKOUT_MS = 15 * 60 * 1000;

/** Postgres refusing or dropping the connection: the database is down, not the request wrong. */
function isDatabaseDown(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "57P01" || code === "57P03" || code === "08006" || code === "08001";
}

export function createApp(deps: AppDeps): RequestListener {
  const now = deps.now ?? Date.now;
  let failures: number[] = [];
  const instanceId = deps.instanceId ?? randomBytes(12).toString("hex");
  // Wrong setup codes and handoff tokens, counted per client: 5 in 15 minutes from one
  // address locks it out, so a stranger can't keep the owner from claiming. 50 from
  // everyone together is the backstop.
  const claimTries = new Map<string, number[]>();
  let allClaimTries: number[] = [];
  // Claude sign-in codes the CLI turned down, counted the same way.
  let claudeCodeFailures: number[] = [];
  /** 429, with how many seconds until the oldest counted try no longer counts. */
  const tooMany = (tries: number[]) =>
    new HttpError(429, "too_many_attempts", { retryAfter: Math.max(1, Math.ceil((Math.min(...tries) + LOCKOUT_MS - now()) / 1000)) });
  /**
   * The owner's password hash: .env first, then lean.owner's, else the one the claim stored. A
   * lean read that fails is no_database (503), never "not claimed".
   */
  const ownerHash = async (): Promise<string | null> => {
    if (deps.ownerPasswordHash) return deps.ownerPasswordHash;
    const lean = deps.lean?.ownerPasswordHash;
    if (!lean) return deps.claim?.passwordHash() ?? null;
    try {
      return await lean();
    } catch {
      throw new HttpError(503, "no_database");
    }
  };

  const cookie = (value: string, maxAgeSeconds: number) =>
    [`${COOKIE}=${value}`, "HttpOnly", "SameSite=Strict", "Path=/", `Max-Age=${maxAgeSeconds}`]
      .concat(deps.cookieSecure ? ["Secure"] : [])
      .join("; ");

  /** The owner's member id for a session the owner starts here (password, claim, setup's move). */
  const ownerSession = async () => deps.sessions.create(deps.lean?.members ? await deps.lean.members.ownerId() : null);

  const currentSession = (req: IncomingMessage) => {
    const token = readCookie(req, COOKIE);
    return token ? deps.sessions.get(token) : Promise.resolve(null);
  };

  function checkOrigin(req: IncomingMessage): void {
    const origin = req.headers.origin;
    // openAt: the address Weemuu answers at, so the page can say where to open it (the
    // first allowed origin: the public address when there is one). It refuses nothing more.
    if (origin !== undefined && !deps.allowedOrigins.includes(origin)) throw new HttpError(403, "origin_not_allowed", deps.allowedOrigins[0] ? { openAt: deps.allowedOrigins[0] } : {});
  }

  async function signIn(req: IncomingMessage, res: ServerResponse): Promise<void> {
    checkOrigin(req);
    const hash = await ownerHash();
    if (!hash) throw new HttpError(503, "owner_password_not_set");
    const body = await readJson(req);
    failures = failures.filter((t) => t > now() - LOCKOUT_MS);
    if (failures.length >= MAX_FAILURES) throw tooMany(failures);
    // Count the try before checking it, so tries sent at the same time can't pass the limit together.
    failures.push(now());
    const password = (body as { password?: unknown } | null)?.password;
    if (typeof password !== "string" || !(await verifyPassword(password, hash))) {
      throw new HttpError(401, "wrong_password");
    }
    failures = [];
    const { token, session } = await ownerSession();
    const maxAge = Math.floor((session.expiresAt - now()) / 1000);
    // Where the page wants to go next, when it is a path on this site (step 14, change 5).
    const next = safeNext((body as { next?: unknown } | null)?.next);
    sendJson(
      res,
      200,
      { signedIn: true, expiresAt: new Date(session.expiresAt).toISOString(), next },
      { "set-cookie": cookie(token, maxAge) },
    );
  }

  /** Counts a try at a setup code; throws when there were too many. Returns a function that forgets it. */
  function countClaimTry(req: IncomingMessage): () => void {
    const since = now() - LOCKOUT_MS;
    allClaimTries = allClaimTries.filter((t) => t > since);
    for (const [ip, tries] of claimTries) {
      const live = tries.filter((t) => t > since);
      if (live.length) claimTries.set(ip, live);
      else claimTries.delete(ip);
    }
    const ip = clientIp(req);
    const mine = claimTries.get(ip) ?? [];
    const full = mine.length >= MAX_FAILURES ? mine : allClaimTries.length >= MAX_CLAIM_TRIES_ALL ? allClaimTries : null;
    if (full) {
      const err = tooMany(full);
      const minutes = Math.ceil(Number(err.extra.retryAfter) / 60);
      throw new HttpError(429, "too_many_attempts", {
        ...err.extra,
        message: `Too many tries from here. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or make a new link with weemuu setup-link.`,
      });
    }
    // Counted before the check, so tries sent at the same time can't pass the limit together.
    const at = now();
    mine.push(at);
    claimTries.set(ip, mine);
    allClaimTries.push(at);
    return () => {
      for (const list of [mine, allClaimTries]) {
        const i = list.indexOf(at);
        if (i >= 0) list.splice(i, 1);
      }
    };
  }

  /** POST /api/setup/claim/check: is this code live? Doesn't use it. */
  async function checkCode(req: IncomingMessage, res: ServerResponse): Promise<void> {
    checkOrigin(req);
    const claim = deps.claim;
    if (!claim) throw new HttpError(503, "claim_off");
    const body = await objectBody(req);
    if (await ownerHash()) throw new HttpError(409, "already_claimed");
    const forget = countClaimTry(req);
    if (!(await claim.check(String(body.code ?? "")))) throw new HttpError(401, "code_invalid");
    forget();
    sendJson(res, 200, { valid: true });
  }

  /** POST /api/setup/claim: the code, the owner's name and a password. Signs the owner in. */
  async function claimInstance(req: IncomingMessage, res: ServerResponse): Promise<void> {
    checkOrigin(req);
    const claim = deps.claim;
    if (!claim) throw new HttpError(503, "claim_off");
    const body = await objectBody(req);
    if (await ownerHash()) throw new HttpError(409, "already_claimed");
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > MAX_NAME || /\p{Cc}/u.test(name)) return sendJson(res, 400, { error: "bad_input", field: "name" });
    const password = body.password;
    if (typeof password !== "string" || password.length < MIN_PASSWORD || password.length > 1024) return sendJson(res, 400, { error: "bad_input", field: "password" });
    const forget = countClaimTry(req);
    if (!(await claim.check(String(body.code ?? "")))) throw new HttpError(401, "code_invalid");
    const input = { code: String(body.code), name, passwordHash: await hashPassword(password) };
    const result = await (deps.lean?.claim ? deps.lean.claim(input) : claim.claim(input));
    if (result === "already_claimed") throw new HttpError(409, "already_claimed");
    if (result !== "claimed") throw new HttpError(401, "code_invalid");
    forget();
    const { token, session } = await ownerSession();
    sendJson(
      res,
      200,
      { signedIn: true, expiresAt: new Date(session.expiresAt).toISOString() },
      { "set-cookie": cookie(token, Math.floor((session.expiresAt - now()) / 1000)) },
    );
  }

  /** POST /api/setup/handoff {token}: the owner, arriving at the new address. Counted like codes. */
  async function spendHandoff(req: IncomingMessage, res: ServerResponse): Promise<void> {
    checkOrigin(req);
    if (!deps.handoff) throw new HttpError(503, "setup_off");
    const body = await objectBody(req);
    const forget = countClaimTry(req);
    if (!(await deps.handoff.spend(body.token))) throw new HttpError(401, "handoff_invalid");
    forget();
    const { token, session } = await ownerSession();
    sendJson(
      res,
      200,
      { signedIn: true, expiresAt: new Date(session.expiresAt).toISOString() },
      { "set-cookie": cookie(token, Math.floor((session.expiresAt - now()) / 1000)) },
    );
  }

  /**
   * POST /api/auth/handoff (part 8b): weemuu.com's page posts {token} here as a form, after the
   * person signed in there. members.handoff checks the signature, the audience (this install),
   * the expiry and that it was never spent, then the invite or the member. Counted like setup
   * codes. The answer is a page that moves on to Home by itself: the session cookie is
   * SameSite=Strict, so it travels only on a navigation this site starts. A refusal goes back to
   * weemuu.com's page that says why.
   */
  async function accountHandoff(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const members = deps.lean?.members;
    if (!members) throw new HttpError(404, "not_found");
    const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "application/x-www-form-urlencoded") throw new HttpError(415, "form_required");
    const token = new URLSearchParams((await readBytes(req, 4096)).toString("utf8")).get("token");
    const forget = countClaimTry(req);
    const back = (code: string) => {
      res.writeHead(303, { location: `${deps.lean?.accountUrl ?? "https://weemuu.com"}/oops/${code}`, "cache-control": "no-store" });
      res.end();
    };
    let got: { memberId: string; joined: boolean };
    try {
      got = await members.handoff(token);
    } catch (e) {
      if (e instanceof MemberError) return back(e.code === "token_invalid" || e.code === "replayed" ? "link_invalid" : e.code);
      throw e;
    }
    forget();
    const { token: t, session } = await deps.sessions.create(got.memberId);
    const to = got.joined ? "/?welcome=1" : "/";
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": cookie(t, Math.floor((session.expiresAt - now()) / 1000)),
    });
    res.end(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${to}"><title>Signing you in</title><p><a href="${to}">Continue</a></p>`);
  }

  /** Whose request this is; null: a removed member's session (ended here). */
  async function whoIs(req: IncomingMessage, memberId: string | null): Promise<(Who & { name: string }) | null> {
    const members = deps.lean?.members;
    if (!members) return { role: "owner", memberId, name: "Owner" };
    const who = await members.who(memberId);
    if (!who) {
      const token = readCookie(req, COOKIE);
      if (token) await deps.sessions.delete(token);
    }
    return who;
  }

  /**
   * 202 for a saved setting that needs a fresh start. Supervised, crew-server restarts once
   * this answer has gone out; under pnpm dev the owner restarts it.
   */
  function restartAnswer(res: ServerResponse, body: Record<string, unknown>): void {
    const restart = deps.restart;
    if (restart?.mode !== "supervised") return sendJson(res, 202, { ...body, restart: { restartManually: true } });
    res.once("finish", () => restart.request());
    sendJson(res, 202, { ...body, restart: { restarting: true } });
  }

  const ctx: RouteContext = { deps, now, checkOrigin, restartAnswer };

  /**
   * Setup's Claude step (owner only). It stays here with the sign-in: its codes are counted like
   * the owner's own tries (claudeCodeFailures, tooMany).
   */
  function claudeSetupRoutes(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const method = req.method ?? "GET";
    return handled(async () => {
      if (path === "/api/setup/claude" || path.startsWith("/api/setup/claude/")) {
        const cs = deps.claudeSetup;
        if (!cs) throw new HttpError(503, "setup_off");
        // For the ssh fallback line: the name the owner used, unless that is this machine itself.
        const reached = reachedAs(req);
        const host = reached.reachedAs === "ip" || reached.reachedAs === "domain" ? reached.host.replace(/:\d+$/, "") : "your-server";
        try {
          // The team's line shows only with CREW_AGENT_USER set: its own sign-in, never more than signed in or not.
          const team = deps.claudeTeam ?? null;
          if (path === "/api/setup/claude") {
            if (method !== "GET") throw new HttpError(405, "method_not_allowed");
            const [status, teamNow] = await Promise.all([cs.status(host), team ? team.status().catch(() => ({ installed: true, version: null, signedIn: false, ranOut: false, installLine: null })) : null]);
            return sendJson(res, 200, { ...status, team: teamNow });
          }
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          if (path === "/api/setup/claude/install") return sendJson(res, 202, await cs.install());
          if (path === "/api/setup/claude/update") return sendJson(res, 202, await cs.update());
          if (path === "/api/setup/claude/login") return sendJson(res, 200, await cs.login(host));
          if (path === "/api/setup/claude/team/login") {
            if (!team) throw new HttpError(404, "no_team");
            return sendJson(res, 200, await team.login(host));
          }
          if (path === "/api/setup/claude/login/code" || path === "/api/setup/claude/team/login/code") {
            const signIn = path === "/api/setup/claude/login/code" ? cs : team;
            if (!signIn) throw new HttpError(404, "no_team");
            const body = await objectBody(req);
            // Both sign-ins' codes count together, like the owner's own tries.
            claudeCodeFailures = claudeCodeFailures.filter((t) => t > now() - LOCKOUT_MS);
            if (claudeCodeFailures.length >= MAX_FAILURES) throw tooMany(claudeCodeFailures);
            const at = now();
            claudeCodeFailures.push(at);
            const result = await signIn.code(body.code);
            claudeCodeFailures.splice(claudeCodeFailures.indexOf(at), 1);
            return sendJson(res, 200, result);
          }
          throw new HttpError(404, "not_found");
        } catch (e) {
          if (!(e instanceof ClaudeSetupError)) throw e;
          if (e.code === "signed_in") return sendJson(res, 409, { error: e.code, signedIn: true });
          if (e.code === "login_unavailable") return sendJson(res, 502, { error: e.code, signIn: { mode: "terminal", line: (e as ClaudeSetupError & { terminalLine?: string }).terminalLine ?? null } });
          const status = e.code === "bad_input" || e.code === "code_rejected" ? 400 : 409;
          return sendJson(res, status, { error: e.code });
        }
      }
      return NEXT;
    });
  }

  /** Every route that needs a session, in match order: the lean routes, then setup's address and Claude steps. */
  const routes: Route[] = [...(deps.lean?.routes ?? []), setupAddressRoutes, claudeSetupRoutes];

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const method = req.method ?? "GET";

    if (path === HEALTH_PATH) {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      const body: HealthResponse = { status: "ok", service: "crew-server", instance: instanceId };
      return sendJson(res, 200, body);
    }

    // The web app's pages and files, when crew-server serves them (production).
    if (deps.webDir && path !== "/api" && !path.startsWith("/api/")) {
      if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "method_not_allowed");
      let decoded: string;
      try {
        decoded = decodeURIComponent(path);
      } catch {
        throw new HttpError(404, "not_found");
      }
      const moved = pageRedirect(decoded, new URL(req.url ?? "/", "http://localhost").search);
      if (moved) {
        res.writeHead(302, { location: moved, "cache-control": "no-store" });
        res.end();
        return;
      }
      // Before the claim, every page but setup's is the claim: a fresh install never shows a page
      // whose every read is not_claimed. A database that can't answer serves the page (it says why).
      if ((decoded === "/" || decoded.endsWith(".html")) && decoded !== "/setup.html" && (await ownerHash().catch(() => "unknown")) === null) {
        res.writeHead(302, { location: "/setup.html", "cache-control": "no-store" });
        res.end();
        return;
      }
      if ((await serveWeb(deps.webDir, decoded, req, res)) === "not_found") throw new HttpError(404, "not_found");
      return;
    }

    // Before the claim, nothing but the claim answers.
    const claimed = (await ownerHash()) !== null;
    if (!claimed && !BEFORE_CLAIM.has(`${method} ${path}`)) throw new HttpError(403, "not_claimed");

    if (path === "/api/setup/state") {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      try {
        // Postgres down shows as no_database, which the page explains, not as a broken page.
        await deps.firstRun?.ping();
        const signedIn = claimed && (await currentSession(req)) !== null;
        if (deps.firstRun && claimed) return sendJson(res, 200, await deps.firstRun.state(signedIn));
        return sendJson(res, 200, { claimed, signedIn, restart: deps.restart?.mode ?? "manual" });
      } catch (e) {
        if (isDatabaseDown(e)) throw new HttpError(503, "no_database");
        throw e;
      }
    }
    if (path === "/api/setup/claim/check") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      return checkCode(req, res);
    }
    if (path === "/api/setup/claim") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      return claimInstance(req, res);
    }
    if (path === "/api/setup/handoff") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      return spendHandoff(req, res);
    }

    if (path === "/api/auth/handoff") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      return accountHandoff(req, res);
    }
    // weemuu.com reads this install's invite key once, when the team is added there.
    if (path === "/api/auth/invite-key" && deps.lean?.members) {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      return sendJson(res, 200, { iss: deps.lean.members.self(), key: await deps.lean.members.inviteKey() });
    }

    if (path === "/api/session") {
      if (method === "POST") return signIn(req, res);
      if (method === "GET") {
        const session = await currentSession(req);
        const who = session ? await whoIs(req, session.memberId) : null;
        if (!session || !who) throw new HttpError(401, "signed_out");
        return sendJson(res, 200, { signedIn: true, expiresAt: new Date(session.expiresAt).toISOString(), role: who.role, name: who.name });
      }
      if (method === "DELETE") {
        checkOrigin(req);
        const token = readCookie(req, COOKIE);
        if (token) await deps.sessions.delete(token);
        res.writeHead(204, { "set-cookie": cookie("", 0), "cache-control": "no-store" });
        res.end();
        return;
      }
      throw new HttpError(405, "method_not_allowed");
    }

    // GitHub sends the owner's browser back here after making the app and after installing it.
    // The session cookie is SameSite=Strict, so these come without it: they only hand the
    // code or installation on to the Connections page, in the fragment (never in a log or a
    // Referer). The page, same-site again, finishes with the owner's session.
    if (path === "/api/connections/github/app/created" || path === "/api/connections/github/app/installed") {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      const q = new URL(req.url ?? "/", "http://localhost").searchParams;
      const keep = (k: string, re: RegExp) => {
        const v = q.get(k);
        return v !== null && re.test(v) ? [[k, v] as [string, string]] : [];
      };
      const parts = path.endsWith("/created")
        ? [["github-app", "created"] as [string, string], ...keep("code", /^[A-Za-z0-9_-]{1,200}$/), ...keep("state", /^[A-Za-z0-9_-]{20,100}$/), ...keep("back", /^setup:github$/)]
        : [["github-app", "installed"] as [string, string], ...keep("installation_id", /^\d{1,15}$/), ...keep("state", /^[A-Za-z0-9_-]{20,100}$/), ...keep("back", /^setup:github$/)];
      res.writeHead(303, { location: `/connections.html#${new URLSearchParams(parts).toString()}`, "cache-control": "no-store", "referrer-policy": "no-referrer" });
      res.end();
      return;
    }

    // Agents' tools: the run's own token, never a session (src/broker/, lean/task-tools.ts).
    for (const tool of deps.lean?.agentRoutes ?? []) if (await tool(req, res, path)) return;

    // Everything below needs a session; and the owner, but for the routes who-may.ts names.
    const session = await currentSession(req);
    const who = session ? await whoIs(req, session.memberId) : null;
    if (!session || !who) throw new HttpError(401, "signed_out");
    setWho(req, who);
    if (!mayReach(who.role, method, path)) throw new HttpError(403, "owner_only");

    for (const owned of routes) if (await owned(req, res, path, ctx)) return;

    throw new HttpError(404, "not_found");
  }

  return (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    route(req, res).catch((err: unknown) => {
      // Error text never goes to the browser or the log: only a fixed code.
      const [status, code, extra] = err instanceof HttpError ? [err.status, err.code, err.extra] : [500, "internal", {}];
      if (status === 500) console.error("crew-server: request failed:", err instanceof Error ? err.name : typeof err);
      const headers: Record<string, string> = status === 413 ? { connection: "close" } : {};
      if (typeof extra.retryAfter === "number") headers["retry-after"] = String(extra.retryAfter);
      if (!res.headersSent) sendJson(res, status, { error: code, ...extra }, headers);
      else res.end();
    });
  };
}
