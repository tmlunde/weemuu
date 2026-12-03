// Map my servers over the lean tables (migration 090; mapping/service.ts's flow): survey every
// server read-only (lean/servers.ts), then ask the Tech Lead once, with no tools, to propose
// projects (mapping/propose.ts, the call itself passed in: wire/lean.ts). The owner keeps or
// leaves out each one and creates them: a lean.project under its brand (made if missing), its
// repos as lean.repo rows on their GitHub connection (cloned with part 3's New project), and the
// servers and folders the surveys saw as lean.project_server rows. The Lead is a lean.agent.
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { MapError, readEdits } from "../mapping/edits.ts";
import { parseBrands, type MapInput, type Proposal, type ProposedProject } from "../mapping/propose.ts";
import type { LeanServers } from "./servers.ts";

export type MapPhase = "idle" | "surveying" | "thinking" | "ready" | "failed";
type Created = { key: string; projectId: string | null; error: string | null }[];
type Row = { id: string; at: Date; brands: string[]; proposal: Proposal; created: Created | null };
type Lead = { id: string; name: string };

export interface LeanMapDeps {
  pool: pg.Pool;
  schema: string;
  servers: Pick<LeanServers, "surveyAll" | "surveysIdle" | "surveys">;
  /** The repos each GitHub connection allows. */
  repos: () => Promise<{ connectionId: string; repos: MapInput["repos"] }[]>;
  /** The Tech Lead's one no-tools call: the proposal, or a throw ("timed_out", "unreadable"). Its cost is recorded there. */
  propose: (input: MapInput, lead: Lead) => Promise<Proposal>;
  now?: () => Date;
}

