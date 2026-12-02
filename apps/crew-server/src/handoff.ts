// The owner's sign-in, carried to the new address when setup saves one. Issued only to the
// signed-in owner, valid 5 minutes, used once, stored as a sha256. Spending one starts a
// normal session on the new origin.
// Part 8b: weemuu.com's signed hand-offs (lean/members.ts) are single use through the same
// table: spendJti keeps each spent token's jti (as a sha256) until it would have expired anyway.
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";

export const HANDOFF_TTL_MS = 5 * 60 * 1000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const digest = (t: string) => createHash("sha256").update(t).digest("hex");

export interface Handoff {
  issue(): Promise<string>;
  /** True once for a live token; false for anything else. */
  spend(token: unknown): Promise<boolean>;
  /** A signed token's jti, spent: true the first time, false ever after (until it expired). */
  spendJti(jti: string, expiresAt: Date): Promise<boolean>;
}

export function createHandoff({ pool, now = Date.now }: { pool: pg.Pool; now?: () => number }): Handoff {
  return {
    async issue() {
      const token = randomBytes(32).toString("base64url");
      await pool.query("DELETE FROM handoff_token WHERE expires_at <= $1", [new Date(now())]);
      await pool.query("INSERT INTO handoff_token (token_hash, expires_at) VALUES ($1, $2)", [digest(token), new Date(now() + HANDOFF_TTL_MS)]);
      return token;
    },
    async spend(token) {
      if (typeof token !== "string" || !TOKEN.test(token)) return false;
      const at = new Date(now());
      const r = await pool.query("UPDATE handoff_token SET used_at = $2 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2", [digest(token), at]);
      return r.rowCount === 1;
    },
    async spendJti(jti, expiresAt) {
      const at = new Date(now());
      await pool.query("DELETE FROM handoff_token WHERE expires_at <= $1", [at]);
      const r = await pool.query("INSERT INTO handoff_token (token_hash, expires_at, used_at) VALUES ($1, $2, $3) ON CONFLICT (token_hash) DO NOTHING", [digest(`jti:${jti}`), expiresAt, at]);
      return r.rowCount === 1;
    },
  };
}
