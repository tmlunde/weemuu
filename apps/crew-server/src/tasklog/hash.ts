// The task log's hash chain. Each row's hash covers all of its fields plus the previous
// row's hash, so editing, removing or reordering any row breaks every hash after it.
import { createHash } from "node:crypto";

export const GENESIS = "0".repeat(64);

export type ActorType = "owner" | "agent" | "system";
/** Who logged an entry: Weemuu ("crew"); "paperclip" is an old install's, read and verified, never written. */
export type Source = "crew" | "paperclip";

/** A task log row as it is hashed. Times are ISO strings in UTC with milliseconds. */
export type ChainedEntry = {
  seq: number;
  at: string;
  actorType: ActorType;
  actorId: string | null;
  agentId: string | null;
  runId: string | null;
  taskId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  summary: string;
  details: unknown;
  decision: string | null;
  source: Source;
  sourceId: string | null;
  prevHash: string;
  hash: string;
};

/** JSON with object keys sorted at every level, so equal data gives equal text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v === null || typeof v !== "object" || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

export function hashEntry(e: Omit<ChainedEntry, "hash">): string {
  const fields = [
    e.seq,
    e.at,
    e.actorType,
    e.actorId,
    e.agentId,
    e.runId,
    e.taskId,
    e.action,
    e.targetType,
    e.targetId,
    e.summary,
    e.details ?? null,
    e.decision,
    e.source,
    e.sourceId,
    e.prevHash,
  ];
  return createHash("sha256").update(canonicalJson(fields)).digest("hex");
}

export type ChainCheck =
  | { ok: true; checked: number }
  | { ok: false; checked: number; badSeq: number; reason: "seq" | "link" | "hash" };

/** Checks rows in seq order, starting from the first row of the log. */
export function verifyChain(rows: Iterable<ChainedEntry>, start: { seq: number; hash: string } = { seq: 0, hash: GENESIS }): ChainCheck {
  let prev = start;
  let checked = 0;
  for (const row of rows) {
    if (row.seq !== prev.seq + 1) return { ok: false, checked, badSeq: row.seq, reason: "seq" };
    if (row.prevHash !== prev.hash) return { ok: false, checked, badSeq: row.seq, reason: "link" };
    const { hash, ...rest } = row;
    if (hashEntry(rest) !== hash) return { ok: false, checked, badSeq: row.seq, reason: "hash" };
    prev = { seq: row.seq, hash };
    checked++;
  }
  return { ok: true, checked };
}
