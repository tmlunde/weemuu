// weemuu.com's tables (migrations/001_account.sql): thin SQL, one function per need. Tokens are
// kept only as their sha256 (sessions, email links); an invite only as its jti once used.
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import type { Method, Role } from "@workforce/shared/signed-token";

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const EMAIL_LINK_TTL_MS = 15 * 60 * 1000;
export const digest = (t: string): string => createHash("sha256").update(t).digest("hex");
export const newToken = (): string => randomBytes(32).toString("base64url");

/** The step a browser is on: kept with its session, never in a URL. */
export interface Flow {
  /** The invite being opened (the signed token as it came). */
  invite?: string | undefined;
  google?: { state: string; nonce: string; verifier: string } | undefined;
  /** A WebAuthn challenge: for signing in, or adding a passkey. */
  challenge?: { value: string; kind: "sign_in" | "add" } | undefined;
  /** The team the person picked, waiting on the owner's passkey. */
  team?: string | undefined;
  /** Someone who isn't an owner said Not now to a passkey in this session. */
  noPasskey?: boolean | undefined;
}

export interface SessionRow {
  accountId: string | null;
  amr: Method[];
  flow: Flow;
}
export interface Account {
  id: string;
  email: string;
  name: string;
}
export interface Team {
  id: string;
  url: string;
  name: string;
  inviteKey: string;
}
export interface Passkey {
  id: string;
  accountId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
}

