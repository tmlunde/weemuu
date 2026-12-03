// The run and run_log rows (migration 088, lean schema): thin SQL for the runner and for
// identifyRun. One open task run per agent is the database's own rule (run_one_open_task).
import { isAgentMode, type AgentMode } from "./mode.ts";
import type pg from "pg";
import { leanSchema } from "./schema.ts";

export const RUN_KINDS = ["task", "chat", "trial", "describe", "map", "lead_answer", "ask_agent", "draft", "review", "coffee"] as const;
export type RunKind = (typeof RUN_KINDS)[number];
export type RunStatus = "running" | "done" | "failed" | "stopped" | "lost";

export class RunError extends Error {
  readonly code: "busy";
  constructor(code: "busy", message: string) {
    super(message);
    this.code = code;
  }
}

export interface RunRow {
  id: string;
  agentId: string;
  kind: RunKind;
  taskId: string | null;
  stepId: string | null;
  chatId: string | null;
  status: RunStatus;
  startedAt: string;
  endedAt: string | null;
  exitReason: string | null;
  costUsd: number | null;
  costKnown: boolean;
  tokensIn: number | null;
  tokensOut: number | null;
  durationMs: number | null;
  model: string | null;
  sessionId: string | null;
  cwd: string | null;
  pid: number | null;
  open: boolean;
  /** Only whether a token is live; never the hash. */
  hasToken: boolean;
}

/** A log record in the shape now/steps.ts reads ({ts, stream, chunk, seq}). */
export type LogChunk = { seq: number; ts: string; stream: "stdout" | "stderr" | "system"; chunk: string };

export type RunOpen = {
  agentId: string;
  kind: RunKind;
  taskId?: string | null;
  stepId?: string | null;
  chatId?: string | null;
  cwd: string;
  model: string;
  sessionId: string;
  tokenHash: string;
  /** The mode it runs in (runs/mode.ts); the SSH broker reads it. Null: a run with no agent mode (map, Show). */
  mode?: AgentMode | null;
  /** Whether it runs in the box (agent.sandbox); a session made under the other setting starts fresh. */
  sandboxed?: boolean | null;
};

export type RunEnd = {
  status: Exclude<RunStatus, "running">;
  exitReason: string;
  costUsd: number | null;
  costKnown: boolean;
  tokensIn: number | null;
  tokensOut: number | null;
  durationMs: number;
  sessionId: string | null;
  model: string | null;
};

export interface RunStore {
  /** Opens a run with its token's hash. RunError "busy" when the agent has an open task run. */
  open(r: RunOpen): Promise<string>;
  /** A run that never started (its Weemuu is paused): closed at once, with no token. */
  refused(r: Omit<RunOpen, "tokenHash" | "sessionId">, reason: string): Promise<string>;
  setPid(id: string, pid: number): Promise<void>;
  append(id: string, seq: number, stream: LogChunk["stream"], chunk: string): Promise<void>;
  /** Closes the run and revokes its token in one write. Only an open run. */
  finish(id: string, end: RunEnd): Promise<void>;
  /** Start-up: every run still open is lost, its token revoked. Returns them for the caller. */
  markLost(reason?: string): Promise<{ id: string; pid: number | null; sessionId: string | null }[]>;
  get(id: string): Promise<RunRow | null>;
  log(id: string, afterSeq?: number, limit?: number): Promise<LogChunk[]>;
  /** The open run holding this token's hash, of an agent not paused and not gone. */
  byTokenHash(hash: string): Promise<{ runId: string; agentId: string; mode: AgentMode | null } | null>;
  /** Whether the newest run of this claude session ran in the box; null when no run says. */
  sessionSandboxed?(sessionId: string): Promise<boolean | null>;
}

type Row = {
  id: string;
  agent_id: string;
  kind: RunKind;
  task_id: string | null;
  step_id: string | null;
  chat_id: string | null;
  status: RunStatus;
  started_at: Date;
  ended_at: Date | null;
  exit_reason: string | null;
  cost_usd: string | null;
  cost_known: boolean;
  tokens_in: string | null;
  tokens_out: string | null;
  duration_ms: number | null;
  model: string | null;
  session_id: string | null;
  cwd: string | null;
  pid: number | null;
  has_token: boolean;
};

const n = (v: string | null) => (v === null ? null : Number(v));
const toRow = (r: Row): RunRow => ({
  id: r.id,
  agentId: r.agent_id,
  kind: r.kind,
  taskId: r.task_id,
  stepId: r.step_id,
  chatId: r.chat_id,
  status: r.status,
  startedAt: r.started_at.toISOString(),
  endedAt: r.ended_at?.toISOString() ?? null,
  exitReason: r.exit_reason,
  costUsd: n(r.cost_usd),
  costKnown: r.cost_known,
  tokensIn: n(r.tokens_in),
  tokensOut: n(r.tokens_out),
  durationMs: r.duration_ms,
  model: r.model,
  sessionId: r.session_id,
  cwd: r.cwd,
  pid: r.pid,
  open: r.status === "running",
  hasToken: r.has_token,
});

const clip = (s: string, max = 500) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

