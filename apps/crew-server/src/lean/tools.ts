// Tools (part 8; lean spec §2 tool, tool_grant), over lean.tool and lean.tool_grant (097): what
// the owner can give one Weemuu beyond the built-ins every run has (ssh, ask_agent, the task
// tools). A tool is one of Weemuu's own grantable agent tools (agent-tools names.ts
// LEAN_GRANTABLE_TOOLS) or an MCP server the owner added (a command and its arguments, no env).
// A grant is per agent and counts from that agent's next run (runs/runner.ts reads granted()).
// Rules: only the owner changes a grant; a gone Weemuu gets none; every grant change, added or
// removed server is written to the task log in the same transaction.
import { LEAN_GRANTABLE_TOOLS } from "@workforce/agent-tools/names";
import type pg from "pg";
import { roleById } from "../roles.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import type { GrantedServer } from "../runs/args.ts";

export class ToolError extends Error {
  readonly code: "not_found" | "bad_input" | "taken" | "built_in";
  readonly field: string | null;
  constructor(code: ToolError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "ToolError";
    this.code = code;
    this.field = field;
  }
}

export type Face = { colour: string; ears: string } | null;
export interface ToolView {
  id: string;
  kind: "agent" | "mcp";
  name: string;
  label: string;
  about: string;
  /** An MCP server's command line, as the owner gave it; null for an agent tool. */
  command: string | null;
  /** The Weemuus that may use it, by agent id. */
  agents: string[];
}
export interface ToolsPage {
  agents: { id: string; name: string; role: string; roleLabel: string; face: Face }[];
  tools: ToolView[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME = /^[a-z][a-z0-9_-]{1,39}$/;
const MAX_AGENTS = 50;

/** "notes-mcp --read-only" → the command and its arguments, split on spaces (no shell, no quoting). */
export function splitCommand(line: string): { command: string; args: string[] } {
  const parts = line.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) throw new ToolError("bad_input", "command", "Give the command that starts the MCP server.");
  if (line.length > 300 || parts.length > 31) throw new ToolError("bad_input", "command", "That command is too long.");
  if (parts.some((p) => [...p].some((ch) => ch.charCodeAt(0) < 32))) throw new ToolError("bad_input", "command");
  return { command: parts[0]!, args: parts.slice(1) };
}

export function createLeanTools(d: { pool: pg.Pool; schema: string; now?: () => number }) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const grantable: readonly string[] = LEAN_GRANTABLE_TOOLS;

