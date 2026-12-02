// The task log in Postgres (table audit_event). Appends take a transaction-scoped
// advisory lock, so concurrent writers (two workers, or the worker and a request)
// still produce one unbroken chain with gap-free seq numbers.
import type pg from "pg";
import { GENESIS, hashEntry, verifyChain, type ChainCheck, type ChainedEntry } from "./hash.ts";

export type NewEntry = Omit<ChainedEntry, "seq" | "prevHash" | "hash">;
export type Cursor = { at: string; id: string };

const APPEND_LOCK = 7_420_002;

/**
 * Appends entries inside the caller's open transaction, so they commit or roll back
 * together with the caller's other writes (an access grant and its log entry, say).
 * Returns how many were appended; entries already logged by (source, sourceId) are skipped.
 */
export async function appendInTransaction(client: pg.PoolClient, entries: NewEntry[]): Promise<number> {
  await client.query("SELECT pg_advisory_xact_lock($1)", [APPEND_LOCK]);
  const last = (await client.query<{ seq: string; hash: string }>("SELECT seq, hash FROM audit_event ORDER BY seq DESC LIMIT 1")).rows[0];
  let prev = { seq: last ? Number(last.seq) : 0, hash: last?.hash ?? GENESIS };
  let appended = 0;
  for (const input of entries) {
    const e = { ...input, at: new Date(input.at).toISOString(), details: input.details ?? null };
    if (e.sourceId !== null) {
      const known = await client.query("SELECT 1 FROM audit_event WHERE source = $1 AND source_id = $2", [e.source, e.sourceId]);
      if (known.rowCount) continue;
    }
    const row = { ...e, seq: prev.seq + 1, prevHash: prev.hash };
    const hash = hashEntry(row);
    await client.query(
      `INSERT INTO audit_event (seq, at, actor_type, actor_id, agent_id, run_id, task_id, action, target_type, target_id,
         summary, details, decision, source, source_id, prev_hash, hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        row.seq, row.at, row.actorType, row.actorId, row.agentId, row.runId, row.taskId, row.action, row.targetType,
        row.targetId, row.summary, row.details === null ? null : JSON.stringify(row.details), row.decision, row.source,
        row.sourceId, row.prevHash, hash,
      ],
    );
    prev = { seq: row.seq, hash };
    appended++;
  }
  return appended;
}

type Row = {
  seq: string;
  at: Date;
  actor_type: ChainedEntry["actorType"];
  actor_id: string | null;
  agent_id: string | null;
  run_id: string | null;
  task_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  summary: string;
  details: unknown;
  decision: string | null;
  source: ChainedEntry["source"];
  source_id: string | null;
  prev_hash: string;
  hash: string;
};

const fromRow = (r: Row): ChainedEntry => ({
  seq: Number(r.seq),
  at: r.at.toISOString(),
  actorType: r.actor_type,
  actorId: r.actor_id,
  agentId: r.agent_id,
  runId: r.run_id,
  taskId: r.task_id,
  action: r.action,
  targetType: r.target_type,
  targetId: r.target_id,
  summary: r.summary,
  details: r.details,
  decision: r.decision,
  source: r.source,
  sourceId: r.source_id,
  prevHash: r.prev_hash,
  hash: r.hash,
});

export class TaskLog {
  private readonly pool: pg.Pool;

  constructor(pool: pg.Pool) {
    this.pool = pool;
  }

  /**
   * Appends entries in order. An entry whose (source, sourceId) is already logged is
   * skipped, so replaying Paperclip events is safe. With `cursor`, the worker's cursor
   * moves in the same transaction, so a crash can't log an event without moving the
   * cursor or the other way round.
   */
  async append(entries: NewEntry[], opts: { cursor?: Cursor & { companyId: string } } = {}): Promise<{ appended: number; skipped: number }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const appended = await appendInTransaction(client, entries);
      if (opts.cursor) {
        await client.query(
          `INSERT INTO worker_cursor (company_id, last_at, last_id) VALUES ($1, $2, $3)
           ON CONFLICT (company_id) DO UPDATE SET last_at = EXCLUDED.last_at, last_id = EXCLUDED.last_id, updated_at = now()`,
          [opts.cursor.companyId, opts.cursor.at, opts.cursor.id],
        );
      }
      await client.query("COMMIT");
      return { appended, skipped: entries.length - appended };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async getCursor(companyId: string): Promise<Cursor | null> {
    const r = (await this.pool.query<{ last_at: Date; last_id: string }>("SELECT last_at, last_id FROM worker_cursor WHERE company_id = $1", [companyId])).rows[0];
    return r ? { at: r.last_at.toISOString(), id: r.last_id } : null;
  }

  /** Up to `limit` rows after `seq`, in seq order. */
  async rowsAfter(seq: number, limit = 500): Promise<ChainedEntry[]> {
    const { rows } = await this.pool.query<Row>("SELECT * FROM audit_event WHERE seq > $1 ORDER BY seq LIMIT $2", [seq, limit]);
    return rows.map(fromRow);
  }

  /** All rows in seq order, read in batches. */
  async *rows(batch = 1000): AsyncGenerator<ChainedEntry> {
    let after = 0;
    for (;;) {
      const { rows } = await this.pool.query<Row>("SELECT * FROM audit_event WHERE seq > $1 ORDER BY seq LIMIT $2", [after, batch]);
      for (const r of rows) yield fromRow(r);
      if (rows.length < batch) return;
      after = Number(rows.at(-1)!.seq);
    }
  }

  /** Re-checks the whole chain from the first row. */
  async verify(): Promise<ChainCheck> {
    const all: ChainedEntry[] = [];
    for await (const r of this.rows()) all.push(r);
    return verifyChain(all);
  }

  async count(where: { source?: string; sourceId?: string } = {}): Promise<number> {
    const r = await this.pool.query<{ n: string }>(
      "SELECT count(*) AS n FROM audit_event WHERE ($1::text IS NULL OR source = $1) AND ($2::text IS NULL OR source_id = $2)",
      [where.source ?? null, where.sourceId ?? null],
    );
    return Number(r.rows[0]?.n ?? 0);
  }
}
