// The owner's password hash from lean.owner (migration 088), for sign-in, and the public address.
// Read at every check, so a password set there counts at once; no row, or no hash, is "not
// claimed". The check itself stays in app.ts (verifyPassword, the 5-tries lockout).
import type pg from "pg";

export function leanOwnerHash(pool: pg.Pool, schema: string): () => Promise<string | null> {
  return async () => {
    const { rows } = await pool.query<{ password_hash: string | null }>(`SELECT password_hash FROM ${schema}.owner`);
    return rows[0]?.password_hash ?? null;
  };
}

/**
 * The public address setup saved (lean/setup.ts savePublicUrl), for loadConfig at start: it
 * becomes an allowed origin and makes the cookie secure. Null without one.
 */
export async function leanPublicUrl(pool: pg.Pool, schema: string): Promise<string | null> {
  const { rows } = await pool.query<{ public_url: string | null }>(`SELECT public_url FROM ${schema}.owner`);
  return rows[0]?.public_url ?? null;
}
