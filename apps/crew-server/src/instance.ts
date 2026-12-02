// The instance's own settings, set in the browser during first run: the `instance` row of
// the settings table. A value in .env wins over the one here (config.ts merges them).
import type pg from "pg";

export const SETUP_STEPS = ["claim", "address", "claude", "company", "hires"] as const;
/** Every step whose progress is kept: setup's own, and onboarding's newer ones. */
export const STORED_STEPS = [...SETUP_STEPS, "you", "github", "servers", "telegram"] as const;
export type SetupStep = (typeof STORED_STEPS)[number];

export interface StepDone {
  doneAt: string;
  /** address: the public URL, or "ip"; company: the company id. */
  value?: string;
}

export interface Instance {
  companyId: string | null;
  publicUrl: string | null;
  /** scrypt hash of the owner's password, set by the claim. Never sent anywhere. */
  ownerPasswordHash: string | null;
  ownerName: string | null;
  /** What the owner does, in their words ("Founder"): set on onboarding's You step, 80 characters at most. */
  ownerRole: string | null;
  setupProgress: Partial<Record<SetupStep, StepDone>>;
  /** apply-seccomp as Prepare installed it (hire/seccomp.ts); checked against the pin before every start. */
  seccompApply: string | null;
}

export const EMPTY_INSTANCE: Instance = { companyId: null, publicUrl: null, ownerPasswordHash: null, ownerName: null, ownerRole: null, setupProgress: {}, seccompApply: null };

const KEY = "instance";
export const OWNER_ROLE_MAX = 80;
const str = (v: unknown, max = 500): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

/** The stored row, read leniently: anything unexpected is treated as not set. */
export function parseInstance(value: unknown): Instance {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ...EMPTY_INSTANCE, setupProgress: {} };
  const v = value as Record<string, unknown>;
  const progress: Instance["setupProgress"] = {};
  const raw = typeof v.setupProgress === "object" && v.setupProgress !== null ? (v.setupProgress as Record<string, unknown>) : {};
  for (const step of STORED_STEPS) {
    const s = raw[step];
    if (typeof s !== "object" || s === null) continue;
    const doneAt = str((s as Record<string, unknown>).doneAt, 40);
    if (!doneAt || Number.isNaN(Date.parse(doneAt))) continue;
    const value = str((s as Record<string, unknown>).value);
    progress[step] = value ? { doneAt, value } : { doneAt };
  }
  return {
    companyId: str(v.companyId, 100),
    publicUrl: str(v.publicUrl),
    ownerPasswordHash: str(v.ownerPasswordHash),
    ownerName: str(v.ownerName, 80),
    ownerRole: str(v.ownerRole, OWNER_ROLE_MAX),
    setupProgress: progress,
    seccompApply: str(v.seccompApply, 1000),
  };
}

type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

export async function readInstance(db: Queryable, { forUpdate = false } = {}): Promise<Instance> {
  const r = await db.query<{ value: unknown }>(`SELECT value FROM settings WHERE key = $1${forUpdate ? " FOR UPDATE" : ""}`, [KEY]);
  return parseInstance(r.rows[0]?.value);
}

/** Writes the whole row. Call inside a transaction that read it FOR UPDATE. */
export async function writeInstance(db: Queryable, instance: Instance): Promise<void> {
  await db.query(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [KEY, JSON.stringify(instance)],
  );
}

/** Reads, changes and writes the row in one transaction, with the row locked. */
export async function updateInstance(pool: pg.Pool, change: (current: Instance) => Instance): Promise<Instance> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    // Lock even when the row doesn't exist yet: one writer at a time.
    await c.query("SELECT pg_advisory_xact_lock(hashtext('crew.instance'))");
    const next = change(await readInstance(c, { forUpdate: true }));
    await writeInstance(c, next);
    await c.query("COMMIT");
    return next;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
