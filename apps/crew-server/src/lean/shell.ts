// Part 1 (lean spec §3 "Shell, home"): what every page's nav and
// Home read, in one request each, from the lean tables only (088 agent and run, 089 brand,
// project and item). Thin SQL; the words stay in the web app (nav-view.ts, all-view.ts).
// No old tables: what isn't lean yet (watchdog rules, setup's state, readiness)
// comes in as functions from main.ts, and is left out when they aren't given.
import { isBob } from "./bob.ts";
import type pg from "pg";
import { checkLook } from "../look/look.ts";
import { roleById } from "../roles.ts";
import type { CoffeeToday } from "./coffee.ts";
import type { HomeWeather } from "./coffee-weather.ts";

export type ProjectState = "needs" | "moving" | "resting";
export type MemberStatus = "waiting" | "working" | "asleep";

export interface ShellProject {
  id: string;
  name: string;
  /** needs: a card waits for the owner; moving: a Weemuu has a run open there; resting: neither. */
  state: ProjectState;
  /** The runs open there (run.status 'running', through task.project_id or chat.project_id), oldest first. */
  working: { agentId: string; since: string }[];
  /** Its open and undone items (Needs you's cards). */
  waiting: number;
  /**
   * When anything last happened there: a run started or ended, a message in one of its chats,
   * a task changed, a card opened or answered; its making counts too, so a new project isn't
   * quiet. The web's nav-view.ts turns it into recent, earlier or quiet.
   */
  lastActiveAt: string | null;
}
export interface ShellMember {
  id: string;
  name: string;
  role: string;
  status: MemberStatus;
  /** The face the owner gave this Weemuu ({colour, ears}), or null for its cast's. */
  face: { colour: string; ears: string } | null;
  /** How it thinks (culture.ts): the UI kit makes its face move that way. Null for none. */
  way: string | null;
  /** The voice picked for it when hiring (agent.voice, 139), or null for its own from its way and id. */
  voice?: unknown;
}

/** GET /api/shell: the nav of every signed-in page. */
export interface Shell {
  brands: { id: string; name: string; projects: ShellProject[] }[];
  /** Projects in no brand (the nav's "Other"). */
  projects: ShellProject[];
  /** Things waiting for the owner (Needs you's count). */
  waiting: number;
  /** A lesson waits for the owner's yes (the Lessons row's dot). */
  lessonWaits: boolean;
  team: ShellMember[];
  leadId: string | null;
  /** Map my servers' proposal waiting; null until that part is lean. */
  mapWaiting: { open: number; lead: string | null } | null;
  /** How many watchdog rules the owner switched off. */
  rulesOff: number;
}

/** A Needs you item as Home and its Approve pill read it (web queue-view.ts QueueItem). */
export interface HomeItem {
  id: string;
  kind: string;
  agentId: string | null;
  taskId: string | null;
  title: string;
  why: string;
  status: "waiting";
  createdAt: string;
  decidedAt: null;
  note: string | null;
  options: string[] | null;
  recommended: number | null;
  project?: { id: string; name: string };
}

/** A project's status line (web status-line.ts ProjectStatus). Tasks are not lean yet: nobody is doing anything. */
export interface HomeStatus {
  doing: { taskId: string; title: string; agent: string | null; since: string }[];
  waiting: { count: number; first: { itemId: string; title: string } | null };
  lastDone: { taskId: string; title: string; at: string } | null;
  month: { runs: number; limit: number } | null;
  waitingItems: { itemId: string; kind: string; title: string; at: string }[];
}

/** GET /api/home: Home in one request. */
export interface Home {
  needs: HomeItem[];
  /** way: how each thinks (culture.ts), for the coffee machine's mugs on Home; null for none. */
  team: { id: string; name: string; role: string; status: MemberStatus; way: string | null }[];
  /** example: Weemuu's example project (lean/example.ts), not one of the owner's own. */
  projects: { id: string; name: string; brandId: string | null; example: boolean; status: HomeStatus }[];
  /** Setup's state (GET /api/setup/state's body), for the Claude banner and "Setup isn't finished". */
  setup: unknown;
  /** What hiring still needs on this server (GET /api/setup/readiness's body), for Prepare this server. */
  readiness: unknown;
  /** The coffee machine (lean/coffee.ts): today's one or two lines; null on a quiet day. */
  coffee: CoffeeToday | null;
  /** The owner's weather and light from earth.gl (lean/coffee-weather.ts); null without it. */
  weather: HomeWeather | null;
}