  const entry = (action: string, targetId: string, summary: string, details: Record<string, unknown>): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "owner",
    actorId: null,
    agentId: (details.agentId as string | undefined) ?? null,
    runId: null,
    taskId: null,
    action,
    targetType: "tool",
    targetId,
    summary: summary.slice(0, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });

  async function inTx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      const out = await f(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  type Row = { id: string; kind: "agent" | "mcp"; name: string; label: string; about: string; command: string | null; args: string[]; agents: string[] };
  const toolRows = async (c: Pick<pg.Pool, "query"> = d.pool, where = "TRUE", args: unknown[] = []) =>
    (await c.query<Row>(
      `SELECT t.id, t.kind, t.name, t.label, t.about, t.command, t.args,
              coalesce(array_agg(g.agent_id ORDER BY a.created_at, a.id) FILTER (WHERE a.id IS NOT NULL), '{}') AS agents
         FROM ${s}.tool t LEFT JOIN ${s}.tool_grant g ON g.tool_id = t.id LEFT JOIN ${s}.agent a ON a.id = g.agent_id AND a.stage <> 'gone'
        WHERE t.removed_at IS NULL AND (t.kind = 'mcp' OR t.name = ANY($1::text[])) AND ${where}
        GROUP BY t.id ORDER BY t.kind, t.created_at, t.id`,
      [grantable, ...args],
    )).rows;
  const view = (r: Row): ToolView => ({ id: r.id, kind: r.kind, name: r.name, label: r.label, about: r.about, command: r.kind === "mcp" ? [r.command, ...r.args].join(" ") : null, agents: r.agents });

  async function one(id: string, c: Pick<pg.Pool, "query"> = d.pool): Promise<Row> {
    if (!UUID.test(id)) throw new ToolError("not_found");
    const r = (await toolRows(c, "t.id = $2", [id]))[0];
    if (!r) throw new ToolError("not_found");
    return r;
  }

  return {
    /** The Tools page in one read: the team (not gone) and every tool with who may use it. */
    async page(): Promise<ToolsPage> {
      const agents = (await d.pool.query<{ id: string; name: string; role: string; face: Face }>(`SELECT id, name, role, face FROM ${s}.agent WHERE stage <> 'gone' ORDER BY created_at, id`)).rows;
      return { agents: agents.map((a) => ({ ...a, roleLabel: roleById(a.role)?.label ?? a.role })), tools: (await toolRows()).map(view) };
    },

    /** Who may use the tool, as the owner set it: grants added and removed, each logged. */
    async setGrants(id: string, agentIds: unknown): Promise<ToolView> {
      if (!Array.isArray(agentIds) || agentIds.length > MAX_AGENTS || !agentIds.every((x) => typeof x === "string" && UUID.test(x))) throw new ToolError("bad_input", "agents");
      const want = [...new Set(agentIds.map((x) => x.toLowerCase()))];
      return inTx(async (c) => {
        const t = await one(id, c);
        const live = (await c.query<{ id: string; name: string }>(`SELECT id, name FROM ${s}.agent WHERE id = ANY($1::uuid[]) AND stage <> 'gone'`, [want])).rows;
        if (live.length !== want.length) throw new ToolError("bad_input", "agents", "That Weemuu isn't on the team.");
        const had = (await c.query<{ agent_id: string; name: string }>(`SELECT g.agent_id, a.name FROM ${s}.tool_grant g JOIN ${s}.agent a ON a.id = g.agent_id WHERE g.tool_id = $1 FOR UPDATE OF g`, [t.id])).rows;
        const log: NewEntry[] = [];
        for (const g of had.filter((g) => !want.includes(g.agent_id))) {
          await c.query(`DELETE FROM ${s}.tool_grant WHERE tool_id = $1 AND agent_id = $2`, [t.id, g.agent_id]);
          log.push(entry("tool.grant_removed", t.id, `The owner took ${t.label} from ${g.name}`, { tool: t.name, agentId: g.agent_id }));
        }
        for (const a of live.filter((a) => !had.some((g) => g.agent_id === a.id))) {
          await c.query(`INSERT INTO ${s}.tool_grant (tool_id, agent_id, granted_at) VALUES ($1, $2, $3)`, [t.id, a.id, new Date(now())]);
          log.push(entry("tool.granted", t.id, `The owner gave ${a.name} ${t.label}, from the next run`, { tool: t.name, agentId: a.id }));
        }
        if (log.length) await appendInTransaction(c, log);
        return view(await one(id, c));
      });
    },

    /** An MCP server the owner adds: a name and a command line; given to `agentIds` at once. */
    async addServer(body: Record<string, unknown>): Promise<ToolView> {
      const name = typeof body.name === "string" ? body.name.trim().toLowerCase() : "";
      if (!NAME.test(name) || name === "crew") throw new ToolError("bad_input", "name", "A name of 2 to 40 small letters, digits, - or _, starting with a letter.");
      if (grantable.includes(name)) throw new ToolError("built_in", "name", "That name is one of Weemuu's own tools.");
      const { command, args } = splitCommand(typeof body.command === "string" ? body.command : "");
      const about = typeof body.about === "string" ? body.about.trim().slice(0, 300) : "";
      const agents = body.agents === undefined ? [] : body.agents;
      const id = await inTx(async (c) => {
        try {
          const r = (await c.query<{ id: string }>(`INSERT INTO ${s}.tool (kind, name, label, about, command, args) VALUES ('mcp', $1, $1, $2, $3, $4) RETURNING id`, [name, about, command, JSON.stringify(args)])).rows[0]!;
          await appendInTransaction(c, [entry("tool.added", r.id, `The owner added the MCP server ${name}`, { tool: name, command, args })]);
          return r.id;
        } catch (e) {
          if ((e as { code?: string }).code === "23505") throw new ToolError("taken", "name", "A tool by that name is here already.");
          throw e;
        }
      });
      return this.setGrants(id, agents);
    },

    /** Removes an MCP server the owner added, and every grant of it. Weemuu's own tools stay. */
    async remove(id: string): Promise<void> {
      await inTx(async (c) => {
        const t = await one(id, c);
        if (t.kind !== "mcp") throw new ToolError("built_in", null, "Weemuu's own tools can't be removed. Turn them off for each Weemuu instead.");
        await c.query(`DELETE FROM ${s}.tool_grant WHERE tool_id = $1`, [t.id]);
        await c.query(`UPDATE ${s}.tool SET removed_at = $2 WHERE id = $1`, [t.id, new Date(now())]);
        await appendInTransaction(c, [entry("tool.removed", t.id, `The owner removed the MCP server ${t.name}`, { tool: t.name })]);
      });
    },

    /** What one agent's next run gets beyond its built-ins (runs/runner.ts). A gone agent: nothing. */
    async granted(agentId: string): Promise<{ tools: string[]; servers: GrantedServer[] }> {
      const rows = (await d.pool.query<{ kind: "agent" | "mcp"; name: string; command: string | null; args: string[] }>(
        `SELECT t.kind, t.name, t.command, t.args FROM ${s}.tool_grant g JOIN ${s}.tool t ON t.id = g.tool_id JOIN ${s}.agent a ON a.id = g.agent_id
          WHERE g.agent_id = $1 AND t.removed_at IS NULL AND a.stage <> 'gone' ORDER BY t.kind, t.created_at, t.id`,
        [agentId],
      )).rows;
      return {
        tools: rows.filter((r) => r.kind === "agent" && grantable.includes(r.name)).map((r) => r.name),
        servers: rows.filter((r) => r.kind === "mcp" && r.command).map((r) => ({ name: r.name, command: r.command!, args: r.args })),
      };
    },
  };
}

export type LeanTools = ReturnType<typeof createLeanTools>;
