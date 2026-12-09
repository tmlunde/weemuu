// Projects over the lean tables (lean spec §1 new-project, organise; §3 "Projects"). POST
// /api/projects is the only way a project is made: its repos (1 to 5, on a GitHub connection),
// its servers, and the owner's access level (default Read). Then Weemuu onboards it by itself,
// in the background: clone (the one work clone per repo), scan (architecture and design library,
// read from the repo, no agent), servers, server map. A step that reads the repo waits while the
// project is Off. Organise moves repos, renames and regroups, all or nothing, and never moves a
// repo into a project at a higher level than the one it leaves (never more than today).
import type pg from "pg";
import { templateItems } from "@workforce/shared/template-library";
import { keyCandidates } from "../names/names.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { AccessError, atLeast, isLevel, type Access, type AccessState, type Level } from "./access.ts";

export const MAX_PROJECT_REPOS = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
/** A main project made in the same Organise save: its board key ("new-1"), never a uuid. */
const NEW_BRAND = /^new-\d{1,3}$/;
const DIR = /^\/[^\0\n]{0,300}$/;

export class ProjectError extends Error {
  readonly code: "not_found" | "bad_input" | "repo_taken" | "not_github" | "access_off" | "would_widen" | "conflict";
  readonly field: string | null;
  constructor(code: ProjectError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "ProjectError";
    this.code = code;
    this.field = field;
  }
}

export const STEP_IDS = ["clone", "scan", "servers", "server_map"] as const;
export type StepId = (typeof STEP_IDS)[number];
export type StepState = "todo" | "running" | "done" | "failed";
export interface Step {
  id: StepId;
  state: StepState;
  reason: string | null;
  at: string | null;
}
export interface Onboarding {
  projectId: string;
  steps: Step[];
  projectHref: string;
  repos: string[];
  keepers: { architecture: { agentId: string; name: string } | null; designs: { agentId: string; name: string } | null };
  designFiles: number | null;
}
type Stored = Partial<Record<"clone" | "scan", { state: StepState; reason: string | null; at: string | null }>> & { designFiles?: number | null };

export interface ProjectDetail {
  id: string;
  name: string;
  key: string | null;
  about: string | null;
  brand: { id: string; name: string } | null;
  brandId: string | null;
  access: AccessState;
  repos: { fullName: string; position: number; cloned: boolean }[];
  servers: { id: string; label: string }[];
  team: { id: string; name: string; role: string | null }[];
  views: { kind: string; counts: { real: number; progress: number; retired: number } }[];
  /** Weemuu's example project (lean/example.ts, migration 111): no repo, Off, not one of the owner's own. */
  example: boolean;
}

export interface ProjectServerRow {
  connection: { id: string; label: string; config: Record<string, unknown>; status: string; kind: "server" };
  roles: { role: string; level: "read" | "write" }[];
  checks: boolean;
  deployDirs: string[];
}

export interface OrganiseState {
  brands: { id: string; name: string; fixed: boolean }[];
  projects: { id: string; name: string; brandId: string | null; repos: string[]; readYes: boolean; access: Level; busy: string | null; fixed: boolean; hidden: boolean; mayHide: string | null }[];
  map: { open: number; lead: string | null };
}

export interface LeanProjectsDeps {
  pool: pg.Pool;
  schema: string;
  access: Access;
  /** Makes (or finds) the one work clone of a repo; the folder it is in, or why not. */
  clone: (repo: { fullName: string; connectionId: string | null; dir: string | null }) => Promise<{ ok: true; dir: string } | { ok: false; reason: string }>;
  /** Reads the architecture and the design library from the clones (lean/made-of.ts, lean/library.ts). */
  scan: (projectId: string) => Promise<{ designFiles: number }>;
  /** The GitHub connections (lean.connection kinds github_app, github_token) by id. */
  isGithub: (connectionId: string) => Promise<boolean>;
  now?: () => number;
  log?: (line: string) => void;
}

