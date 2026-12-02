// The one-time import of an install from before the lean schema (Part 9, the cut-over): it reads
// the old crew tables (settings.instance, hire, faces and hands, brands, projects and repos,
// connections and their roles, notes and lessons, work names, plans and work items, chats) and
// the old Paperclip database (agents, runs, issues, the company), and writes the lean schema.
//
// Rules:
//   - Read everything first into a plan; write only after, in one transaction, with one task-log
//     line (action import.old_install). A dry run builds the same plan and writes nothing.
//   - Once only: it refuses when that line exists, or when the lean schema already has a Weemuu,
//     a project, a task, a thread or a connection (the install is in use; nothing is merged).
//   - Never more than before: an imported Weemuu keeps its sandbox on (every run was sandboxed
//     before) and its mode is manual (asks before anything outward); a project's level is what the
//     owner had given (no read yes: Off; read yes: Read; a repo opened for work: Work; its merge
//     switch on: Ship).
//   - Ids that other rows point at are kept: a Weemuu keeps its Paperclip id, a connection its id.
//   - What has no place in the lean schema is skipped, counted, with the reason. The old tables
//     and the Paperclip database are never written or dropped.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { leanSchema } from "../runs/schema.ts";
import { appendInTransaction } from "../tasklog/store.ts";

export const IMPORT_ACTION = "import.old_install";
const SOURCE_ID = "import:old-install";

export interface PaperclipSource {
  pool: pg.Pool;
  /** The schema Paperclip's tables are in: "public" in a real Paperclip database. */
  schema?: string;
}

export interface ImportReport {
  dryRun: boolean;
  /** Rows written (or, in a dry run, that would be), per lean table. */
  counts: Record<string, number>;
  /** What was left out, and why. */
  skipped: { what: string; n: number; why: string }[];
  /** Plain notes on what changed on the way (truncated texts, defaults chosen). */
  notes: string[];
}

export class ImportError extends Error {
  readonly code: "already_imported" | "lean_in_use" | "no_old_install" | "no_lean_schema";
  constructor(code: ImportError["code"], message: string) {
    super(message);
    this.name = "ImportError";
    this.code = code;
  }
}

type Row = Record<string, unknown>;
type Plan = Record<string, Row[]>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const KEY = /^[A-Z][A-Z0-9]{1,5}$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._[\]-]{0,99}$/;
const COLOURS = ["#2E4FA3", "#8E3A86", "#3B6E80", "#6A4CB0", "#5D6478", "#7E5C3A", "#A0522D", "#4F6B2E"];
const EARS = ["tuft", "long", "nub", "flop"];
/** The order lean tables are written in (foreign keys first). */
const TABLES = ["owner", "brand", "project", "connection", "repo", "project_server", "grant", "agent", "memory_note", "lesson", "run", "task", "chat", "chat_member", "message"] as const;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : typeof v === "string" && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null);
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});

async function exists(q: pg.Pool, schema: string, table: string): Promise<boolean> {
  const r = await q.query("SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2", [schema, table]);
  return (r.rowCount ?? 0) > 0;
}

/**
 * Reads the old install and, unless `dryRun`, writes the lean schema. `crew` is Weemuu's database
 * (old tables in its current schema, the lean schema beside it); `paperclip` the old Paperclip
 * database, or null when there is none (its parts are then skipped and said so).
 */