export function createLeanMap(d: LeanMapDeps) {
  const s = d.schema;
  const now = d.now ?? (() => new Date());
  let phase: MapPhase = "idle";
  let error: string | null = null;
  let job: Promise<void> | null = null;

  const last = async () => (await d.pool.query<Row>(`SELECT id, at, brands, proposal, created FROM ${s}.map_proposal ORDER BY at DESC LIMIT 1`)).rows[0] ?? null;
  const lead = async (): Promise<Lead | null> => (await d.pool.query<Lead>(`SELECT id, name FROM ${s}.agent WHERE role = 'tech_lead' AND stage = 'live' AND paused_at IS NULL ORDER BY created_at LIMIT 1`)).rows[0] ?? null;

  async function log(e: Pick<NewEntry, "actorType" | "actorId" | "agentId" | "action" | "summary" | "details">): Promise<void> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      await appendInTransaction(c, [{ ...e, at: now().toISOString(), runId: null, taskId: null, targetType: "servers", targetId: "map", decision: null, source: "crew", sourceId: null }]);
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      c.release();
    }
  }

  async function existing(): Promise<MapInput["existing"]> {
    const r = await d.pool.query<{ id: string; name: string; brand: string | null; repos: string[] | null }>(
      `SELECT p.id, p.name, b.name AS brand, array_remove(array_agg(r.full_name ORDER BY r.position), NULL) AS repos
         FROM ${s}.project p LEFT JOIN ${s}.brand b ON b.id = p.brand_id LEFT JOIN ${s}.repo r ON r.project_id = p.id
        GROUP BY p.id, p.name, b.name ORDER BY p.name`,
    );
    return r.rows.map((x) => ({ id: x.id, name: x.name, brand: x.brand, repos: x.repos ?? [] }));
  }

  async function work(l: Lead, brands: string[], note: string | null): Promise<void> {
    phase = "surveying";
    await d.servers.surveyAll();
    await d.servers.surveysIdle();
    phase = "thinking";
    const surveys = await d.servers.surveys();
    const input: MapInput = { brands, note, repos: (await d.repos()).flatMap((c) => c.repos), existing: await existing(), servers: surveys.map((x) => ({ id: x.id, label: x.label, survey: x.survey })) };
    const proposal = await d.propose(input, l);
    await d.pool.query(`INSERT INTO ${s}.map_proposal (at, brands, note, proposal) VALUES ($1, $2, $3, $4)`, [now(), JSON.stringify(brands), note, JSON.stringify(proposal)]);
    phase = "ready";
  }

  async function brandId(name: string): Promise<string> {
    const r = (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.brand WHERE lower(name) = lower($1) ORDER BY created_at LIMIT 1`, [name])).rows[0];
    return r?.id ?? (await d.pool.query<{ id: string }>(`INSERT INTO ${s}.brand (name) VALUES ($1) RETURNING id`, [name])).rows[0]!.id;
  }

  /** One kept project: the project, its repos and its servers, all or nothing. */
  async function make(p: ProposedProject, brand: string, conns: { connectionId: string; repos: MapInput["repos"] }[]): Promise<string> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      let projectId: string;
      if (p.move) {
        const u = await c.query(`UPDATE ${s}.project SET brand_id = $2 WHERE id = $1 AND brand_id IS NULL`, [p.move.projectId, brand]);
        if (!u.rowCount) throw new MapError("not_found", "It has a main project already, or is gone.");
        projectId = p.move.projectId;
      } else {
        projectId = (await c.query<{ id: string }>(`INSERT INTO ${s}.project (brand_id, name, about) VALUES ($1, $2, $3) RETURNING id`, [brand, p.name.slice(0, 100), p.about?.slice(0, 300) ?? null])).rows[0]!.id;
        for (const [i, full] of p.repos.entries()) {
          const conn = conns.find((x) => x.repos.some((r) => r.fullName.toLowerCase() === full.toLowerCase()));
          if (!conn) throw new MapError("not_found", "Its repo isn't on a GitHub connection any more.");
          await c.query(`INSERT INTO ${s}.repo (project_id, position, connection_id, full_name) VALUES ($1, $2, $3, $4)`, [projectId, i, conn.connectionId, full]);
        }
        // Its two views, as New project makes them (lean/projects.ts).
        for (const k of ["architecture", "designs"]) await c.query(`INSERT INTO ${s}.view (project_id, kind) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [projectId, k]);
        for (const sv of p.servers) {
          await c.query(`INSERT INTO ${s}.project_server (project_id, server_id, checks, deploy_dirs) VALUES ($1, $2, true, $3) ON CONFLICT (project_id, server_id) DO UPDATE SET deploy_dirs = EXCLUDED.deploy_dirs`, [projectId, sv.id, JSON.stringify(sv.dirs)]);
        }
      }
      await c.query("COMMIT");
      return projectId;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  const api = {
    /** Survey every server, then ask the Tech Lead; in the background (202). */
    async start(raw: unknown): Promise<void> {
      const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const brands = parseBrands(b.brands);
      const note = b.note === undefined || b.note === null || b.note === "" ? null : typeof b.note === "string" && b.note.length <= 1000 ? b.note.trim() : undefined;
      if (!brands || note === undefined) throw new MapError("bad_input");
      if (job) throw new MapError("busy");
      const l = await lead();
      if (!l) throw new MapError("no_lead");
      error = null;
      job = work(l, brands, note)
        .catch((e: unknown) => {
          phase = "failed";
          error = (e as Error).message === "timed_out" ? "It took too long. Ask again, or with fewer repos." : "The answer couldn't be read. Ask again.";
        })
        .finally(() => (job = null));
    },

    async state() {
      const surveys = await d.servers.surveys();
      const row = await last();
      return {
        phase: job ? phase : row && phase !== "failed" ? "ready" : phase === "failed" ? "failed" : "idle",
        error,
        lead: await lead(),
        // surveyedAt: when the last survey was (null: never), so a page tells "none yet" from "read, found nothing".
        servers: surveys.map((x) => ({ id: x.id, label: x.label, surveying: x.surveying, error: x.error, folders: x.survey?.folders.length ?? 0, sites: x.survey?.sites.length ?? 0, surveyedAt: x.survey?.at ?? null })),
        proposal: row ? { ...row.proposal, id: row.id, at: row.at.toISOString(), brands: row.brands, created: row.created } : null,
      };
    },

    /** Creates the projects the owner kept, with the owner's edits (mapping/edits.ts readEdits). */
    async create(raw: unknown) {
      const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const row = await last();
      if (!row || b.proposalId !== row.id) throw new MapError("not_found");
      if (!Array.isArray(b.keys) || !b.keys.every((k) => typeof k === "string")) throw new MapError("bad_input");
      if (job) throw new MapError("busy");
      const conns = await d.repos();
      const allowed = new Map(conns.flatMap((c) => c.repos.map((r) => [r.fullName.toLowerCase(), r.fullName] as const)));
      const edits = readEdits(b, { ...row.proposal, brands: row.brands }, new Set(b.keys as string[]), allowed);
      const brands = new Map<string, string>();
      const created: Created = [];
      for (const p of edits.projects) {
        try {
          if (!brands.has(p.brand)) brands.set(p.brand, await brandId(p.brand));
          created.push({ key: p.key, projectId: await make(p, brands.get(p.brand)!, conns), error: null });
        } catch (e) {
          const dup = (e as { code?: string }).code === "23505";
          created.push({ key: p.key, projectId: null, error: dup ? "A project has its repo already." : e instanceof MapError ? e.message : "Weemuu couldn't make it. Try it from New project." });
        }
      }
      const named = { ...row.proposal, projects: row.proposal.projects.map((p) => { const c = edits.projects.find((x) => x.key === p.key); return c && !p.move ? { ...p, name: c.name, brand: c.brand } : p; }) };
      const added = edits.projects.filter((p) => p.key.startsWith("a")).map((p): ProposedProject => ({ key: p.key, brand: p.brand, name: p.name, about: p.about, repos: p.repos, servers: p.servers, sites: p.sites, why: p.why, sure: p.sure, evidence: p.evidence }));
      const proposal = added.length ? { ...named, projects: [...named.projects, ...added] } : named;
      await d.pool.query(`UPDATE ${s}.map_proposal SET created = $2, created_at = $3, proposal = $4 WHERE id = $1`, [row.id, JSON.stringify(created), now(), JSON.stringify(proposal)]);
      const made = created.filter((c) => c.projectId).length;
      await log({ actorType: "owner", actorId: "owner", agentId: null, action: "servers.mapped", summary: `The owner created ${made} project${made === 1 ? "" : "s"} from the servers' map`, details: { proposalId: row.id, created } });
      return api.state();
    },

    idle: async (): Promise<void> => void (await job),
  };
  return api;
}

export type LeanMap = ReturnType<typeof createLeanMap>;
