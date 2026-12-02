// Weemuus keep things (docs/plans/keepers.md, migration 118): one keeper per design
// system (a brand's library, brand.keeper_id) and per codebase (a repo, repo.keeper_id), a live
// Weemuu or none.
//   of        what a Weemuu keeps, in the words its prompt and its page use
//   choices   every design system and codebase with its keeper (the "Give <name> …" picker)
//   setBrand, setRepo   the owner gives one to a Weemuu or clears it; an empty designs or
//             architecture view of a project under it takes the same keeper (the project's designs
//             keeper is its brand's, its architecture keeper its main repo's)
//   clearKept Let go (lean/team.ts) clears everything the Weemuu kept, in the same transaction
//   reviewers who keeps what a hand-in touches (lean/keeper-review.ts)
// Weemuu's own library (brand "weemuu", served from code) is kept through the install's builtin
// brand row (lean/example.ts).
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class KeepsError extends Error {
  readonly code: "not_found" | "bad_input" | "not_live";
  constructor(code: KeepsError["code"], message?: string) {
    super(message ?? code);
    this.name = "KeepsError";
    this.code = code;
  }
}

export type KeptKind = "design_system" | "codebase";
export interface Kept {
  kind: KeptKind;
  id: string;
  /** "the Weemuu design system", "the weemuu codebase". */
  name: string;
}
export interface Keeper {
  id: string;
  name: string;
}
export interface Keeps {
  designSystems: { id: string; name: string; keeper: Keeper | null }[];
  codebases: { id: string; fullName: string; name: string; project: { id: string; name: string }; keeper: Keeper | null }[];
}

export const systemName = (brand: string) => `the ${brand} design system`;
export const codebaseName = (fullName: string) => `the ${fullName.split("/").at(-1) ?? fullName} codebase`;
/** "the Weemuu design system; the weemuu codebase" */
export const keptLine = (kept: readonly Kept[]) => kept.map((k) => k.name).join("; ");

type Q = Pick<pg.Pool, "query">;

/** What a Weemuu keeps, design systems first. */
export async function keptBy(q: Q, s: string, agentId: string): Promise<Kept[]> {
  if (!UUID.test(agentId)) return [];
  const [b, r] = await Promise.all([
    q.query<{ id: string; name: string }>(`SELECT id, name FROM ${s}.brand WHERE keeper_id = $1 ORDER BY name, id`, [agentId]),
    q.query<{ id: string; full_name: string }>(`SELECT id, full_name FROM ${s}.repo WHERE keeper_id = $1 ORDER BY lower(full_name)`, [agentId]),
  ]);
  return [...b.rows.map((x) => ({ kind: "design_system" as const, id: x.id, name: systemName(x.name) })), ...r.rows.map((x) => ({ kind: "codebase" as const, id: x.id, name: codebaseName(x.full_name) }))];
}

/**
 * Let go: everything the Weemuu kept is no one's now (its design systems, codebases and project
 * views), inside the caller's transaction. The names, for the owner's line.
 */
export async function clearKept(c: pg.PoolClient, s: string, agentId: string): Promise<string[]> {
  const kept = await keptBy(c, s, agentId);
  await c.query(`UPDATE ${s}.brand SET keeper_id = NULL WHERE keeper_id = $1`, [agentId]);
  await c.query(`UPDATE ${s}.repo SET keeper_id = NULL WHERE keeper_id = $1`, [agentId]);
  await c.query(`UPDATE ${s}.view SET keeper_id = NULL WHERE keeper_id = $1`, [agentId]);
  return kept.map((k) => k.name);
}

