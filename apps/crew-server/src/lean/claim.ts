// Claiming a fresh Weemuu (lean spec §2 owner): the same one-time setup code as
// claim.ts (setup_code, only its sha256 kept, an hour long), but the owner's name and password
// hash go to lean.owner, the row sign-in reads (lean/owner.ts). Before this, a lean install was
// claimed into settings.instance and then couldn't sign in. One transaction: the code is used,
// every other code retired and the owner written together, so two claims at once can't both win;
// an owner with a password already is "already_claimed", whatever the code.
import { createHash } from "node:crypto";
import type pg from "pg";
import { normalizeCode, type ClaimResult } from "../claim.ts";

const digest = (code: string) => createHash("sha256").update(code).digest("hex");

export function leanClaim(pool: pg.Pool, schema: string, now: () => number = Date.now) {
  return async function claim({ code: input, name, passwordHash }: { code: string; name: string; passwordHash: string }): Promise<ClaimResult> {
    const code = normalizeCode(input);
    if (!code) return "code_invalid";
    const at = new Date(now());
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtext('crew.lean.owner'))");
      const owner = (await c.query<{ password_hash: string | null }>(`SELECT password_hash FROM ${schema}.owner FOR UPDATE`)).rows[0];
      let result: ClaimResult = "code_invalid";
      if (owner?.password_hash) result = "already_claimed";
      else {
        const live = await c.query("SELECT 1 FROM setup_code WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 FOR UPDATE", [digest(code), at]);
        if (live.rowCount === 1) {
          await c.query("UPDATE setup_code SET used_at = $1 WHERE used_at IS NULL", [at]);
          await c.query(
            `INSERT INTO ${schema}.owner (id, name, password_hash, onboarding, updated_at) VALUES (true, $1, $2, jsonb_build_object('account', jsonb_build_object('doneAt', $3::text)), $4)
             ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash,
               onboarding = owner.onboarding || EXCLUDED.onboarding, updated_at = EXCLUDED.updated_at`,
            [name, passwordHash, at.toISOString(), at],
          );
          result = "claimed";
        }
      }
      await c.query("COMMIT");
      return result;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };
}