export async function importOldInstall(o: { crew: pg.Pool; paperclip: PaperclipSource | null; dryRun: boolean; now?: () => Date }): Promise<ImportReport> {
  const now = o.now ?? (() => new Date());
  const { crew } = o;
  const s = await leanSchema(crew);
  const home = (await crew.query<{ s: string }>("SELECT current_schema() AS s")).rows[0]!.s;
  const report: ImportReport = { dryRun: o.dryRun, counts: {}, skipped: [], notes: [] };
  const skip = (what: string, n: number, why: string) => {
    if (n > 0) report.skipped.push({ what, n, why });
  };

  // ---- once only ------------------------------------------------------------------------------
  if (!(await exists(crew, s.replaceAll('"', ""), "agent"))) throw new ImportError("no_lean_schema", "The lean schema isn't here yet: start the updated crew-server once (it runs the migrations), then import.");
  if ((await crew.query("SELECT 1 FROM audit_event WHERE action = $1", [IMPORT_ACTION])).rowCount) {
    throw new ImportError("already_imported", "This install was imported already (the task log has import.old_install).");
  }
  // Weemuu's example project (lean/example.ts, made at the claim) and its task and thread don't count.
  const notExample: Record<string, string> = {
    project: "WHERE NOT example",
    task: `WHERE project_id IS NULL OR project_id NOT IN (SELECT id FROM ${s}.project WHERE example)`,
    chat: `WHERE project_id IS NULL OR project_id NOT IN (SELECT id FROM ${s}.project WHERE example)`,
  };
  for (const t of ["agent", "project", "task", "chat", "connection"]) {
    if ((await crew.query(`SELECT 1 FROM ${s}.${t} ${notExample[t] ?? ""} LIMIT 1`)).rowCount) throw new ImportError("lean_in_use", `The lean schema has rows in ${t} already: this install is in use, so nothing is imported.`);
  }
  if (!(await exists(crew, home, "settings"))) throw new ImportError("no_old_install", "No old tables here (settings is missing).");

  const plan: Plan = Object.fromEntries(TABLES.map((t) => [t, []]));
  const q = async <T extends Row>(sql: string, params: unknown[] = []) => (await crew.query<T>(sql, params)).rows;

  // ---- the owner (settings.instance) -----------------------------------------------------------
  const instance = obj((await q<{ value: unknown }>("SELECT value FROM settings WHERE key = 'instance'"))[0]?.value);
  const companyId = str(instance.companyId);
  const STEP_OF: Record<string, string> = { claim: "account", company: "name", address: "address", you: "you", claude: "claude", github: "github", servers: "servers", telegram: "telegram" };
  const onboarding: Row = {};
  for (const [k, v] of Object.entries(obj(instance.setupProgress))) {
    const at = str(obj(v).doneAt);
    if (STEP_OF[k] && at) onboarding[STEP_OF[k]!] = str(obj(v).value) ? { doneAt: at, value: str(obj(v).value) } : { doneAt: at };
  }
  const pc = o.paperclip;
  const pcs = pc?.schema ?? "public";
  const pq = async <T extends Row>(sql: string, params: unknown[] = []) => (pc ? (await pc.pool.query<T>(sql.replaceAll("pc.", `"${pcs}".`), params)).rows : []);
  const company = pc && companyId ? (await pq<{ name: string; description: string | null }>("SELECT name, description FROM pc.companies WHERE id::text = $1", [companyId]))[0] : undefined;
  const leanOwner = (await q<{ password_hash: string | null }>(`SELECT password_hash FROM ${s}.owner`))[0];
  if (leanOwner?.password_hash) report.skipped.push({ what: "settings.instance (the owner)", n: 1, why: "the lean owner has a password already (claimed after the update); it is kept" });
  else if (str(instance.ownerName) || str(instance.ownerPasswordHash) || company) {
    plan.owner!.push({
      name: str(instance.ownerName) ? cut(str(instance.ownerName)!, 200) : null,
      role: str(instance.ownerRole) ? cut(str(instance.ownerRole)!, 200) : null,
      password_hash: str(instance.ownerPasswordHash),
      public_url: str(instance.publicUrl),
      onboarding: JSON.stringify(onboarding),
      team_name: company?.name ? cut(company.name, 100) : null,
      team_about: company?.description ? cut(company.description, 2000) : null,
    });
  }
  if (!pc) report.notes.push("No Paperclip database was given: Weemuus, runs and Paperclip's tasks are not imported.");
  else if (!companyId) report.notes.push("settings.instance names no company: Paperclip's rows are not imported.");

  // ---- brands and projects ---------------------------------------------------------------------
  const ofCompany = companyId ? " WHERE company_id = $1" : "";
  const companyArg = companyId ? [companyId] : [];
  const brands = await q<{ id: string; name: string; shared: string | null; created_at: Date }>(`SELECT id, name, shared, created_at FROM brand${ofCompany} ORDER BY created_at`, companyArg);
  const brandIds = new Map<string, string>();
  // The old default Weemuu brand and project (spaces/defaults.ts): the example is here already, so not a second.
  const hasExample = !!(await crew.query(`SELECT 1 FROM ${s}.project WHERE example`)).rowCount;
  const oldDefault = (id: string) => hasExample && id === "weemuu";
  if (hasExample && (brands.some((b) => oldDefault(b.id)))) report.notes.push("Weemuu's own project and brand from the old install are left out: this install has Weemuu's example project already.");
  for (const b of brands) {
    if (oldDefault(b.id)) continue;
    const id = randomUUID();
    brandIds.set(b.id, id);
    plan.brand!.push({ id, name: cut(b.name, 100), shared: b.shared ? cut(b.shared, 2000) : null, created_at: b.created_at });
  }
  const projects = await q<{ id: string; brand_id: string | null; name: string; about: string | null; key: string | null; read_allowed_at: Date | null; paperclip_project_id: string | null; created_at: Date }>(
    `SELECT id, brand_id, name, about, key, read_allowed_at, paperclip_project_id, created_at FROM project${ofCompany} ORDER BY created_at`,
    companyArg,
  );
  const repos = await q<{ project_id: string; position: number; connection_id: string | null; repo: string; default_branch: string | null; dir: string | null; cloned_at: Date | null }>(
    `SELECT project_id, position, connection_id, repo, default_branch, dir, cloned_at FROM project_repo${ofCompany} ORDER BY project_id, position`,
    companyArg,
  );
  const repoYes = new Map<string, { work: boolean; merge: boolean; noCi: Date | null }>();
  for (const r of await q<{ repo: string; work_allowed_at: Date | null; merge_allowed_at: Date | null; no_ci_at: Date | null }>("SELECT repo, work_allowed_at, merge_allowed_at, no_ci_at FROM connection_repo")) {
    const k = r.repo.toLowerCase();
    const was = repoYes.get(k) ?? { work: false, merge: false, noCi: null };
    repoYes.set(k, { work: was.work || !!r.work_allowed_at, merge: was.merge || !!r.merge_allowed_at, noCi: was.noCi ?? r.no_ci_at });
  }
  const projectIds = new Map<string, string>();
  const projectByPaperclip = new Map<string, string>();
  const keyOf = new Map<string, string>();
  // Keys taken already (the example's): never a second.
  const keys = new Set<string>((await crew.query<{ key: string }>(`SELECT key FROM ${s}.project WHERE key IS NOT NULL`)).rows.map((r) => r.key));
  for (const p of projects) {
    if (oldDefault(p.id)) continue;
    const id = randomUUID();
    projectIds.set(p.id, id);
    if (p.paperclip_project_id) projectByPaperclip.set(p.paperclip_project_id, id);
    const mine = repos.filter((r) => r.project_id === p.id).map((r) => repoYes.get(r.repo.toLowerCase()));
    const access = !p.read_allowed_at ? "off" : mine.some((y) => y?.merge) ? "ship" : mine.some((y) => y?.work) ? "work" : "read";
    const key = p.key && KEY.test(p.key) && !keys.has(p.key) ? p.key : null;
    if (key) {
      keys.add(key);
      keyOf.set(id, key);
    }
    plan.project!.push({
      id,
      brand_id: p.brand_id ? (brandIds.get(p.brand_id) ?? null) : null,
      name: cut(p.name, 100),
      key,
      about: p.about ? cut(p.about, 300) : null,
      access,
      access_at: access === "read" ? null : (p.read_allowed_at ?? now()),
      access_by: access === "read" ? null : "owner",
      created_at: p.created_at,
    });
  }
  if (projects.some((p) => !p.read_allowed_at)) report.notes.push("Projects the team couldn't read are Off; turn them to Read on the project's page.");

  // ---- connections, their roles and repos ------------------------------------------------------
  const conns = await q<{ id: string; kind: string; provider: string; label: string; config: Row; sealed: string; status: string; status_reason: string | null; tested_at: Date | null; last_used_at: Date | null; created_at: Date; updated_at: Date; secret_hint: string | null }>(
    "SELECT id, kind, provider, label, config, sealed, status, status_reason, tested_at, last_used_at, created_at, updated_at, secret_hint FROM connection ORDER BY created_at",
  );
  const connRepos = new Map<string, string[]>();
  for (const r of await q<{ connection_id: string; repo: string }>("SELECT connection_id, repo FROM connection_repo ORDER BY added_at")) connRepos.set(r.connection_id, [...(connRepos.get(r.connection_id) ?? []), r.repo.toLowerCase()]);
  const connIds = new Set<string>();
  for (const c of conns) {
    const kind = c.kind === "github" ? (c.provider === "github_app" ? "github_app" : "github_token") : c.kind;
    const config = { ...obj(c.config), ...(connRepos.has(c.id) ? { repos: connRepos.get(c.id) } : {}) };
    connIds.add(c.id);
    plan.connection!.push({
      id: c.id,
      kind,
      provider: c.provider,
      label: cut(c.label, 80),
      // Sealed for "<id>:<page kind>" before and after: the same vault key opens it.
      sealed_secret: c.sealed,
      hint: c.secret_hint ? c.secret_hint.slice(0, 8) : null,
      config: JSON.stringify(config),
      status: c.status,
      status_reason: c.status_reason ? cut(c.status_reason, 200) : null,
      tested_at: c.tested_at,
      last_used_at: c.last_used_at,
      created_at: c.created_at,
      updated_at: c.updated_at,
    });
  }
  const roleGrants = await q<{ connection_id: string; role: string; level: string; granted_at: Date }>("SELECT connection_id, role, level, granted_at FROM connection_role");
  let serverRoles = 0;
  for (const g of roleGrants) {
    const c = plan.connection!.find((x) => x.id === g.connection_id);
    if (!c) continue;
    if (c.kind === "server") {
      serverRoles++;
      continue;
    }
    const level = g.level === "write" && c.kind === "github_app" ? "write" : "read";
    plan.grant!.push({ connection_id: g.connection_id, role: g.role, level, granted_at: g.granted_at });
  }
  skip("connection_role on servers", serverRoles, "a server is granted per Weemuu now (Connections › the server › who may write); every Weemuu reads every server");
  if (await exists(crew, home, "telegram_bot")) skip("telegram_bot", (await q("SELECT 1 FROM telegram_bot")).length, "Telegram is a connection now: pair it again on Connections");
  skip("connection_spend", (await q("SELECT 1 FROM connection_spend")).length, "spend is recorded from here on; there are no budgets");

  for (const r of repos) {
    const pid = projectIds.get(r.project_id);
    if (!pid || !REPO.test(r.repo) || r.position < 0 || r.position > 4) continue;
    plan.repo!.push({
      project_id: pid,
      position: r.position,
      connection_id: r.connection_id && connIds.has(r.connection_id) ? r.connection_id : null,
      full_name: r.repo,
      default_branch: r.default_branch,
      dir: r.dir,
      cloned_at: r.cloned_at,
      no_ci_at: repoYes.get(r.repo.toLowerCase())?.noCi ?? null,
    });
  }
  skip("project_repo", repos.length - plan.repo!.length, "its project is gone, the repo name isn't owner/name, or past the fifth repo");
  const servers = await q<{ project_id: string; connection_id: string; checks: boolean | null; deploy_dirs: unknown; added_at: Date }>("SELECT project_id, connection_id, checks, deploy_dirs, added_at FROM project_server");
  for (const p of servers) {
    const pid = projectIds.get(p.project_id);
    if (!pid || !connIds.has(p.connection_id)) continue;
    plan.project_server!.push({ project_id: pid, server_id: p.connection_id, checks: p.checks ?? true, deploy_dirs: JSON.stringify(Array.isArray(p.deploy_dirs) ? p.deploy_dirs : []), added_at: p.added_at });
  }

  // ---- Weemuus (Paperclip's agents, with the hire, face and hand Weemuu kept) -------------------
  const hires = await q<{ agent_id: string | null; role_id: string; name: string; personality: string; model: string | null; stage: string; updated_at: Date; created_at: Date }>(
    "SELECT agent_id, role_id, name, personality, model, stage, updated_at, created_at FROM hire" + (companyId ? " WHERE company_id = $1" : ""),
    companyId ? [companyId] : [],
  );
  const faces = new Map((await q<{ agent_id: string; colour: string; ears: string }>("SELECT agent_id, colour, ears FROM agent_face")).map((f) => [f.agent_id, f]));
  const hands = new Map((await q<{ agent_id: string; informal: number; bounce: number }>("SELECT agent_id, informal, bounce FROM agent_hand")).map((h) => [h.agent_id, h]));
  const agents = companyId
    ? await pq<{ id: string; name: string; role: string; status: string; adapter_config: unknown; pause_reason: string | null; paused_at: Date | null; created_at: Date; updated_at: Date }>(
        "SELECT id::text, name, role, status, adapter_config, pause_reason, paused_at, created_at, updated_at FROM pc.agents WHERE company_id::text = $1 ORDER BY created_at",
        [companyId],
      )
    : [];
  const agentIds = new Set<string>();
  const nameOf = new Map<string, string>();
  for (const a of agents) {
    const h = hires.find((x) => x.agent_id === a.id);
    if (h?.stage === "creating") continue;
    const gone = h?.stage === "let_go" || a.status === "terminated";
    const model = str(h?.model) ?? str(obj(a.adapter_config).model);
    const face = faces.get(a.id);
    const hand = hands.get(a.id);
    agentIds.add(a.id);
    nameOf.set(a.id, cut(h?.name ?? a.name, 100));
    plan.agent!.push({
      id: a.id,
      role: cut(h?.role_id ?? a.role.toLowerCase(), 100),
      name: cut(h?.name ?? a.name, 100),
      personality: cut(h?.personality ?? "", 4000),
      mode: "manual",
      model: model && MODEL.test(model) ? model : null,
      face: face && COLOURS.includes(face.colour.toUpperCase()) && EARS.includes(face.ears) ? JSON.stringify({ colour: face.colour.toUpperCase(), ears: face.ears }) : null,
      hand: hand ? JSON.stringify({ informal: hand.informal, bounce: hand.bounce }) : null,
      stage: gone ? "gone" : h?.stage === "trial" ? "trial" : h?.stage === "live" || !h ? "live" : "hired",
      paused_by: !gone && a.paused_at ? "owner" : null,
      paused_reason: !gone && a.paused_at ? cut(a.pause_reason ?? "Paused before the move to the lean schema", 2000) : null,
      paused_at: !gone && a.paused_at ? a.paused_at : null,
      created_at: h?.created_at ?? a.created_at,
      left_at: gone ? (h?.updated_at ?? a.updated_at) : null,
      sandbox: true,
    });
  }
  skip("hire (still being made)", hires.filter((h) => h.stage === "creating").length, "it never became a Weemuu");
  skip("hire without a Paperclip agent", hires.filter((h) => h.stage !== "creating" && (!h.agent_id || !agentIds.has(h.agent_id))).length, "nothing to keep without its agent");
  if (plan.agent!.length) report.notes.push("Every imported Weemuu keeps its sandbox on and is in Manual mode, as careful as before; change either on its page.");
  skip("agent_freedom", (await q("SELECT 1 FROM agent_freedom")).length, "freedom is the Weemuu's mode now; every imported Weemuu starts in Manual");

  // ---- notes and lessons (memory_note) ---------------------------------------------------------
  const notes = await q<{ scope: string; scope_id: string; text: string; by_type: string; at: Date; state: string | null; status: string | null; why: string | null; activated_at: Date | null; retired_at: Date | null }>(
    "SELECT scope, scope_id, text, by_type, at, state, status, why, activated_at, retired_at FROM memory_note WHERE removed_at IS NULL ORDER BY at",
  );
  let cutNotes = 0;
  let notesLeft = 0;
  for (const n of notes) {
    if (n.status) {
      // A lesson: proposed, active or retired keep their state; sent back and dropped were declined.
      const state = n.status === "active" ? "active" : n.status === "retired" ? "retired" : n.status === "proposed" ? "proposed" : "declined";
      const projectId = n.scope === "project" ? (projectIds.get(n.scope_id) ?? null) : null;
      if (n.scope === "project" && !projectId) {
        notesLeft++;
        continue;
      }
      if (n.text.length > 300) cutNotes++;
      plan.lesson!.push({
        text: cut(n.text, 300),
        why: cut(n.why ?? "", 600),
        project_id: projectId,
        state,
        created_at: n.at,
        activated_at: state === "active" || state === "retired" ? (n.activated_at ?? n.at) : null,
        retired_at: state === "retired" ? (n.retired_at ?? n.at) : null,
      });
    } else if (n.scope === "agent" && agentIds.has(n.scope_id) && n.state !== "removed") {
      if (n.text.length > 300) cutNotes++;
      plan.memory_note!.push({ agent_id: n.scope_id, text: cut(n.text, 300), by: n.by_type === "lead" ? "lead" : "owner", at: n.at });
    } else notesLeft++;
  }
  skip("memory_note", notesLeft, "a project's or the team's note has no place (notes are per Weemuu now), or its Weemuu wasn't imported");
  if (cutNotes) report.notes.push(`${cutNotes} note(s) or lesson(s) were longer than 300 characters and were cut with "…".`);

  // ---- runs (Paperclip heartbeat_runs) --------------------------------------------------------
  const RUN_STATUS: Record<string, string> = { succeeded: "done", completed: "done", done: "done", failed: "failed", error: "failed", timed_out: "failed", cancelled: "stopped", canceled: "stopped" };
  const runs = companyId
    ? await pq<{ id: string; agent_id: string; status: string; started_at: Date | null; finished_at: Date | null; created_at: Date; usage_json: unknown; result_json: unknown; session_id_after: string | null; exit_code: number | null; error: string | null }>(
        "SELECT id::text, agent_id::text, status, started_at, finished_at, created_at, usage_json, result_json, session_id_after, exit_code, error FROM pc.heartbeat_runs WHERE company_id::text = $1 ORDER BY created_at",
        [companyId],
      )
    : [];
  let runsLeft = 0;
  for (const r of runs) {
    if (!agentIds.has(r.agent_id)) {
      runsLeft++;
      continue;
    }
    const usage = obj(r.usage_json);
    const result = obj(r.result_json);
    const cost = [usage.costUsd, usage.cost_usd, usage.total_cost_usd, result.costUsd, result.cost_usd, result.total_cost_usd].map(num).find((x) => x !== null) ?? null;
    const started = r.started_at ?? r.created_at;
    const ended = r.finished_at ?? started;
    plan.run!.push({
      id: UUID.test(r.id) ? r.id : randomUUID(),
      agent_id: r.agent_id,
      kind: "task",
      status: RUN_STATUS[r.status] ?? "lost",
      started_at: started,
      ended_at: ended,
      exit_reason: cut(`paperclip: ${r.status}${r.error ? `, ${r.error}` : ""}`, 500),
      cost_usd: cost,
      cost_known: cost !== null,
      tokens_in: num(usage.inputTokens) ?? num(usage.input_tokens),
      tokens_out: num(usage.outputTokens) ?? num(usage.output_tokens),
      duration_ms: r.finished_at && r.started_at ? Math.max(0, r.finished_at.getTime() - r.started_at.getTime()) : null,
      session_id: r.session_id_after,
    });
  }
  skip("heartbeat_runs", runsLeft, "its agent wasn't imported");
  skip("heartbeat_runs logs", plan.run!.length, "a run's log stays in the old Paperclip store; its cost, time and session are kept");

  // ---- tasks: one per work name (PHO-12), its work item, plan or Paperclip issue ---------------
  const names = await q<{ key: string; number: number; plan_id: string | null; issue_id: string | null; work_item_id: string | null; created_at: Date }>(
    "SELECT key, number, plan_id, issue_id, work_item_id, created_at FROM work_name" + (companyId ? " WHERE company_id = $1" : "") + " ORDER BY created_at",
    companyId ? [companyId] : [],
  );
  const items = new Map((await q<{ id: string; project_id: string; lead_agent_id: string | null; title: string; result: string | null; why: string | null; phase: string; origin: string; created_at: Date; updated_at: Date }>(
    "SELECT id, project_id, lead_agent_id, title, result, why, phase, origin, created_at, updated_at FROM work_item",
  )).map((w) => [w.id, w]));
  const plans = new Map((await q<{ id: string; project_id: string | null; lead_agent_id: string | null; goal: string; status: string; purpose: string | null; created_at: Date; updated_at: Date }>(
    "SELECT id, project_id, lead_agent_id, goal, status, purpose, created_at, updated_at FROM plan",
  )).map((p) => [p.id, p]));
  const issues = companyId
    ? new Map((await pq<{ id: string; project_id: string | null; title: string; description: string | null; status: string; assignee_agent_id: string | null; created_by_agent_id: string | null; created_at: Date; updated_at: Date; completed_at: Date | null; cancelled_at: Date | null }>(
        "SELECT id::text, project_id::text, title, description, status, assignee_agent_id::text, created_by_agent_id::text, created_at, updated_at, completed_at, cancelled_at FROM pc.issues WHERE company_id::text = $1",
        [companyId],
      )).map((i) => [i.id, i]))
    : new Map();
  const goals = new Map((await q<{ issue_id: string; goal: string | null }>("SELECT issue_id, goal FROM task_contract")).map((t) => [t.issue_id, t.goal]));
  const PHASE: Record<string, string> = { brief: "todo", design: "todo", review: "todo", plan: "todo", build: "doing", retro: "doing", verify: "review", use: "review", ship: "review", done: "done", dropped: "dropped" };
  const PLAN: Record<string, string> = { proposed: "todo", approved: "doing", done: "done", dropped: "dropped" };
  const ISSUE: Record<string, string> = { backlog: "todo", todo: "todo", in_progress: "doing", in_review: "review", blocked: "doing", done: "done", cancelled: "dropped" };
  const refs = new Set<string>();
  const why = new Map<string, number>();
  const left = (reason: string) => why.set(reason, (why.get(reason) ?? 0) + 1);
  for (const n of names) {
    const w = n.work_item_id ? items.get(n.work_item_id) : undefined;
    const p = n.plan_id ? plans.get(n.plan_id) : undefined;
    const i = n.issue_id ? issues.get(n.issue_id) : undefined;
    if (!w && !p && !i) {
      left(n.issue_id && !pc ? "its Paperclip issue (no Paperclip database given)" : "the work it named is gone");
      continue;
    }
    if (p?.purpose === "view_refresh") {
      left("a view refresh, not a task");
      continue;
    }
    const projectId = w ? projectIds.get(w.project_id) : p?.project_id ? projectIds.get(p.project_id) : i?.project_id ? projectByPaperclip.get(i.project_id) : undefined;
    if (!projectId) {
      left("no project (crew-sandbox work); a lean task is in a project, or a trial");
      continue;
    }
    const key = keyOf.get(projectId);
    if (!key || key !== n.key) {
      left("its name's key isn't its project's key");
      continue;
    }
    const ref = `${n.key}-${n.number}`;
    if (refs.has(ref) || n.number < 1 || n.number > 999999) {
      left("a second name for the same number");
      continue;
    }
    refs.add(ref);
    const state = w ? PHASE[w.phase]! : p ? (PLAN[p.status] ?? "todo") : (ISSUE[i!.status] ?? "todo");
    const agent = w?.lead_agent_id ?? p?.lead_agent_id ?? i?.assignee_agent_id ?? null;
    const updated = w?.updated_at ?? p?.updated_at ?? i?.completed_at ?? i?.cancelled_at ?? i?.updated_at ?? n.created_at;
    const title = w?.title ?? (p ? p.goal.split("\n")[0]! : i!.title);
    const goal = w ? [w.result, w.why].filter(Boolean).join("\n\n") : p ? p.goal : (goals.get(i!.id) ?? i!.description ?? "");
    plan.task!.push({
      ref,
      project_id: projectId,
      n: n.number,
      title: cut(title || ref, 200),
      goal: cut(goal ?? "", 4000),
      agent_id: agent && agentIds.has(agent) ? agent : null,
      state,
      created_by: w ? (w.origin === "lead" ? "agent" : "owner") : i?.created_by_agent_id ? "agent" : "owner",
      created_at: w?.created_at ?? p?.created_at ?? i?.created_at ?? n.created_at,
      updated_at: updated,
      ended_at: state === "done" || state === "dropped" ? updated : null,
    });
  }
  for (const [reason, n] of why) skip("work_name (a task's name)", n, reason);

  // ---- chats: one thread per Weemuu and one per project ---------------------------------------
  const msgs = await q<{ agent_id: string | null; project_id: string | null; sender: string; text: string; speaker: string | null; created_at: Date }>(
    "SELECT agent_id, project_id, sender, text, speaker, created_at FROM chat_message" + (companyId ? " WHERE company_id = $1" : "") + " ORDER BY created_at",
    companyId ? [companyId] : [],
  );
  const threads = new Map<string, { id: string; project: string | null; agent: string | null; title: string; first: Date; last: Date }>();
  let msgsLeft = 0;
  const lead = plan.agent!.find((a) => a.role === "tech_lead" && a.stage !== "gone")?.id as string | undefined;
  for (const m of msgs) {
    const projectId = m.project_id ? projectIds.get(m.project_id) : null;
    if (m.project_id && !projectId) {
      msgsLeft++;
      continue;
    }
    const agent = projectId ? (m.agent_id && agentIds.has(m.agent_id) ? m.agent_id : (lead ?? null)) : m.agent_id;
    if (!agent || !agentIds.has(agent)) {
      msgsLeft++;
      continue;
    }
    const body = (m.text ?? "").trim();
    if (!body) {
      msgsLeft++;
      continue;
    }
    const k = projectId ? `p:${projectId}` : `a:${agent}`;
    let t = threads.get(k);
    if (!t) {
      const pname = projectId ? (plan.project!.find((p) => p.id === projectId)!.name as string) : null;
      t = { id: randomUUID(), project: projectId ?? null, agent: agent ?? null, title: cut(pname ? `${pname} with the Tech Lead` : `Chat with ${nameOf.get(agent!)}`, 120), first: m.created_at, last: m.created_at };
      threads.set(k, t);
    }
    t.last = m.created_at;
    const speaker = m.sender === "agent" ? (m.speaker && agentIds.has(m.speaker) ? m.speaker : agent) : null;
    if (m.sender === "agent" && !speaker) {
      msgsLeft++;
      continue;
    }
    plan.message!.push({ chat_id: t.id, author: m.sender === "agent" ? "agent" : m.sender === "weemuu" ? "weemuu" : "owner", agent_id: m.sender === "agent" ? speaker : null, kind: "text", body: cut(body, 20000), created_at: m.created_at });
  }
  for (const t of threads.values()) {
    plan.chat!.push({ id: t.id, title: t.title, titled: true, project_id: t.project, created_at: t.first, last_activity_at: t.last, seen_at: t.last });
    if (t.agent) plan.chat_member!.push({ chat_id: t.id, agent_id: t.agent, position: 0, added_at: t.first });
  }
  skip("chat_message", msgsLeft, "empty, or its Weemuu or project wasn't imported");
  if (threads.size) report.notes.push("Old chats are one thread per Weemuu and one per project; a new turn starts a fresh Claude session with the thread as its context.");

  // ---- what is left out on purpose --------------------------------------------------------------
  const count = async (t: string, where = "") => ((await exists(crew, home, t)) ? (await q<{ n: number }>(`SELECT count(*)::int AS n FROM ${t} ${where}`))[0]!.n : 0);
  skip("inbox_item (open asks)", await count("inbox_item", "WHERE status = 'waiting'"), "an old ask waits on an old run that no longer exists: answer it before the import, or ask again");
  skip("inbox_item (answered)", await count("inbox_item", "WHERE status <> 'waiting'"), "history: it stays in the old table");
  if (pc && companyId) skip("approvals", (await pq<{ n: number }>("SELECT count(*)::int AS n FROM pc.approvals WHERE company_id::text = $1", [companyId]))[0]?.n ?? 0, "Paperclip's copies of Weemuu's asks (the old mirror)");
  skip("project_member", await count("project_member"), "who keeps a view is set again on Made of");
  skip("view_item (design library and views)", await count("view_item"), "Made of reads them again from the repos (Read again)");
  skip("watchdog_rule", await count("watchdog_rule"), "the watchdog's rules are fixed in code now");
  skip("server_check", await count("server_check"), "checks run again from the Servers page");
  skip("task_contract (Paperclip tasks without a name)", Math.max(0, (await count("task_contract")) - names.filter((n) => n.issue_id).length), "only named work becomes a task");
  report.notes.push("Members: an old install has only its owner; invited people join through weemuu.com after the import.");

  for (const t of TABLES) report.counts[t] = plan[t]!.length;
  if (o.dryRun) return report;

  // ---- write, in one transaction --------------------------------------------------------------
  const c = await crew.connect();
  try {
    await c.query("BEGIN");
    for (const t of TABLES) {
      for (const row of plan[t]!) {
        const cols = Object.keys(row);
        const target = t === "grant" ? `${s}."grant"` : `${s}.${t}`;
        // The owner's row may be there already (the lean server made it before a claim): fill it.
        const upsert = t === "owner" ? ` ON CONFLICT (id) DO UPDATE SET ${cols.map((x) => `${x} = coalesce(EXCLUDED.${x}, cur.${x})`).join(", ")}` : "";
        await c.query(`INSERT INTO ${target} AS cur (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})${upsert}`, cols.map((k) => row[k]));
      }
    }
    await appendInTransaction(c, [
      {
        at: now().toISOString(),
        actorType: "system",
        actorId: null,
        agentId: null,
        runId: null,
        taskId: null,
        action: IMPORT_ACTION,
        targetType: "install",
        targetId: companyId,
        summary: `Imported the old install into the lean schema: ${TABLES.filter((t) => report.counts[t]).map((t) => `${report.counts[t]} ${t}`).join(", ") || "nothing"}`,
        details: { counts: report.counts, skipped: report.skipped },
        decision: null,
        source: "crew",
        sourceId: SOURCE_ID,
      },
    ]);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
  return report;
}

/** The report as lines for a terminal. */
export function reportLines(r: ImportReport): string[] {
  const out = [r.dryRun ? "Dry run: nothing was written. This is what the import would do." : "Imported."];
  out.push("", "Rows per lean table:");
  for (const [t, n] of Object.entries(r.counts)) out.push(`  ${t.padEnd(16)} ${n}`);
  if (r.skipped.length) {
    out.push("", "Skipped:");
    for (const x of r.skipped) out.push(`  ${x.what}: ${x.n} (${x.why})`);
  }
  if (r.notes.length) out.push("", "Notes:", ...r.notes.map((n) => `  - ${n}`));
  return out;
}
