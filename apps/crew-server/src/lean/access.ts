// One access level per project (lean spec §4.5; inline-allow-access-levels.md §3–4): Off, Read,
// Work, Ship on lean.project.access. Every check of how far the team may go on a project goes
// through here, and nothing else writes the level.
//   off   nobody reads it
//   read  the team reads the code and answers; nothing changes
//   work  plans and builds: Weemuu pushes weemuu/ branches and opens pull requests the owner merges
//   ship  as work, and after the owner's Ship yes Weemuu merges once checks pass
// Rules:
//   - Only the owner sets a level (setLevel by "owner"); an agent never can. A change is one
//     transaction with its task-log line (before, after, where it was set).
//   - Never more than today: a project is made at Read unless the owner picks another level, and
//     nothing raises one by itself.
//   - Pushing weemuu/ branches needs Work or Ship and a live Weemuu, whatever its role (owner,
//     1 Dec; push_roles went in migration 104); merging needs Ship.
//   - A level change bumps the repos' connections' updated_at, so a waiting push looks again.
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";

export const LEVELS = ["off", "read", "work", "ship"] as const;
export type Level = (typeof LEVELS)[number];
export const isLevel = (v: unknown): v is Level => (LEVELS as readonly unknown[]).includes(v);

/** level ≥ want. Anything that isn't a level (null, an old word) is below every level. */
export function atLeast(level: Level | null | undefined, want: Level): boolean {
  if (!isLevel(level)) return false;
  return LEVELS.indexOf(level) >= LEVELS.indexOf(want);
}

const WORDS: Record<Level, string> = {
  off: "Nobody reads it.",
  read: "The team reads the code and answers. Nothing changes.",
  work: "Plans and builds. Weemuu pushes weemuu/ branches and opens pull requests you review and merge.",
  ship: "As Work. After your Ship yes, Weemuu merges once checks pass.",
};
/** The one line under the level picker. */
export const levelWords = (l: Level) => WORDS[l];

export class AccessError extends Error {
  readonly code: "not_found" | "bad_level" | "owner_only";
  constructor(code: AccessError["code"]) {
    super(code);
    this.name = "AccessError";
    this.code = code;
  }
}

export interface AccessState {
  level: Level;
  at: string | null;
  by: string | null;
  words: string;
}

/** Where the owner set it: the project page, New project, Organise, an Allow card. */
export type Via = "project" | "new_project" | "organise" | "allow_card";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createAccess(d: { pool: pg.Pool; schema: string; now?: () => number }) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;

  async function row(q: Pick<pg.Pool, "query">, projectId: string, lock = false) {
    if (!UUID.test(projectId)) return null;
    return (
      (
        await q.query<{ name: string; access: string; access_at: Date | null; access_by: string | null }>(
          `SELECT name, access, access_at, access_by FROM ${s}.project WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
          [projectId],
        )
      ).rows[0] ?? null
    );
  }

  async function inTx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await pool.connect();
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

  const levelOf = async (projectId: string): Promise<Level | null> => {
    const r = await row(pool, projectId);
    return r && isLevel(r.access) ? r.access : null;
  };

  return {
    levelOf,
    async get(projectId: string): Promise<AccessState | null> {
      const r = await row(pool, projectId);
      if (!r || !isLevel(r.access)) return null;
      return { level: r.access, at: r.access_at?.toISOString() ?? null, by: r.access_by, words: levelWords(r.access) };
    },
    /** The owner sets a project's level. In one transaction with its log line; the same level is a no-op. */
    async setLevel(projectId: string, level: Level, o: { by: "owner"; via: Via; client?: pg.PoolClient }): Promise<{ level: Level; from: Level }> {
      if (o.by !== "owner") throw new AccessError("owner_only");
      if (!isLevel(level)) throw new AccessError("bad_level");
      const run = async (c: pg.PoolClient) => {
        const r = await row(c, projectId, true);
        if (!r || !isLevel(r.access)) throw new AccessError("not_found");
        const from = r.access;
        if (from === level && r.access_by) return { level, from };
        const at = new Date(now());
        await c.query(`UPDATE ${s}.project SET access = $2, access_at = $3, access_by = 'owner' WHERE id = $1`, [projectId, level, at]);
        await c.query(`UPDATE ${s}.connection SET updated_at = $2 WHERE id IN (SELECT connection_id FROM ${s}.repo WHERE project_id = $1 AND connection_id IS NOT NULL)`, [projectId, at]);
        if (from !== level) {
          const e: NewEntry = {
            at: at.toISOString(),
            actorType: "owner",
            actorId: null,
            agentId: null,
            runId: null,
            taskId: null,
            action: "project.access",
            targetType: "project",
            targetId: projectId,
            summary: `The owner set ${r.name.slice(0, 100)} to ${level[0]!.toUpperCase()}${level.slice(1)} (was ${from[0]!.toUpperCase()}${from.slice(1)})`,
            details: { projectId, from, to: level, via: o.via },
            decision: null,
            source: "crew",
            sourceId: null,
          };
          await appendInTransaction(c, [e]);
        }
        return { level, from };
      };
      return o.client ? run(o.client) : inTx(run);
    },
    /** Weemuu may push weemuu/ branches for this agent: the level is Work or Ship and the agent is live. */
    /**
     * The owner's yes on an option that asks for at least `level` (lean/items.ts levelOption):
     * raised to it when below, else left as it is (never lowered). `from` is what it was.
     */
    async raiseTo(projectId: string, level: Level, o: { by: "owner"; via: Via; client?: pg.PoolClient }): Promise<{ level: Level; from: Level }> {
      if (o.by !== "owner") throw new AccessError("owner_only");
      const now = o.client ? (await o.client.query<{ access: string }>(`SELECT access FROM ${s}.project WHERE id = $1 FOR UPDATE`, [projectId])).rows[0]?.access : await levelOf(projectId);
      if (!isLevel(now)) throw new AccessError("not_found");
      if (atLeast(now, level)) return { level: now, from: now };
      return this.setLevel(projectId, level, o);
    },

    async mayPush(projectId: string, agentId: string): Promise<boolean> {
      const r = await row(pool, projectId);
      if (!r || !atLeast(r.access as Level, "work") || !UUID.test(agentId)) return false;
      return ((await pool.query(`SELECT 1 FROM ${s}.agent WHERE id = $1 AND stage = 'live'`, [agentId])).rowCount ?? 0) > 0;
    },
    /** Weemuu may merge after the owner's Ship yes: only at Ship. */
    async mayMerge(projectId: string): Promise<boolean> {
      return (await levelOf(projectId)) === "ship";
    },
    /** The repo may be read: the project that holds it is at Read or more. */
    async repoReadable(fullName: string): Promise<boolean> {
      const r = (await pool.query<{ access: string }>(`SELECT p.access FROM ${s}.repo r JOIN ${s}.project p ON p.id = r.project_id WHERE lower(r.full_name) = lower($1)`, [fullName])).rows;
      return r.some((x) => atLeast(x.access as Level, "read"));
    },
  };
}

export type Access = ReturnType<typeof createAccess>;
