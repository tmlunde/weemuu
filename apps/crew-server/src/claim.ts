// Claiming a fresh Weemuu. The install prints a link with a one-time code (MUU-XXXX-XXXX,
// valid 1 hour); whoever opens it sets the owner's name and password. Only the sha256 of a
// code is stored. A claim uses its code, retires all others and sets the owner, in one
// transaction, so two claims at once can't both win.
import { createHash, randomInt } from "node:crypto";
import type pg from "pg";
import { readInstance, writeInstance } from "./instance.ts";

export const CODE_TTL_MS = 60 * 60 * 1000;
/** No 0/O, 1/I/L: easy to read aloud and type. 31 signs, 8 of them: about 40 bits. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE = /^MUU([A-HJKMNP-Z2-9]{8})$/;

const digest = (code: string) => createHash("sha256").update(code).digest("hex");

/** MUU-XXXX-XXXX in any case, with or without dashes and spaces; null if it can't be a code. */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const s = input.toUpperCase().replace(/[\s-]/g, "");
  const m = CODE.exec(s);
  return m ? `MUU-${m[1]!.slice(0, 4)}-${m[1]!.slice(4)}` : null;
}

export function newCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `MUU-${s.slice(0, 4)}-${s.slice(4)}`;
}

export type ClaimResult = "claimed" | "code_invalid" | "already_claimed";

export interface Claim {
  /** The owner's password hash from the database (cached); null until claimed. */
  passwordHash(): string | null;
  ownerName(): string | null;
  /** Writes a new code and returns it; the only place a code exists in clear. */
  issue(): Promise<{ code: string; expiresAt: Date }>;
  /** Is this a live code? Doesn't use it. */
  check(code: string): Promise<boolean>;
  claim(input: { code: string; name: string; passwordHash: string }): Promise<ClaimResult>;
}

export async function createClaim({ pool, now = Date.now }: { pool: pg.Pool; now?: () => number }): Promise<Claim> {
  let cached = await readInstance(pool);
  const live = async (db: Pick<pg.PoolClient, "query">, code: string, lock: boolean) => {
    const r = await db.query(
      `SELECT 1 FROM setup_code WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2${lock ? " FOR UPDATE" : ""}`,
      [digest(code), new Date(now())],
    );
    return r.rowCount === 1;
  };
  return {
    passwordHash: () => cached.ownerPasswordHash,
    ownerName: () => cached.ownerName,

    async issue() {
      const code = newCode();
      const expiresAt = new Date(now() + CODE_TTL_MS);
      await pool.query("INSERT INTO setup_code (token_hash, expires_at) VALUES ($1, $2)", [digest(code), expiresAt]);
      return { code, expiresAt };
    },

    async check(input) {
      const code = normalizeCode(input);
      return code !== null && (await live(pool, code, false));
    },

    async claim({ code: input, name, passwordHash }) {
      const code = normalizeCode(input);
      if (!code) return "code_invalid";
      let result: ClaimResult = "code_invalid";
      const at = new Date(now());
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(hashtext('crew.instance'))");
        const current = await readInstance(c, { forUpdate: true });
        if (current.ownerPasswordHash) result = "already_claimed";
        else if (await live(c, code, true)) {
          await c.query("UPDATE setup_code SET used_at = $1 WHERE used_at IS NULL", [at]);
          const next = {
            ...current,
            ownerPasswordHash: passwordHash,
            ownerName: name,
            setupProgress: { ...current.setupProgress, claim: { doneAt: at.toISOString() } },
          };
          await writeInstance(c, next);
          result = "claimed";
        }
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
      cached = await readInstance(pool);
      return result;
    },
  };
}