export async function runStore(pool: pg.Pool, schema?: string): Promise<RunStore> {
  const s = schema ?? (await leanSchema(pool));
  const ids = (r: Pick<RunOpen, "taskId" | "stepId" | "chatId">) => [r.taskId ?? null, r.stepId ?? null, r.chatId ?? null];
  return {
    async open(r) {
      try {
        const { rows } = await pool.query<{ id: string }>(
          `INSERT INTO ${s}.run (agent_id, kind, task_id, step_id, chat_id, cwd, model, session_id, token_hash, mode, sandboxed) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [r.agentId, r.kind, ...ids(r), r.cwd, r.model, r.sessionId, r.tokenHash, r.mode ?? null, r.sandboxed ?? null],
        );
        return rows[0]!.id;
      } catch (e) {
        if ((e as { constraint?: string }).constraint === "run_one_open_task") throw new RunError("busy", "This agent already has a task run open");
        throw e;
      }
    },
    async refused(r, reason) {
      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO ${s}.run (agent_id, kind, task_id, step_id, chat_id, cwd, model, status, ended_at, exit_reason, cost_usd, cost_known, duration_ms)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'stopped', now(), $8, 0, true, 0) RETURNING id`,
        [r.agentId, r.kind, ...ids(r), r.cwd, r.model, clip(reason)],
      );
      return rows[0]!.id;
    },
    async setPid(id, pid) {
      await pool.query(`UPDATE ${s}.run SET pid = $2 WHERE id = $1 AND status = 'running'`, [id, pid]);
    },
    async append(id, seq, stream, chunk) {
      await pool.query(`INSERT INTO ${s}.run_log (run_id, seq, stream, chunk) VALUES ($1, $2, $3, $4)`, [id, seq, stream, chunk.replaceAll("\u0000", "")]);
    },
    async finish(id, e) {
      await pool.query(
        `UPDATE ${s}.run SET status = $2, ended_at = now(), exit_reason = $3, cost_usd = $4, cost_known = $5, tokens_in = $6, tokens_out = $7,
           duration_ms = $8, session_id = COALESCE($9, session_id), model = COALESCE($10, model), token_hash = NULL
         WHERE id = $1 AND status = 'running'`,
        [id, e.status, clip(e.exitReason), e.costUsd, e.costKnown, e.tokensIn, e.tokensOut, Math.max(0, Math.round(e.durationMs)), e.sessionId, e.model],
      );
    },
    async markLost(reason = "Weemuu restarted while it ran") {
      const { rows } = await pool.query<{ id: string; pid: number | null; session_id: string | null }>(
        `UPDATE ${s}.run SET status = 'lost', ended_at = now(), exit_reason = $1, cost_known = false, token_hash = NULL,
           duration_ms = GREATEST(0, (extract(epoch FROM now() - started_at) * 1000)::integer)
         WHERE status = 'running' RETURNING id, pid, session_id`,
        [clip(reason)],
      );
      return rows.map((r) => ({ id: r.id, pid: r.pid, sessionId: r.session_id }));
    },
    async get(id) {
      const { rows } = await pool.query<Row>(`SELECT *, token_hash IS NOT NULL AS has_token FROM ${s}.run WHERE id = $1`, [id]);
      return rows[0] ? toRow(rows[0]) : null;
    },
    async log(id, afterSeq = -1, limit = 500) {
      const { rows } = await pool.query<{ seq: number; at: Date; stream: LogChunk["stream"]; chunk: string }>(
        `SELECT seq, at, stream, chunk FROM ${s}.run_log WHERE run_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
        [id, afterSeq, Math.min(Math.max(1, limit), 5000)],
      );
      return rows.map((r) => ({ seq: r.seq, ts: r.at.toISOString(), stream: r.stream, chunk: r.chunk }));
    },
    async byTokenHash(hash) {
      const { rows } = await pool.query<{ run_id: string; agent_id: string; mode: string | null }>(
        `SELECT r.id AS run_id, r.agent_id, r.mode FROM ${s}.run r JOIN ${s}.agent a ON a.id = r.agent_id
         WHERE r.token_hash = $1 AND r.status = 'running' AND a.stage <> 'gone'
           AND (a.paused_at IS NULL
                -- A hire waits paused until Go live; only its trial's task run speaks for it (part 7).
                OR (a.stage IN ('hired', 'trial') AND r.kind = 'task' AND EXISTS (SELECT 1 FROM ${s}.task t WHERE t.id = r.task_id AND t.trial)))`,
        [hash],
      );
      return rows[0] ? { runId: rows[0].run_id, agentId: rows[0].agent_id, mode: isAgentMode(rows[0].mode) ? rows[0].mode : null } : null;
    },
    async sessionSandboxed(sessionId) {
      const { rows } = await pool.query<{ sandboxed: boolean }>(
        `SELECT sandboxed FROM ${s}.run WHERE session_id = $1 AND sandboxed IS NOT NULL ORDER BY started_at DESC LIMIT 1`,
        [sessionId],
      );
      return rows[0]?.sandboxed ?? null;
    },
  };
}