/** GET /api/names: what Find and the @ list match (web names-data.ts; @workforce/shared names-find). */
export interface Names {
  entries: ({ id: string; kind: "project"; name: string; key: string | null; terms: string[]; groupTerms?: string[]; group: { id: string; name: string } | null } | { id: string; kind: "weemuu"; name: string; terms: string[]; role: string; status: MemberStatus })[];
  keys: string[];
}

export interface ShellDeps {
  pool: pg.Pool;
  /** The lean schema, quoted (runs/schema.ts leanSchema). */
  schema: string;
  /** Watchdog rules switched off (watchdog/rules.ts, not lean yet); 0 without it. */
  rulesOff?: (() => Promise<number>) | null;
  /** Setup's state for a signed-in owner (setup/, not lean yet); null without it. */
  setupState?: (() => Promise<unknown>) | null;
  readiness?: (() => Promise<unknown>) | null;
  /** Today's coffee-machine lines (lean/coffee.ts readCoffee); null without it. */
  coffee?: (() => Promise<CoffeeToday | null>) | null;
  /** The owner's weather for the date line (lean/coffee-weather.ts forHome); null without it. */
  weather?: (() => Promise<HomeWeather | null>) | null;
}

const roleText = (role: string) => roleById(role)?.label ?? role;
const isLead = (role: string) => role.trim().toLowerCase().replace(/[_\s]+/g, " ") === "tech lead";
/** A saved face only when it is one the UI kit draws (look/look.ts's lists); else the cast's. */
const asFace = (v: unknown): ShellMember["face"] => {
  try {
    return checkLook(v);
  } catch {
    return null;
  }
};
/** What fails outside the lean tables leaves its part out; it never breaks the page. */
const orNull = async <T>(f: (() => Promise<T>) | null | undefined): Promise<T | null> => (f ? f().catch(() => null) : null);