export function createKeeps(d: { pool: pg.Pool; schema: string; now?: () => number }) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;

  async function tx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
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

  /** A live Weemuu, or null to clear; anything else is refused. */
  async function keeperOf(c: pg.PoolClient, raw: unknown): Promise<Keeper | null> {
    if (raw === null) return null;
    if (typeof raw !== "string" || !UUID.test(raw)) throw new KeepsError("bad_input", "Send {agentId}: a Weemuu's id, or null.");
    const a = (await c.query<{ id: string; name: string; stage: string }>(`SELECT id, name, stage FROM ${s}.agent WHERE id = $1`, [raw])).rows[0];
    if (!a || a.stage !== "live") throw new KeepsError("not_live", "Only a Weemuu on the team keeps something.");
    return { id: a.id, name: a.name };
  }

  const entry = (action: string, targetType: string, targetId: string, summary: string, details: Record<string, unknown>): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "owner",
    actorId: null,
    agentId: typeof details.keeperId === "string" ? details.keeperId : null,
    runId: null,
    taskId: null,
    action,
    targetType,
    targetId,
    summary: summary.slice(0, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });

  /** The brand row behind a library id: "weemuu" is the install's builtin brand. */
  async function brandRow(c: Q, id: string): Promise<{ id: string; name: string } | null> {
    if (id === "weemuu") return (await c.query<{ id: string; name: string }>(`SELECT id, name FROM ${s}.brand WHERE builtin = 'weemuu'`)).rows[0] ?? null;
    if (!UUID.test(id)) return null;
    return (await c.query<{ id: string; name: string }>(`SELECT id, name FROM ${s}.brand WHERE id = $1`, [id])).rows[0] ?? null;
  }

  return {
    of: (agentId: string) => keptBy(pool, s, agentId),

    /** Every design system and codebase, with who keeps it (live Weemuus only). */
    async choices(): Promise<Keeps> {
      const [b, r] = await Promise.all([
        pool.query<{ id: string; name: string; kid: string | null; kname: string | null }>(
          `SELECT b.id, b.name, a.id AS kid, a.name AS kname FROM ${s}.brand b LEFT JOIN ${s}.agent a ON a.id = b.keeper_id AND a.stage = 'live' ORDER BY b.builtin IS NULL, lower(b.name), b.id`,
        ),
        pool.query<{ id: string; full_name: string; pid: string; pname: string; kid: string | null; kname: string | null }>(
          `SELECT r.id, r.full_name, p.id AS pid, p.name AS pname, a.id AS kid, a.name AS kname FROM ${s}.repo r JOIN ${s}.project p ON p.id = r.project_id LEFT JOIN ${s}.agent a ON a.id = r.keeper_id AND a.stage = 'live' ORDER BY lower(r.full_name)`,
        ),
      ]);
      const keeper = (id: string | null, name: string | null) => (id && name ? { id, name } : null);
      return {
        designSystems: b.rows.map((x) => ({ id: x.id, name: x.name, keeper: keeper(x.kid, x.kname) })),
        codebases: r.rows.map((x) => ({ id: x.id, fullName: x.full_name, name: x.full_name.split("/").at(-1) ?? x.full_name, project: { id: x.pid, name: x.pname }, keeper: keeper(x.kid, x.kname) })),
      };
    },

    /** The keeper of a library (a brand id, or "weemuu"); null when no one keeps it. */
    async ofBrand(id: string): Promise<Keeper | null> {
      const b = await brandRow(pool, id);
      if (!b) return null;
      return (await pool.query<Keeper>(`SELECT a.id, a.name FROM ${s}.brand b JOIN ${s}.agent a ON a.id = b.keeper_id AND a.stage = 'live' WHERE b.id = $1`, [b.id])).rows[0] ?? null;
    },

    /** PUT /api/brands/:id/keeper. */
    async setBrand(id: string, raw: unknown): Promise<{ id: string; name: string; keeper: Keeper | null }> {
      return tx(async (c) => {
        const b = await brandRow(c, id);
        if (!b) throw new KeepsError("not_found");
        await c.query(`SELECT 1 FROM ${s}.brand WHERE id = $1 FOR UPDATE`, [b.id]);
        const k = await keeperOf(c, raw);
        await c.query(`UPDATE ${s}.brand SET keeper_id = $2 WHERE id = $1`, [b.id, k?.id ?? null]);
        if (k) await c.query(`UPDATE ${s}.view v SET keeper_id = $2 FROM ${s}.project p WHERE p.id = v.project_id AND p.brand_id = $1 AND v.kind = 'designs' AND v.keeper_id IS NULL`, [b.id, k.id]);
        const what = systemName(b.name);
        await appendInTransaction(c, [entry("brand.keeper", "brand", b.id, k ? `The owner gave ${what} to ${k.name}` : `The owner cleared who keeps ${what}`, { brandId: b.id, keeperId: k?.id ?? null })]);
        return { id: b.id, name: b.name, keeper: k };
      });
    },

    /** PUT /api/repos/:id/keeper. */
    async setRepo(id: string, raw: unknown): Promise<{ id: string; fullName: string; keeper: Keeper | null }> {
      if (!UUID.test(id)) throw new KeepsError("not_found");
      return tx(async (c) => {
        const r = (await c.query<{ id: string; full_name: string; project_id: string; position: number }>(`SELECT id, full_name, project_id, position FROM ${s}.repo WHERE id = $1 FOR UPDATE`, [id])).rows[0];
        if (!r) throw new KeepsError("not_found");
        const k = await keeperOf(c, raw);
        await c.query(`UPDATE ${s}.repo SET keeper_id = $2 WHERE id = $1`, [r.id, k?.id ?? null]);
        const main = (await c.query<{ id: string }>(`SELECT id FROM ${s}.repo WHERE project_id = $1 ORDER BY position LIMIT 1`, [r.project_id])).rows[0]?.id === r.id;
        if (k && main) await c.query(`UPDATE ${s}.view SET keeper_id = $2 WHERE project_id = $1 AND kind = 'architecture' AND keeper_id IS NULL`, [r.project_id, k.id]);
        const what = codebaseName(r.full_name);
        await appendInTransaction(c, [entry("repo.keeper", "repo", r.id, k ? `The owner gave ${what} to ${k.name}` : `The owner cleared who keeps ${what}`, { repoId: r.id, fullName: r.full_name, keeperId: k?.id ?? null })]);
        return { id: r.id, fullName: r.full_name, keeper: k };
      });
    },

    /** New project's suggestions: the brand's keeper for designs, the main repo's for architecture. */
    async suggest(brandId: string | null, repos: readonly string[]): Promise<{ designs: Keeper | null; architecture: Keeper | null }> {
      const live = `JOIN ${s}.agent a ON a.id = x.keeper_id AND a.stage = 'live'`;
      const designs = brandId && UUID.test(brandId) ? ((await pool.query<Keeper>(`SELECT a.id, a.name FROM ${s}.brand x ${live} WHERE x.id = $1`, [brandId])).rows[0] ?? null) : null;
      const main = repos[0];
      const architecture = main ? ((await pool.query<Keeper>(`SELECT a.id, a.name FROM ${s}.repo x ${live} WHERE lower(x.full_name) = lower($1)`, [main])).rows[0] ?? null) : null;
      return { designs, architecture };
    },

    /**
     * Who keeps what a hand-in touches: the repo's keeper, and the project's design system's when a
     * changed file is a design file. Live and not paused only; one entry per keeper.
     */
    async reviewers(o: { repo: string | null; projectId: string | null; designTouched: boolean }): Promise<{ keeper: Keeper; what: string[] }[]> {
      const out = new Map<string, { keeper: Keeper; what: string[] }>();
      const add = (k: Keeper | undefined, what: string) => {
        if (!k) return;
        const e = out.get(k.id) ?? { keeper: k, what: [] };
        e.what.push(what);
        out.set(k.id, e);
      };
      const live = `JOIN ${s}.agent a ON a.id = x.keeper_id AND a.stage = 'live' AND a.paused_at IS NULL`;
      if (o.projectId && o.designTouched) {
        const b = (await pool.query<Keeper & { brand: string }>(`SELECT a.id, a.name, x.name AS brand FROM ${s}.project p JOIN ${s}.brand x ON x.id = p.brand_id ${live} WHERE p.id = $1`, [o.projectId])).rows[0];
        if (b) add({ id: b.id, name: b.name }, systemName(b.brand));
      }
      if (o.repo) {
        const r = (await pool.query<Keeper>(`SELECT a.id, a.name FROM ${s}.repo x ${live} WHERE lower(x.full_name) = lower($1)`, [o.repo])).rows[0];
        if (r) add(r, codebaseName(o.repo));
      }
      return [...out.values()];
    },
  };
}

export type LeanKeeps = ReturnType<typeof createKeeps>;
