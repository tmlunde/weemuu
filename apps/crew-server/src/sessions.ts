import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface Session {
  expiresAt: number;
  /** Whose session (lean.member, part 8b); null: the owner's from before members (or no database). */
  memberId: string | null;
}

export interface SessionStore {
  /** Starts a session and returns the token for the cookie. Only its hash is kept. */
  create(memberId?: string | null): Promise<{ token: string; session: Session }>;
  get(token: string): Promise<Session | null>;
  delete(token: string): Promise<void>;
  /** Ends every session of one member (removed from the team). */
  endFor(memberId: string): Promise<number>;
}

interface Options {
  now?: () => number;
  ttlMs?: number;
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

/** Sessions in memory: a restart signs the owner out. For tests, and for a Crew without a database. */
export function createSessionStore({ now = Date.now, ttlMs = SESSION_TTL_MS }: Options = {}): SessionStore {
  const sessions = new Map<string, Session>();
  return {
    async create(memberId = null) {
      const token = newToken();
      const session = { expiresAt: now() + ttlMs, memberId };
      sessions.set(digest(token), session);
      return { token, session };
    },
    async get(token) {
      const key = digest(token);
      const session = sessions.get(key);
      if (!session) return null;
      if (session.expiresAt <= now()) {
        sessions.delete(key);
        return null;
      }
      return session;
    },
    async delete(token) {
      sessions.delete(digest(token));
    },
    async endFor(memberId) {
      let n = 0;
      for (const [k, v] of sessions) {
        if (v.memberId !== memberId) continue;
        sessions.delete(k);
        n++;
      }
      return n;
    },
  };
}

/**
 * Sessions in Crew's database (owner_session), so they outlive a restart. Same rules as in
 * memory: only the token's sha256 is stored, and a session ends 7 days after sign-in.
 * Expired rows are removed at the next sign-in.
 */
export function createDbSessionStore(pool: pg.Pool, { now = Date.now, ttlMs = SESSION_TTL_MS }: Options = {}): SessionStore {
  return {
    async create(memberId = null) {
      const token = newToken();
      const at = now();
      const session = { expiresAt: at + ttlMs, memberId };
      await pool.query("DELETE FROM owner_session WHERE expires_at <= $1", [new Date(at)]);
      await pool.query("INSERT INTO owner_session (token_hash, expires_at, member_id) VALUES ($1, $2, $3)", [digest(token), new Date(session.expiresAt), memberId]);
      return { token, session };
    },
    async get(token) {
      const { rows } = await pool.query<{ expires_at: Date; member_id: string | null }>(
        "SELECT expires_at, member_id FROM owner_session WHERE token_hash = $1 AND expires_at > $2",
        [digest(token), new Date(now())],
      );
      return rows[0] ? { expiresAt: rows[0].expires_at.getTime(), memberId: rows[0].member_id } : null;
    },
    async delete(token) {
      await pool.query("DELETE FROM owner_session WHERE token_hash = $1", [digest(token)]);
    },
    async endFor(memberId) {
      return (await pool.query("DELETE FROM owner_session WHERE member_id = $1", [memberId])).rowCount ?? 0;
    },
  };
}