export function createShell(d: ShellDeps) {
  const s = d.schema;
  const q = <R extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => d.pool.query<R>(sql, args).then((r) => r.rows);

  /** The nav's team: live Weemuus only. A hire shows on Team and Hire until it goes live. */
  async function team(): Promise<ShellMember[]> {
    const rows = await q<{ id: string; name: string; role: string; face: unknown; way: string | null; voice: unknown; working: boolean; waiting: boolean; paused: boolean }>(
      `SELECT a.id, a.name, a.role, a.face, a.way, a.voice, a.paused_at IS NOT NULL AS paused,
              EXISTS (SELECT 1 FROM ${s}.run r WHERE r.agent_id = a.id AND r.status = 'running') AS working,
              EXISTS (SELECT 1 FROM ${s}.item i WHERE i.agent_id = a.id AND i.state IN ('open', 'undone')) AS waiting
         FROM ${s}.agent a WHERE a.stage = 'live' ORDER BY a.created_at, a.id`,
    );
    return rows.map((r) => ({ id: r.id, name: r.name, role: roleText(r.role), status: r.paused || isBob(r.name) ? "asleep" : r.working ? "working" : r.waiting ? "waiting" : "asleep", face: asFace(r.face), way: r.way, voice: r.voice ?? null }));
  }

  /** The projects on show; with `hidden`, the hidden ones too (their keys still link old refs). */
  async function projectRows(hidden = false) {
    return q<{ id: string; name: string; key: string | null; brand_id: string | null; brand_name: string | null; example: boolean; hidden: boolean; waiting: number; first_id: string | null; first_title: string | null }>(
      `SELECT p.id, p.name, p.key, p.brand_id, b.name AS brand_name, p.example, p.hidden_at IS NOT NULL AS hidden,
              (SELECT count(*)::int FROM ${s}.item i WHERE i.project_id = p.id AND i.state IN ('open', 'undone')) AS waiting,
              f.id AS first_id, f.title AS first_title
         FROM ${s}.project p
         LEFT JOIN ${s}.brand b ON b.id = p.brand_id
         LEFT JOIN LATERAL (SELECT i.id, i.title FROM ${s}.item i WHERE i.project_id = p.id AND i.state IN ('open', 'undone') ORDER BY i.created_at, i.id LIMIT 1) f ON true
        WHERE $1 OR p.hidden_at IS NULL
        ORDER BY p.name, p.id`,
      [hidden],
    );
  }
  const stateOf = (waiting: number, working: number): ProjectState => (waiting > 0 ? "needs" : working > 0 ? "moving" : "resting");

  /**
   * Who works where now, and when each project last moved: the nav's activity states (working
   * now, waits for you, recent, earlier, quiet). Two queries for every project at once: the open
   * runs (run_open_runs index), one row per Weemuu per project; and the latest of each kind of
   * activity. Opening a page yourself (chat.seen_at) is not activity.
   */
  async function activity() {
    const [open, last] = await Promise.all([
      q<{ project_id: string; agent_id: string; since: Date }>(
        `SELECT coalesce(t.project_id, c.project_id) AS project_id, r.agent_id, min(r.started_at) AS since
           FROM ${s}.run r
           JOIN ${s}.agent a ON a.id = r.agent_id AND a.stage = 'live'
           LEFT JOIN ${s}.task t ON t.id = r.task_id
           LEFT JOIN ${s}.chat c ON c.id = r.chat_id
          WHERE r.status = 'running' AND coalesce(t.project_id, c.project_id) IS NOT NULL
          GROUP BY 1, 2
          ORDER BY 3, 2`,
      ),
      q<{ project_id: string; at: Date }>(
        `SELECT project_id, max(at) AS at FROM (
           SELECT p.id AS project_id, p.created_at AS at FROM ${s}.project p
           UNION ALL SELECT t.project_id, max(t.updated_at) FROM ${s}.task t WHERE t.project_id IS NOT NULL GROUP BY 1
           UNION ALL SELECT c.project_id, max(c.last_activity_at) FROM ${s}.chat c WHERE c.project_id IS NOT NULL GROUP BY 1
           UNION ALL SELECT i.project_id, max(greatest(i.created_at, i.answered_at)) FROM ${s}.item i WHERE i.project_id IS NOT NULL GROUP BY 1
           UNION ALL SELECT coalesce(t.project_id, c.project_id), max(coalesce(r.ended_at, r.started_at))
             FROM ${s}.run r LEFT JOIN ${s}.task t ON t.id = r.task_id LEFT JOIN ${s}.chat c ON c.id = r.chat_id
            WHERE coalesce(t.project_id, c.project_id) IS NOT NULL GROUP BY 1
         ) a GROUP BY 1`,
      ),
    ]);
    const working = new Map<string, ShellProject["working"]>();
    for (const r of open) working.set(r.project_id, [...(working.get(r.project_id) ?? []), { agentId: r.agent_id, since: r.since.toISOString() }]);
    return { working, last: new Map(last.map((r) => [r.project_id, r.at.toISOString()])) };
  }

  async function waitingItems() {
    return q<{ id: string; kind: string; agent_id: string | null; task_id: string | null; title: string; why: string; created_at: Date; note: string | null; ask: { options?: unknown; recommended?: unknown }; project_id: string | null; project_name: string | null }>(
      `SELECT i.id, i.kind, i.agent_id, i.task_id, i.title, i.why, i.created_at, i.note, i.payload AS ask, i.project_id, p.name AS project_name
         FROM ${s}.item i LEFT JOIN ${s}.project p ON p.id = i.project_id
        WHERE i.state IN ('open', 'undone') ORDER BY i.created_at, i.id`,
    );
  }

  return {
    async shell(): Promise<Shell> {
      const [brands, projects, counts, members, rulesOff, act] = await Promise.all([
        q<{ id: string; name: string }>(
          `SELECT b.id, b.name FROM ${s}.brand b
            WHERE NOT EXISTS (SELECT 1 FROM ${s}.project p WHERE p.brand_id = b.id) OR EXISTS (SELECT 1 FROM ${s}.project p WHERE p.brand_id = b.id AND p.hidden_at IS NULL)
            ORDER BY b.name, b.id`,
        ),
        projectRows(),
        q<{ n: number; lesson: boolean }>(`SELECT count(*)::int AS n, coalesce(bool_or(kind = 'lesson'), false) AS lesson FROM ${s}.item WHERE state IN ('open', 'undone')`),
        team(),
        orNull(d.rulesOff),
        activity(),
      ]);
      const row = (p: (typeof projects)[number]): ShellProject => {
        const working = act.working.get(p.id) ?? [];
        return { id: p.id, name: p.name, state: stateOf(p.waiting, working.length), working, waiting: p.waiting, lastActiveAt: act.last.get(p.id) ?? null };
      };
      return {
        brands: brands.map((b) => ({ id: b.id, name: b.name, projects: projects.filter((p) => p.brand_id === b.id).map(row) })),
        projects: projects.filter((p) => p.brand_id === null).map(row),
        waiting: counts[0]?.n ?? 0,
        lessonWaits: counts[0]?.lesson ?? false,
        team: members.map(({ id, name, role, status, face, way, voice }) => ({ id, name, role, status, face, way: way ?? null, voice: voice ?? null })),
        leadId: members.find((m) => isLead(m.role))?.id ?? null,
        mapWaiting: null,
        rulesOff: rulesOff ?? 0,
      };
    },

    async home(): Promise<Home> {
      const [items, members, projects, setup, readiness, coffee, weather] = await Promise.all([waitingItems(), team(), projectRows(), orNull(d.setupState), orNull(d.readiness), orNull(d.coffee), orNull(d.weather)]);
      const needs = items.map((i): HomeItem => {
        const options = Array.isArray(i.ask.options) && i.ask.options.every((o) => typeof o === "string") ? (i.ask.options as string[]) : null;
        const rec = i.ask.recommended;
        return {
          id: i.id,
          kind: i.kind,
          agentId: i.agent_id,
          taskId: i.task_id,
          title: i.title,
          why: i.why,
          status: "waiting",
          createdAt: i.created_at.toISOString(),
          decidedAt: null,
          note: i.note,
          options,
          recommended: options && typeof rec === "number" && Number.isInteger(rec) && rec >= 0 && rec < options.length ? rec : null,
          ...(i.project_id && i.project_name ? { project: { id: i.project_id, name: i.project_name } } : {}),
        };
      });
      return {
        needs,
        team: members.map(({ id, name, role, status, way }) => ({ id, name, role, status, way: way ?? null })),
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          brandId: p.brand_id,
          example: p.example,
          status: {
            doing: [],
            waiting: { count: p.waiting, first: p.first_id ? { itemId: p.first_id, title: p.first_title ?? "" } : null },
            lastDone: null,
            month: null,
            waitingItems: items.filter((i) => i.project_id === p.id).map((i) => ({ itemId: i.id, kind: i.kind, title: i.title, at: i.created_at.toISOString() })),
          },
        })),
        setup,
        readiness,
        coffee,
        weather,
      };
    },

    async names(): Promise<Names> {
      const [all, members] = await Promise.all([projectRows(true), team()]);
      const projects = all.filter((p) => !p.hidden);
      const entries: Names["entries"] = [];
      for (const p of projects) {
        const group = p.brand_id ? { id: p.brand_id, name: p.brand_name ?? "" } : null;
        entries.push({ id: `project:${p.id}`, kind: "project", name: p.name, key: p.key, terms: [], ...(group ? { groupTerms: [group.name] } : {}), group });
      }
      for (const m of members) entries.push({ id: `weemuu:${m.id}`, kind: "weemuu", name: m.name, terms: [], role: m.role, status: m.status });
      return { entries, keys: all.flatMap((p) => (p.key ? [p.key] : [])) };
    },
  };
}

export type ShellReader = ReturnType<typeof createShell>;