const cap = (l: string) => `${l[0]!.toUpperCase()}${l.slice(1)}`;
/** How long a failed clone or scan waits before the sweep tries it again. */
export const RETRY_MS = 30 * 60_000;
/** Projects the sweep onboards at once. */
const SWEEP_AT_ONCE = 2;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function createLeanProjects(d: LeanProjectsDeps) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;
  const running = new Map<string, Promise<void>>();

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

  const entry = (action: string, targetId: string, summary: string, details: Record<string, unknown>): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "owner",
    actorId: null,
    agentId: null,
    runId: null,
    taskId: null,
    action,
    targetType: "project",
    targetId,
    summary: clip(summary, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });

  const id = (raw: string) => {
    if (!UUID.test(raw)) throw new ProjectError("not_found");
    return raw;
  };

  async function exists(projectId: string): Promise<{ name: string; access: Level }> {
    const r = (await pool.query<{ name: string; access: Level }>(`SELECT name, access FROM ${s}.project WHERE id = $1`, [id(projectId)])).rows[0];
    if (!r) throw new ProjectError("not_found");
    return r;
  }

  const name = (raw: unknown, field = "name"): string => {
    if (typeof raw !== "string" || !raw.trim() || raw.trim().length > 100) throw new ProjectError("bad_input", field);
    return raw.trim();
  };

  async function freeKey(c: pg.PoolClient, projectName: string): Promise<string | null> {
    const taken = new Set((await c.query<{ key: string }>(`SELECT key FROM ${s}.project WHERE key IS NOT NULL`)).rows.map((r) => r.key));
    return keyCandidates(projectName).find((k) => !taken.has(k) && /^[A-Z][A-Z0-9]{1,5}$/.test(k)) ?? null;
  }

  // ---- Onboarding ---------------------------------------------------------------------------

  async function stored(projectId: string): Promise<Stored | null> {
    const r = (await pool.query<{ steps: Stored }>(`SELECT steps FROM ${s}.project_onboarding WHERE project_id = $1`, [projectId])).rows[0];
    return r ? r.steps : null;
  }
  async function setStep(projectId: string, step: "clone" | "scan", state: StepState, reason: string | null, extra: Record<string, unknown> = {}): Promise<void> {
    const v = { state, reason, at: new Date(now()).toISOString() };
    await pool.query(`UPDATE ${s}.project_onboarding SET steps = steps || $2::jsonb, updated_at = now() WHERE project_id = $1`, [projectId, JSON.stringify({ [step]: v, ...extra })]);
  }

  const OFF_WAIT = "The project is Off: nobody reads it. Set it to Read or more and this goes on by itself.";

  async function work(projectId: string): Promise<void> {
    const p = await exists(projectId);
    const st = (await stored(projectId)) ?? {};
    if (!atLeast(p.access, "read")) {
      if (st.clone?.state !== "done") await setStep(projectId, "clone", "todo", OFF_WAIT);
      else if (st.scan?.state !== "done") await setStep(projectId, "scan", "todo", OFF_WAIT);
      return;
    }
    // A repo added after its project's clone (or a project the map made) is cloned too
    // (docs/plans/stuck-work.md §4); one cloned already isn't cloned again.
    const uncloned = (await pool.query<{ id: string; full_name: string; connection_id: string | null; dir: string | null }>(`SELECT id, full_name, connection_id, dir FROM ${s}.repo WHERE project_id = $1 AND cloned_at IS NULL ORDER BY position`, [projectId])).rows;
    if (st.clone?.state !== "done" || uncloned.length) {
      await setStep(projectId, "clone", "running", null);
      for (const r of uncloned) {
        const got = await d.clone({ fullName: r.full_name, connectionId: r.connection_id, dir: r.dir }).catch((e: unknown) => ({ ok: false as const, reason: e instanceof Error ? e.message : String(e) }));
        if (!got.ok) return setStep(projectId, "clone", "failed", clip(`${r.full_name}: ${got.reason}`, 300));
        await pool.query(`UPDATE ${s}.repo SET dir = $2, cloned_at = coalesce(cloned_at, now()) WHERE id = $1`, [r.id, got.dir]);
      }
      await setStep(projectId, "clone", "done", null);
    }
    if (st.scan?.state !== "done") {
      await setStep(projectId, "scan", "running", null);
      try {
        const out = await d.scan(projectId);
        await setStep(projectId, "scan", "done", null, { designFiles: out.designFiles });
      } catch (e) {
        await setStep(projectId, "scan", "failed", clip(e instanceof Error ? e.message : String(e), 300));
      }
    }
  }

  /**
   * Picks up every project at Read or more whose code Weemuu hasn't got (docs/plans/stuck-work.md
   * §4): no onboarding yet (the map makes projects without one), a repo not cloned, or a step that
   * failed and has waited RETRY_MS. Called at start and on the gate's tick; it starts them in the
   * background, SWEEP_AT_ONCE at most, and never one already running.
   */
  async function sweep(): Promise<number> {
    const due = (await pool.query<{ id: string }>(
      `SELECT p.id FROM ${s}.project p LEFT JOIN ${s}.project_onboarding o ON o.project_id = p.id
        WHERE p.access IN ('read', 'work', 'ship')
          AND EXISTS (SELECT 1 FROM ${s}.repo r WHERE r.project_id = p.id)
          AND (o.project_id IS NULL
               OR (EXISTS (SELECT 1 FROM ${s}.repo r WHERE r.project_id = p.id AND r.cloned_at IS NULL) AND coalesce(o.steps->'clone'->>'state', 'todo') <> 'failed')
               OR (o.steps->'clone'->>'state' = 'failed' AND (o.steps->'clone'->>'at')::timestamptz < $1)
               OR (o.steps->'scan'->>'state' = 'failed' AND (o.steps->'scan'->>'at')::timestamptz < $1)
               OR (coalesce(o.steps->'scan'->>'state', 'todo') IN ('todo', 'running') AND o.steps->'clone'->>'state' = 'done'))
        ORDER BY p.created_at`,
      [new Date(now() - RETRY_MS)],
    )).rows;
    let n = 0;
    for (const p of due) {
      if (running.size >= SWEEP_AT_ONCE) break;
      if (running.has(p.id)) continue;
      await pool.query(`INSERT INTO ${s}.project_onboarding (project_id) VALUES ($1) ON CONFLICT DO NOTHING`, [p.id]);
      const st = (await stored(p.id)) ?? {};
      for (const k of ["clone", "scan"] as const) if (st[k]?.state === "failed" || st[k]?.state === "running") await setStep(p.id, k, "todo", null);
      void start(p.id);
      n++;
    }
    return n;
  }

  /** Starts (or joins) the onboarding of a project in the background; safe to call again. */
  function start(projectId: string): Promise<void> {
    const was = running.get(projectId);
    if (was) return was;
    const run = work(projectId)
      .catch((e: unknown) => d.log?.(`onboarding ${projectId}: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => running.delete(projectId));
    running.set(projectId, run);
    return run;
  }

  async function onboarding(projectId: string): Promise<Onboarding> {
    await exists(projectId);
    const st = (await stored(projectId)) ?? {};
    const repos = (await pool.query<{ full_name: string }>(`SELECT full_name FROM ${s}.repo WHERE project_id = $1 ORDER BY position`, [projectId])).rows.map((r) => r.full_name);
    const servers = (await pool.query<{ checks: boolean; checked: boolean; at: Date | null }>(
      `SELECT ps.checks, EXISTS (SELECT 1 FROM ${s}.server_check sc WHERE sc.server_id = ps.server_id AND sc.kind = 'check' AND sc.ok) AS checked, ps.added_at AS at
         FROM ${s}.project_server ps WHERE ps.project_id = $1`,
      [projectId],
    )).rows;
    const keepers = (await pool.query<{ kind: string; id: string; name: string }>(`SELECT v.kind, a.id, a.name FROM ${s}.view v JOIN ${s}.agent a ON a.id = v.keeper_id WHERE v.project_id = $1`, [projectId])).rows;
    const keeper = (k: string) => {
      const r = keepers.find((x) => x.kind === k);
      return r ? { agentId: r.id, name: r.name } : null;
    };
    const step = (sid: "clone" | "scan"): Step => ({ id: sid, state: st[sid]?.state ?? "todo", reason: st[sid]?.reason ?? null, at: st[sid]?.at ?? null });
    const linked = servers.length > 0;
    // A site published from git (GitHub Pages, Vercel, …: spaces/static-site.ts), or one the keeper
    // read from the owner's note as needing no server (lean/architecture-note.ts), maps nothing.
    const fromGit = !linked && (await pool.query<{ git: boolean }>(
      `SELECT (site->'hosting' IS NOT NULL AND site->'hosting' <> 'null'::jsonb) OR (explained->'runs'->>'needsServer') = 'false' AS git FROM ${s}.view WHERE project_id = $1 AND kind = 'architecture'`,
      [projectId],
    )).rows[0]?.git === true;
    const noServer = { state: "done" as const, reason: "It runs from git: no server to link or map.", at: null };
    const mapped = servers.some((x) => x.checks && x.checked);
    const lastAdded = servers.map((x) => x.at?.toISOString() ?? null).sort().at(-1) ?? null;
    return {
      projectId,
      steps: [
        step("clone"),
        step("scan"),
        fromGit ? { id: "servers", ...noServer } : { id: "servers", state: linked ? "done" : "todo", reason: linked ? null : "Link the servers it runs on, or skip it.", at: lastAdded },
        fromGit ? { id: "server_map", ...noServer } : { id: "server_map", state: mapped ? "done" : "todo", reason: mapped ? null : linked ? "Waiting for a check of a linked server (Servers › Check now)." : null, at: null },
      ],
      projectHref: `/project.html?id=${projectId}&view=architecture`,
      repos,
      keepers: { architecture: keeper("architecture"), designs: keeper("designs") },
      designFiles: typeof st.designFiles === "number" ? st.designFiles : null,
    };
  }

  // ---- Reads --------------------------------------------------------------------------------

  async function detail(projectId: string): Promise<ProjectDetail> {
    const p = (
      await pool.query<{ id: string; name: string; key: string | null; about: string | null; brand_id: string | null; brand: string | null; builtin: string | null; example: boolean }>(
        `SELECT p.id, p.name, p.key, p.about, p.brand_id, b.name AS brand, b.builtin, p.example FROM ${s}.project p LEFT JOIN ${s}.brand b ON b.id = p.brand_id WHERE p.id = $1`,
        [id(projectId)],
      )
    ).rows[0];
    if (!p) throw new ProjectError("not_found");
    const [repos, servers, team, counts, access] = await Promise.all([
      pool.query<{ full_name: string; position: number; cloned: boolean }>(`SELECT full_name, position, cloned_at IS NOT NULL AS cloned FROM ${s}.repo WHERE project_id = $1 ORDER BY position`, [p.id]),
      pool.query<{ id: string; label: string }>(`SELECT c.id, c.label FROM ${s}.project_server ps JOIN ${s}.connection c ON c.id = ps.server_id WHERE ps.project_id = $1 ORDER BY c.label`, [p.id]),
      pool.query<{ id: string; name: string; role: string }>(
        `SELECT DISTINCT a.id, a.name, a.role FROM ${s}.agent a
          WHERE a.stage <> 'gone' AND (a.id IN (SELECT agent_id FROM ${s}.project_member WHERE project_id = $1) OR a.id IN (SELECT keeper_id FROM ${s}.view WHERE project_id = $1))
          ORDER BY a.name`,
        [p.id],
      ),
      pool.query<{ kind: string; state: string; n: string }>(
        `SELECT v.kind, x.state, count(x.state)::text AS n FROM ${s}.view v
           LEFT JOIN LATERAL (
             SELECT state FROM ${s}.part WHERE project_id = v.project_id AND view = v.kind
             UNION ALL SELECT state FROM ${s}.design_item WHERE v.kind = 'designs' AND (project_id = v.project_id OR brand_id = $2)
           ) x ON true
          WHERE v.project_id = $1 GROUP BY v.kind, x.state`,
        [p.id, p.brand_id],
      ),
      d.access.get(p.id),
    ]);
    const views = new Map<string, { real: number; progress: number; retired: number }>();
    for (const r of counts.rows) {
      const c = views.get(r.kind) ?? { real: 0, progress: 0, retired: 0 };
      if (r.state === "real" || r.state === "progress" || r.state === "retired") c[r.state] = Number(r.n);
      views.set(r.kind, c);
    }
    // Weemuu's own library is served from code (lean/library.ts), so it has no rows to count.
    const designs = views.get("designs");
    if (p.builtin && designs) designs.real += templateItems().length;
    return {
      id: p.id,
      name: p.name,
      key: p.key,
      about: p.about,
      brand: p.brand_id && p.brand ? { id: p.brand_id, name: p.brand } : null,
      brandId: p.brand_id,
      access: access!,
      repos: repos.rows.map((r) => ({ fullName: r.full_name, position: r.position, cloned: r.cloned })),
      servers: servers.rows,
      team: team.rows,
      views: [...views].map(([kind, c]) => ({ kind, counts: c })),
      example: p.example,
    };
  }

  // ---- Servers ------------------------------------------------------------------------------

  async function servers(projectId: string): Promise<{ servers: ProjectServerRow[]; suggestions: { host: string; user: string | null; sources: string[] }[] }> {
    await exists(projectId);
    const rows = (
      await pool.query<{ id: string; label: string; config: Record<string, unknown>; status: string; checks: boolean; deploy_dirs: string[] }>(
        `SELECT c.id, c.label, c.config, c.status, ps.checks, ps.deploy_dirs FROM ${s}.project_server ps JOIN ${s}.connection c ON c.id = ps.server_id WHERE ps.project_id = $1 ORDER BY c.label`,
        [projectId],
      )
    ).rows;
    const pub = (c: Record<string, unknown>) => Object.fromEntries(Object.entries(c).filter(([k]) => ["host", "port", "user", "label"].includes(k)));
    return {
      servers: rows.map((r) => ({ connection: { id: r.id, label: r.label, config: pub(r.config), status: r.status, kind: "server" as const }, roles: [], checks: r.checks, deployDirs: r.deploy_dirs })),
      suggestions: [],
    };
  }

  /** The servers a project runs on: replaces the list. Who may do what there is per agent (Connections). */
  async function setServers(projectId: string, raw: unknown): Promise<void> {
    const p = await exists(projectId);
    const list = isObj(raw) && Array.isArray(raw.servers) ? raw.servers : raw;
    if (!Array.isArray(list) || list.length > 20) throw new ProjectError("bad_input", "servers");
    const rows = list.map((x) => {
      if (!isObj(x) || typeof x.connectionId !== "string" || !UUID.test(x.connectionId)) throw new ProjectError("bad_input", "connectionId");
      const dirs = x.deployDirs === undefined ? [] : x.deployDirs;
      if (!Array.isArray(dirs) || dirs.length > 10 || dirs.some((v) => typeof v !== "string" || !DIR.test(v))) throw new ProjectError("bad_input", "deployDirs");
      return { id: x.connectionId, checks: x.checks !== false, dirs: dirs as string[] };
    });
    await tx(async (c) => {
      for (const r of rows) {
        const k = (await c.query(`SELECT 1 FROM ${s}.connection WHERE id = $1 AND kind = 'server'`, [r.id])).rowCount;
        if (!k) throw new ProjectError("bad_input", "connectionId");
      }
      await c.query(`DELETE FROM ${s}.project_server WHERE project_id = $1 AND NOT (server_id = ANY($2::uuid[]))`, [projectId, rows.map((r) => r.id)]);
      for (const r of rows) {
        await c.query(
          `INSERT INTO ${s}.project_server (project_id, server_id, checks, deploy_dirs) VALUES ($1, $2, $3, $4)
           ON CONFLICT (project_id, server_id) DO UPDATE SET checks = EXCLUDED.checks, deploy_dirs = EXCLUDED.deploy_dirs`,
          [projectId, r.id, r.checks, JSON.stringify(r.dirs)],
        );
      }
      await appendInTransaction(c, [entry("project.servers", projectId, `The owner linked ${rows.length} server${rows.length === 1 ? "" : "s"} to ${p.name}`, { projectId, servers: rows.map((r) => r.id) })]);
    });
  }

  // ---- Organise -----------------------------------------------------------------------------

  async function organise(): Promise<OrganiseState> {
    const [brands, projects, repos, map] = await Promise.all([
      pool.query<{ id: string; name: string; fixed: boolean }>(`SELECT id, name, builtin IS NOT NULL AS fixed FROM ${s}.brand ORDER BY name, id`),
      pool.query<{ id: string; name: string; brand_id: string | null; access: Level; example: boolean; hidden: boolean; open: number }>(
        `SELECT p.id, p.name, p.brand_id, p.access, p.example, p.hidden_at IS NOT NULL AS hidden,
                (SELECT count(*)::int FROM ${s}.task t WHERE t.project_id = p.id AND t.state NOT IN ('done', 'dropped')) AS open
           FROM ${s}.project p ORDER BY p.name, p.id`,
      ),
      pool.query<{ project_id: string; full_name: string }>(`SELECT project_id, full_name FROM ${s}.repo ORDER BY project_id, position`),
      pool.query<{ open: number }>(`SELECT coalesce(jsonb_array_length(proposal->'projects'), 0) AS open FROM ${s}.map_proposal WHERE created_at IS NULL ORDER BY at DESC LIMIT 1`),
    ]);
    const running = new Set((await pool.query<{ project_id: string }>(`SELECT project_id FROM ${s}.project_onboarding WHERE steps->'clone'->>'state' = 'running' OR steps->'scan'->>'state' = 'running'`)).rows.map((r) => r.project_id));
    return {
      // Weemuu's example project and its brand stay as they are: no repo goes in (the old board's rule).
      brands: brands.rows,
      projects: projects.rows.map((p) => ({
        id: p.id,
        name: p.name,
        brandId: p.brand_id,
        repos: repos.rows.filter((r) => r.project_id === p.id).map((r) => r.full_name),
        readYes: atLeast(p.access, "read"),
        access: p.access,
        busy: running.has(p.id) ? "Weemuu is reading its repos now." : null,
        fixed: p.example,
        hidden: p.hidden,
        mayHide: whyNotHide(p, repos.rows.some((r) => r.project_id === p.id)),
      })),
      map: { open: map.rows[0]?.open ?? 0, lead: null },
    };
  }

  /** Why a project can't be hidden now, in the owner's words; null when it can. */
  function whyNotHide(p: { name: string; access: Level; open: number }, hasRepos: boolean): string | null {
    if (p.open > 0) return `${p.name} has open work. Finish or drop it first.`;
    // Hidden, nobody looks at it: so nothing may keep reading its repos either.
    if (hasRepos && p.access !== "off") return `${p.name} reads its repos. Turn it Off first, or move its repos out.`;
    return null;
  }

  /** Save: moves, names, brand names, brands and what's hidden, all in one transaction or none. */
  async function saveOrganise(raw: unknown): Promise<{ changed: number; rescan: string[] }> {
    if (!isObj(raw)) throw new ProjectError("bad_input", "body");
    const moves = raw.moves === undefined ? [] : raw.moves;
    const names = raw.names === undefined ? {} : raw.names;
    const brandNames = raw.brandNames === undefined ? {} : raw.brandNames;
    const brands = raw.brands === undefined ? {} : raw.brands;
    const newBrands = raw.newBrands === undefined ? {} : raw.newBrands;
    const hidden = raw.hidden === undefined ? {} : raw.hidden;
    if (!Array.isArray(moves) || !isObj(names) || !isObj(brandNames) || !isObj(brands) || !isObj(newBrands) || !isObj(hidden)) throw new ProjectError("bad_input", "body");
    if (moves.length + Object.keys(names).length + Object.keys(brandNames).length + Object.keys(brands).length + Object.keys(hidden).length > 200) throw new ProjectError("bad_input", "body");
    if (Object.keys(newBrands).length > 20 || Object.keys(newBrands).some((k) => !NEW_BRAND.test(k))) throw new ProjectError("bad_input", "newBrands");
    return tx(async (c) => {
      const log: NewEntry[] = [];
      const touched = new Set<string>();
      let changed = 0;
      // New main projects first, so a project can go under one in the same save.
      const made = new Map<string, string>();
      for (const [k, n] of Object.entries(newBrands)) {
        const next = name(n, "newBrands");
        if ((await c.query(`SELECT 1 FROM ${s}.brand WHERE lower(name) = lower($1)`, [next])).rowCount) throw new ProjectError("bad_input", "newBrands", `There is a main project called ${next} already.`);
        const id = (await c.query<{ id: string }>(`INSERT INTO ${s}.brand (name) VALUES ($1) RETURNING id`, [next])).rows[0]!.id;
        made.set(k, id);
        log.push({ ...entry("brand.created", id, `The owner made the main project ${next}`, { brandId: id, name: next }), targetType: "brand" });
        changed++;
      }
      const project = async (pid: unknown, field: string) => {
        if (typeof pid !== "string" || !UUID.test(pid)) throw new ProjectError("bad_input", field);
        const r = (await c.query<{ id: string; name: string; access: Level; example: boolean }>(`SELECT id, name, access, example FROM ${s}.project WHERE id = $1 FOR UPDATE`, [pid])).rows[0];
        if (!r) throw new ProjectError("bad_input", field);
        return r;
      };
      for (const m of moves) {
        if (!isObj(m) || typeof m.repo !== "string" || !REPO.test(m.repo)) throw new ProjectError("bad_input", "moves");
        const to = await project(m.to, "moves");
        if (to.example) throw new ProjectError("bad_input", "moves", `${to.name} is Weemuu's example project: it takes no repo.`);
        const r = (await c.query<{ id: string; project_id: string; full_name: string }>(`SELECT id, project_id, full_name FROM ${s}.repo WHERE lower(full_name) = lower($1) FOR UPDATE`, [m.repo])).rows[0];
        if (!r) throw new ProjectError("bad_input", "moves");
        if (r.project_id === to.id) continue;
        const from = await project(r.project_id, "moves");
        // Never more than today: a repo doesn't go where the team may do more with it.
        if (!atLeast(from.access, to.access)) throw new ProjectError("would_widen", "moves", `${r.full_name} is at ${cap(from.access)} in ${from.name}, and ${to.name} is at ${cap(to.access)}. Lower ${to.name} first, or raise ${from.name}.`);
        const count = Number((await c.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${s}.repo WHERE project_id = $1`, [to.id])).rows[0]!.n);
        if (count >= MAX_PROJECT_REPOS) throw new ProjectError("bad_input", "moves", `${to.name} has ${MAX_PROJECT_REPOS} repos already.`);
        const pos = Number((await c.query<{ p: string }>(`SELECT coalesce(max(position) + 1, 0)::text AS p FROM ${s}.repo WHERE project_id = $1`, [to.id])).rows[0]!.p);
        await c.query(`UPDATE ${s}.repo SET project_id = $2, position = $3 WHERE id = $1`, [r.id, to.id, pos]);
        log.push(entry("project.repo_moved", to.id, `The owner moved ${r.full_name} from ${from.name} to ${to.name}`, { repo: r.full_name, from: from.id, to: to.id }));
        touched.add(from.id).add(to.id);
        changed++;
      }
      for (const [pid, n] of Object.entries(names)) {
        const p = await project(pid, "names");
        const next = name(n, "names");
        if (next === p.name) continue;
        await c.query(`UPDATE ${s}.project SET name = $2 WHERE id = $1`, [p.id, next]);
        log.push(entry("project.renamed", p.id, `The owner renamed ${p.name} to ${next}`, { projectId: p.id, from: p.name, to: next }));
        changed++;
      }
      for (const [bid, n] of Object.entries(brandNames)) {
        if (!UUID.test(bid)) throw new ProjectError("bad_input", "brandNames");
        const b = (await c.query<{ name: string }>(`SELECT name FROM ${s}.brand WHERE id = $1 FOR UPDATE`, [bid])).rows[0];
        if (!b) throw new ProjectError("bad_input", "brandNames");
        const next = name(n, "brandNames");
        if (next === b.name) continue;
        await c.query(`UPDATE ${s}.brand SET name = $2 WHERE id = $1`, [bid, next]);
        log.push({ ...entry("brand.renamed", bid, `The owner renamed the main project ${b.name} to ${next}`, { brandId: bid, from: b.name, to: next }), targetType: "brand" });
        changed++;
      }
      for (const [pid, given] of Object.entries(brands)) {
        const p = await project(pid, "brands");
        const bid = typeof given === "string" && NEW_BRAND.test(given) ? (made.get(given) ?? "") : given;
        if (bid !== null && (typeof bid !== "string" || !UUID.test(bid) || !(await c.query(`SELECT 1 FROM ${s}.brand WHERE id = $1`, [bid])).rowCount)) throw new ProjectError("bad_input", "brands");
        const r = await c.query(`UPDATE ${s}.project SET brand_id = $2 WHERE id = $1 AND brand_id IS DISTINCT FROM $2`, [p.id, bid]);
        if (!r.rowCount) continue;
        log.push(entry("project.brand", p.id, `The owner put ${p.name} ${bid ? "under another main project" : "in no main project"}`, { projectId: p.id, brandId: bid }));
        changed++;
      }
      // Hide or show again last: after the moves, so a project whose repos just moved out may go.
      for (const [pid, h] of Object.entries(hidden)) {
        if (typeof h !== "boolean") throw new ProjectError("bad_input", "hidden");
        const p = await project(pid, "hidden");
        if (h) {
          const open = Number((await c.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${s}.task WHERE project_id = $1 AND state NOT IN ('done', 'dropped')`, [p.id])).rows[0]!.n);
          const hasRepos = !!(await c.query(`SELECT 1 FROM ${s}.repo WHERE project_id = $1 LIMIT 1`, [p.id])).rowCount;
          const why = whyNotHide({ ...p, open }, hasRepos);
          if (why) throw new ProjectError("bad_input", "hidden", why);
        }
        const r = await c.query(`UPDATE ${s}.project SET hidden_at = ${h ? "now()" : "NULL"} WHERE id = $1 AND (hidden_at IS NULL) = $2`, [p.id, h]);
        if (!r.rowCount) continue;
        log.push(entry(h ? "project.hidden" : "project.shown", p.id, h ? `The owner hid ${p.name}` : `The owner showed ${p.name} again`, { projectId: p.id }));
        changed++;
      }
      if (log.length) await appendInTransaction(c, log);
      return { changed, rescan: [...touched] };
    });
  }

  return {
    /**
     * The only way a project is made. Starts its onboarding; answers at once. `by.setup`: made by
     * Weemuu from a task's setup the owner OK'd in its brief (lean/task-setup.ts), logged so.
     */
    async create(raw: unknown, by?: { setup: string }): Promise<{ projectId: string; onboarding: Onboarding }> {
      if (!isObj(raw)) throw new ProjectError("bad_input", "body");
      const pname = name(raw.name);
      const repos = raw.repos;
      if (!Array.isArray(repos) || !repos.length || repos.length > MAX_PROJECT_REPOS || repos.some((r) => typeof r !== "string" || !REPO.test(r))) throw new ProjectError("bad_input", "repos");
      if (new Set(repos.map((r: string) => r.toLowerCase())).size !== repos.length) throw new ProjectError("bad_input", "repos");
      if (typeof raw.connectionId !== "string" || !UUID.test(raw.connectionId) || !(await d.isGithub(raw.connectionId))) throw new ProjectError("not_github", "connectionId");
      // A repo through another GitHub connection (a token for repos on other accounts): each one
      // a picked repo, each connection GitHub's.
      const via = raw.repoConnections === undefined ? {} : raw.repoConnections;
      if (!isObj(via) || Object.keys(via).length > MAX_PROJECT_REPOS) throw new ProjectError("bad_input", "repoConnections");
      const pickedLower = new Set((repos as string[]).map((r) => r.toLowerCase()));
      for (const [r, cid] of Object.entries(via)) {
        if (!pickedLower.has(r.toLowerCase()) || typeof cid !== "string" || !UUID.test(cid)) throw new ProjectError("bad_input", "repoConnections");
        if (!(await d.isGithub(cid))) throw new ProjectError("not_github", "repoConnections");
      }
      const connOf = (r: string) => (via[r] as string | undefined) ?? (raw.connectionId as string);
      const level = raw.access === undefined ? "read" : raw.access;
      if (!isLevel(level)) throw new ProjectError("bad_input", "access");
      const brandId = raw.brandId === undefined || raw.brandId === null || raw.brandId === "" ? null : raw.brandId;
      if (brandId !== null && (typeof brandId !== "string" || !UUID.test(brandId))) throw new ProjectError("bad_input", "brandId");
      const keepers = isObj(raw.keepers) ? raw.keepers : {};
      const keeperOf = (k: string) => (typeof keepers[k] === "string" && UUID.test(keepers[k] as string) ? (keepers[k] as string) : null);
      const projectId = await tx(async (c) => {
        if (brandId && !(await c.query(`SELECT 1 FROM ${s}.brand WHERE id = $1`, [brandId])).rowCount) throw new ProjectError("bad_input", "brandId");
        const taken = (await c.query<{ full_name: string }>(`SELECT full_name FROM ${s}.repo WHERE lower(full_name) = ANY($1::text[])`, [repos.map((r: string) => r.toLowerCase())])).rows[0];
        if (taken) throw new ProjectError("repo_taken", "repos", `${taken.full_name} is in another project already.`);
        const key = await freeKey(c, pname);
        const pid = (
          await c.query<{ id: string }>(`INSERT INTO ${s}.project (brand_id, name, key) VALUES ($1, $2, $3) RETURNING id`, [brandId, pname, key])
        ).rows[0]!.id;
        for (const [i, r] of (repos as string[]).entries()) await c.query(`INSERT INTO ${s}.repo (project_id, position, connection_id, full_name) VALUES ($1, $2, $3, $4)`, [pid, i, connOf(r), r]);
        // Left out, a view's keeper is who keeps what it is made of (lean/keeps.ts): designs the
        // brand's design system's keeper, architecture the main repo's. Null or "": no one.
        const kept = async (k: string): Promise<string | null> => {
          if (keepers[k] !== undefined) return keeperOf(k);
          const q = k === "designs" ? (brandId ? await c.query<{ k: string }>(`SELECT keeper_id AS k FROM ${s}.brand WHERE id = $1`, [brandId]) : null) : await c.query<{ k: string }>(`SELECT keeper_id AS k FROM ${s}.repo WHERE project_id = $1 ORDER BY position LIMIT 1`, [pid]);
          return q?.rows[0]?.k ?? null;
        };
        for (const k of ["architecture", "designs"]) {
          const keeper = await kept(k);
          const ok = keeper ? (await c.query(`SELECT 1 FROM ${s}.agent WHERE id = $1 AND stage <> 'gone'`, [keeper])).rowCount : 0;
          await c.query(`INSERT INTO ${s}.view (project_id, kind, keeper_id) VALUES ($1, $2, $3)`, [pid, k, ok ? keeper : null]);
        }
        await c.query(`INSERT INTO ${s}.project_onboarding (project_id) VALUES ($1)`, [pid]);
        await appendInTransaction(c, [
          by
            ? entry("project.created", pid, `Weemuu made the project ${pname} from ${(repos as string[]).join(", ")}, as the owner OK'd in ${by.setup}'s brief`, { projectId: pid, repos, brandId, access: level, setup: by.setup })
            : entry("project.created", pid, `The owner made the project ${pname} from ${(repos as string[]).join(", ")}`, { projectId: pid, repos, brandId, access: level }),
        ]);
        // The owner's press on Create is the level's yes: who and when, logged when it isn't Read.
        await d.access.setLevel(pid, level, { by: "owner", via: "new_project", client: c });
        return pid;
      });
      if (raw.servers !== undefined) await setServers(projectId, raw.servers);
      void start(projectId);
      return { projectId, onboarding: await onboarding(projectId) };
    },
    detail,
    async patch(projectId: string, raw: unknown): Promise<ProjectDetail> {
      const p = await exists(projectId);
      if (!isObj(raw) || !Object.keys(raw).length || Object.keys(raw).some((k) => !["name", "about", "brandId"].includes(k))) throw new ProjectError("bad_input", "body");
      await tx(async (c) => {
        const log: NewEntry[] = [];
        if (raw.name !== undefined) {
          const n = name(raw.name);
          await c.query(`UPDATE ${s}.project SET name = $2 WHERE id = $1`, [projectId, n]);
          if (n !== p.name) log.push(entry("project.renamed", projectId, `The owner renamed ${p.name} to ${n}`, { projectId, from: p.name, to: n }));
        }
        if (raw.about !== undefined) {
          if (raw.about !== null && (typeof raw.about !== "string" || raw.about.length > 300)) throw new ProjectError("bad_input", "about");
          const about = typeof raw.about === "string" && raw.about.trim() ? raw.about.trim() : null;
          await c.query(`UPDATE ${s}.project SET about = $2 WHERE id = $1`, [projectId, about]);
          log.push(entry("project.about", projectId, `The owner said what ${p.name} is`, { projectId, about }));
        }
        if (raw.brandId !== undefined) {
          const b = raw.brandId;
          if (b !== null && (typeof b !== "string" || !UUID.test(b) || !(await c.query(`SELECT 1 FROM ${s}.brand WHERE id = $1`, [b])).rowCount)) throw new ProjectError("bad_input", "brandId");
          await c.query(`UPDATE ${s}.project SET brand_id = $2 WHERE id = $1`, [projectId, b]);
          log.push(entry("project.brand", projectId, `The owner moved ${p.name}`, { projectId, brandId: b }));
        }
        if (log.length) await appendInTransaction(c, log);
      });
      return detail(projectId);
    },
    /** PUT /api/projects/:id/access: the owner's level. Raising it to Read or more picks onboarding up. */
    async setAccess(projectId: string, raw: unknown): Promise<AccessState> {
      await exists(projectId);
      if (!isObj(raw) || !isLevel(raw.level)) throw new ProjectError("bad_input", "level");
      try {
        const r = await d.access.setLevel(projectId, raw.level, { by: "owner", via: "project" });
        if (!atLeast(r.from, "read") && atLeast(r.level, "read")) void start(projectId);
      } catch (e) {
        if (e instanceof AccessError) throw new ProjectError(e.code === "not_found" ? "not_found" : "bad_input", "level");
        throw e;
      }
      return (await d.access.get(projectId))!;
    },
    onboarding,
    async retry(projectId: string): Promise<Onboarding> {
      await exists(projectId);
      const st = (await stored(projectId)) ?? {};
      for (const k of ["clone", "scan"] as const) if (st[k]?.state === "failed") await setStep(projectId, k, "todo", null);
      if (!(await stored(projectId))) await pool.query(`INSERT INTO ${s}.project_onboarding (project_id) VALUES ($1) ON CONFLICT DO NOTHING`, [projectId]);
      void start(projectId);
      return onboarding(projectId);
    },
    sweep,
    /** Waits for a running onboarding (tests). */
    settled: (projectId: string) => running.get(projectId) ?? Promise.resolve(),
    servers,
    setServers,
    organise,
    saveOrganise,
  };
}

export type LeanProjects = ReturnType<typeof createLeanProjects>;