export function createStore(pool: pg.Pool, now: () => number = Date.now) {
  const at = () => new Date(now());
  return {
    pool,
    // ---- sessions ----
    async newSession(): Promise<string> {
      const token = newToken();
      await pool.query("DELETE FROM session WHERE expires_at <= $1", [at()]);
      await pool.query("INSERT INTO session (token_hash, expires_at) VALUES ($1, $2)", [digest(token), new Date(now() + SESSION_TTL_MS)]);
      return token;
    },
    async session(token: string | null): Promise<SessionRow | null> {
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const r = (await pool.query<{ account_id: string | null; amr: Method[]; flow: Flow }>("SELECT account_id, amr, flow FROM session WHERE token_hash = $1 AND expires_at > $2", [digest(token), at()])).rows[0];
      return r ? { accountId: r.account_id, amr: r.amr, flow: r.flow } : null;
    },
    async setFlow(token: string, flow: Flow): Promise<void> {
      await pool.query("UPDATE session SET flow = $2 WHERE token_hash = $1", [digest(token), JSON.stringify(flow)]);
    },
    /** Signed in as this account, by this method. Another account in the same session starts over. */
    async signedIn(token: string, accountId: string, method: Method): Promise<void> {
      await pool.query(
        `UPDATE session SET amr = CASE WHEN account_id IS NULL OR account_id = $2 THEN ARRAY(SELECT DISTINCT unnest(amr || ARRAY[$3]::text[]) ORDER BY 1) ELSE ARRAY[$3]::text[] END, account_id = $2 WHERE token_hash = $1`,
        [digest(token), accountId, method],
      );
    },
    async endSession(token: string): Promise<void> {
      await pool.query("DELETE FROM session WHERE token_hash = $1", [digest(token)]);
    },
    // ---- accounts ----
    async account(id: string): Promise<Account | null> {
      return (await pool.query<Account>("SELECT id, email, name FROM account WHERE id = $1", [id])).rows[0] ?? null;
    },
    async accountByEmail(email: string): Promise<Account | null> {
      return (await pool.query<Account>("SELECT id, email, name FROM account WHERE lower(email) = lower($1)", [email])).rows[0] ?? null;
    },
    async accountByIdentity(provider: "google" | "email", subject: string): Promise<Account | null> {
      return (await pool.query<Account>("SELECT a.id, a.email, a.name FROM identity i JOIN account a ON a.id = i.account_id WHERE i.provider = $1 AND i.subject = $2", [provider, subject])).rows[0] ?? null;
    },
    async createAccount(email: string, name: string): Promise<Account> {
      return (await pool.query<Account>("INSERT INTO account (email, name) VALUES ($1, $2) RETURNING id, email, name", [email.toLowerCase(), name])).rows[0]!;
    },
    async linkIdentity(provider: "google" | "email", subject: string, accountId: string): Promise<void> {
      await pool.query("INSERT INTO identity (provider, subject, account_id, last_used_at) VALUES ($1, $2, $3, $4) ON CONFLICT (provider, subject) DO UPDATE SET last_used_at = EXCLUDED.last_used_at", [provider, subject, accountId, at()]);
    },
    // ---- passkeys ----
    async passkeys(accountId: string): Promise<Passkey[]> {
      const rows = (await pool.query<{ id: string; account_id: string; public_key: Buffer; counter: string; transports: string[] }>("SELECT * FROM passkey WHERE account_id = $1", [accountId])).rows;
      return rows.map((r) => ({ id: r.id, accountId: r.account_id, publicKey: new Uint8Array(r.public_key), counter: Number(r.counter), transports: r.transports }));
    },
    async passkey(id: string): Promise<Passkey | null> {
      const r = (await pool.query<{ id: string; account_id: string; public_key: Buffer; counter: string; transports: string[] }>("SELECT * FROM passkey WHERE id = $1", [id])).rows[0];
      return r ? { id: r.id, accountId: r.account_id, publicKey: new Uint8Array(r.public_key), counter: Number(r.counter), transports: r.transports } : null;
    },
    async addPasskey(p: Passkey): Promise<void> {
      await pool.query("INSERT INTO passkey (id, account_id, public_key, counter, transports) VALUES ($1, $2, $3, $4, $5)", [p.id, p.accountId, Buffer.from(p.publicKey), p.counter, p.transports]);
    },
    async usedPasskey(id: string, counter: number): Promise<void> {
      await pool.query("UPDATE passkey SET counter = $2, last_used_at = $3 WHERE id = $1", [id, counter, at()]);
    },
    // ---- teams ----
    async team(id: string): Promise<Team | null> {
      return (await pool.query<Team>(`SELECT id, url, name, invite_key AS "inviteKey" FROM team WHERE id = $1`, [id])).rows[0] ?? null;
    },
    async teamByUrl(url: string): Promise<Team | null> {
      return (await pool.query<Team>(`SELECT id, url, name, invite_key AS "inviteKey" FROM team WHERE url = $1`, [url])).rows[0] ?? null;
    },
    async addTeam(url: string, name: string, inviteKey: string): Promise<Team> {
      return (await pool.query<Team>(`INSERT INTO team (url, name, invite_key) VALUES ($1, $2, $3) ON CONFLICT (url) DO UPDATE SET name = EXCLUDED.name, invite_key = EXCLUDED.invite_key RETURNING id, url, name, invite_key AS "inviteKey"`, [url, name, inviteKey])).rows[0]!;
    },
    async teamsOf(accountId: string): Promise<(Team & { role: Role })[]> {
      return (await pool.query<Team & { role: Role }>(`SELECT t.id, t.url, t.name, t.invite_key AS "inviteKey", l.role FROM team_link l JOIN team t ON t.id = l.team_id WHERE l.account_id = $1 ORDER BY t.name, t.id`, [accountId])).rows;
    },
    async link(accountId: string, teamId: string, role: Role): Promise<void> {
      await pool.query("INSERT INTO team_link (account_id, team_id, role) VALUES ($1, $2, $3) ON CONFLICT (account_id, team_id) DO UPDATE SET role = EXCLUDED.role", [accountId, teamId, role]);
    },
    // ---- invites ----
    async inviteUsed(jti: string): Promise<boolean> {
      return ((await pool.query("SELECT 1 FROM used_invite WHERE jti = $1", [jti])).rowCount ?? 0) > 0;
    },
    /** Uses an invite here: true the first time only. */
    async useInvite(jti: string, teamId: string, accountId: string, expiresAt: Date): Promise<boolean> {
      const r = await pool.query("INSERT INTO used_invite (jti, team_id, account_id, expires_at) VALUES ($1, $2, $3, $4) ON CONFLICT (jti) DO NOTHING", [jti, teamId, accountId, expiresAt]);
      return r.rowCount === 1;
    },
    // ---- email links ----
    async newEmailLink(email: string, invite: string | null): Promise<string> {
      const token = newToken();
      await pool.query("DELETE FROM email_link WHERE expires_at <= $1", [at()]);
      await pool.query("INSERT INTO email_link (token_hash, email, invite, expires_at) VALUES ($1, $2, $3, $4)", [digest(token), email.toLowerCase(), invite, new Date(now() + EMAIL_LINK_TTL_MS)]);
      return token;
    },
    /** An email link, used once: its email and invite, or null when unknown, used or older than 15 minutes. */
    async spendEmailLink(token: string): Promise<{ email: string; invite: string | null } | null> {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      // The invite leaves the table as the link is used.
      const r = (
        await pool.query<{ email: string; invite: string | null }>(
          `WITH old AS (SELECT token_hash, email, invite FROM email_link WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 FOR UPDATE)
           UPDATE email_link e SET used_at = $2, invite = NULL FROM old WHERE e.token_hash = old.token_hash RETURNING old.email, old.invite`,
          [digest(token), at()],
        )
      ).rows[0];
      return r ?? null;
    },
    async emailsSentSince(email: string, since: Date): Promise<number> {
      return (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM email_link WHERE lower(email) = lower($1) AND created_at > $2", [email, since])).rows[0]!.n;
    },
  };
}

export type Store = ReturnType<typeof createStore>;
