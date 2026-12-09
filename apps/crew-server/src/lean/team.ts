// Part 4, Team (team.html, weemuu.html, hire.html; lean spec §2–3) over lean.agent: one row is
// the hire, the face, the hand, the mode, the skills, the values and the pause, so
// one PATCH changes any setting. Rules:
//   - Only the owner changes a Weemuu (every write takes { by: "owner" }); each change is one
//     transaction with its task-log line, before and after.
//   - A hire is the agent row, live at once (H3). An older hire left at stage hired (paused by
//     "hire") keeps Go live until it is live. Any number
//     of Weemuus may share a role (H1 an all-Explorer team needs it), up to MAX_TEAM;
//     names stay unique. Let go sets stage gone. Who's next? is lean/next-hire.ts.
//   - Trials run again once Work is on the lean runner (part 7): until then the hire page says
//     so and Go live needs no trial (`trials: false`).
//   - Faces and hands are checked against the UI kit's lists (look/look.ts, hand/hand.ts),
//     skills against the library (runs/skills.ts), modes against runs/mode.ts.
import { isBob } from "./bob.ts";
import { briefFor } from "./try-briefs.ts";
import type pg from "pg";
import { clearKept, keptBy } from "./keeps.ts";
import { checkHand } from "../hand/hand.ts";
import { checkLook } from "../look/look.ts";
import { checkVoice, type SpokenVoice } from "@workforce/shared/spoken";
import { HIRE_ROLES, REPO_LINE, roleById, SANDBOX_RULES } from "../roles.ts";
import { stepsFrom } from "../now/steps.ts";
import { isAgentMode, type AgentMode } from "../runs/mode.ts";
import { isSkill, SKILL_WORDS, SKILLS, skillsFor } from "../runs/skills.ts";
import { appendInTransaction } from "../tasklog/store.ts";
import { isWay, WAY_WORDS, WAYS, wayFor, type Way } from "./culture.ts";
import { defaultName, nextHire } from "./next-hire.ts";

/** The models the owner may switch a Weemuu to, in the page's order. */
export const MODELS: readonly { id: string; name: string }[] = [
  { id: "claude-opus-5-5", name: "Opus" },
  { id: "claude-sonnet-5-5", name: "Sonnet" },
];
const modelRef = (id: string | null) => (id ? { id, name: MODELS.find((m) => m.id === id)?.name ?? id.slice(0, 60) } : null);

export const MAX_NAME = 40;
export const MAX_PERSONALITY = 4000;
export const MAX_VALUES = 2000;
export const NOTE_MAX = 300;
export const NOTES_PER_AGENT = 25;
/** At most this many Weemuus on the team at once (not gone). */
export const MAX_TEAM = 12;

export class TeamError extends Error {
  readonly code: "not_found" | "bad_input" | "owner_only" | "name_taken" | "conflict" | "gone" | "not_yet" | "full";
  readonly field: string | null;
  constructor(code: TeamError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "TeamError";
    this.code = code;
    this.field = field;
  }
}

type Stage = "hired" | "trial" | "live" | "gone";
type Row = {
  id: string;
  role: string;
  name: string;
  personality: string;
  values: string;
  skills: string[];
  mode: AgentMode;
  sandbox: boolean;
  way: Way | null;
  model: string | null;
  face: { colour: string; ears: string } | null;
  hand: { informal: number; bounce: number } | null;
  /** The voice picked for it (139); null: its own, from its way and id. */
  voice: SpokenVoice | null;
  stage: Stage;
  paused_by: string | null;
  paused_reason: string | null;
  paused_at: Date | null;
  trial: Record<string, unknown> | null;
  created_at: Date;
  working: boolean;
  waiting: boolean;
  task: string | null;
  task_step: string | null;
  usd: string;
  runs: number;
  seconds: number;
};

export interface Member {
  id: string;
  name: string;
  /** The role's label ("Tech Lead"); `roleId` is its id. */
  role: string;
  roleId: string;
  status: "waiting" | "working" | "asleep";
  doing: string | null;
  /** The step of the task it is doing (Team says "Testing EAR-1.2", not "Working"). */
  doingStep: string | null;
  paused: boolean;
  model: { id: string; name: string } | null;
  mode: AgentMode;
  /** The owner's sandbox switch (agent.sandbox, default off): on, its runs are boxed (bwrap) with only its work folder. */
  sandbox: boolean;
  stage: Stage;
  /** How it thinks (lean/culture.ts): explorer, maker, finisher or skeptic; null for none. */
  way: Way | null;
  /** This month, from its runs: their cost (SUM(run.cost_usd)), how many, how long. No cap. */
  month: { usd: number; runs: number; hours: number };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const tidy = (t: string) => t.normalize("NFC").replaceAll("\u0000", "").trim();
const PAUSED_BY = ["owner", "budget", "month_90", "gate", "watchdog", "hire"];

export function createLeanTeam(d: { pool: pg.Pool; schema: string; defaultModel: string; stopRuns?: (agentId: string) => Promise<void> | void; now?: () => number }) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;

  const SELECT = `SELECT a.*,
      EXISTS (SELECT 1 FROM ${s}.run r WHERE r.agent_id = a.id AND r.status = 'running') AS working,
      EXISTS (SELECT 1 FROM ${s}.item i WHERE i.agent_id = a.id AND i.state IN ('open', 'undone')) AS waiting,
      (SELECT t.ref || ' ' || t.title FROM ${s}.task t WHERE t.agent_id = a.id AND t.state IN ('doing', 'review') ORDER BY (t.state = 'doing') DESC, t.updated_at DESC LIMIT 1) AS task,
      (SELECT t.step FROM ${s}.task t WHERE t.agent_id = a.id AND t.state IN ('doing', 'review') ORDER BY (t.state = 'doing') DESC, t.updated_at DESC LIMIT 1) AS task_step,
      coalesce(m.usd, 0)::text AS usd, coalesce(m.runs, 0)::int AS runs, coalesce(m.seconds, 0)::float8 AS seconds
    FROM ${s}.agent a
    LEFT JOIN LATERAL (SELECT sum(cost_usd) AS usd, count(*) AS runs, sum(duration_ms) / 1000.0 AS seconds
                         FROM ${s}.run r WHERE r.agent_id = a.id AND r.started_at >= date_trunc('month', now())) m ON true`;

  async function rows(where = "a.stage <> 'gone'", args: unknown[] = []): Promise<Row[]> {
    return (await pool.query<Row>(`${SELECT} WHERE ${where} ORDER BY a.created_at, a.id`, args)).rows;
  }
  async function one(id: string): Promise<Row> {
    if (!UUID.test(id)) throw new TeamError("not_found");
    const r = (await rows("a.id = $1", [id]))[0];
    if (!r) throw new TeamError("not_found");
    return r;
  }

  const member = (r: Row): Member => ({
    id: r.id,
    name: r.name,
    role: roleById(r.role)?.label ?? r.role,
    roleId: r.role,
    // Bob (lean/bob.ts) is always asleep.
    status: r.paused_at || isBob(r.name) ? "asleep" : r.working ? "working" : r.waiting ? "waiting" : "asleep",
    // What it is on now: its task in Doing (else in Review), "PHS-4 Sign-up page".
    doing: r.task,
    doingStep: r.task_step ?? null,
    paused: r.paused_at !== null,
    model: modelRef(r.model ?? d.defaultModel),
    mode: r.mode,
    sandbox: r.sandbox === true,
    stage: r.stage,
    way: isWay(r.way) ? r.way : null,
    month: { usd: Math.round(Number(r.usd) * 100) / 100, runs: r.runs, hours: Math.round((r.seconds / 3600) * 100) / 100 },
  });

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
  const log = (c: pg.PoolClient, agentId: string, action: string, summary: string, details: Record<string, unknown>) =>
    appendInTransaction(c, [
      { at: new Date(now()).toISOString(), actorType: "owner", actorId: null, agentId, runId: null, taskId: null, action, targetType: "agent", targetId: agentId, summary: summary.slice(0, 300), details, decision: null, source: "crew", sourceId: null },
    ]);
  const owner = (o: { by: string }) => {
    if (o.by !== "owner") throw new TeamError("owner_only");
  };
  /** The agent's row, locked, and not gone. */
  async function locked(c: pg.PoolClient, id: string) {
    if (!UUID.test(id)) throw new TeamError("not_found");
    const r = (await c.query<Row>(`SELECT * FROM ${s}.agent WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!r) throw new TeamError("not_found");
    if (r.stage === "gone") throw new TeamError("gone");
    return r;
  }

  async function notes(agentId: string) {
    if (!UUID.test(agentId)) throw new TeamError("not_found");
    const r = await pool.query<{ id: string; text: string; by: string; at: Date }>(`SELECT id, text, by, at FROM ${s}.memory_note WHERE agent_id = $1 AND removed_at IS NULL ORDER BY at, id`, [agentId]);
    return r.rows.map((n) => ({ id: n.id, text: n.text, by: n.by, at: n.at.toISOString() }));
  }

  async function now_(id: string) {
    const r = await one(id);
    const run = (
      await pool.query<{ id: string; status: string; started_at: Date; ended_at: Date | null; cwd: string | null }>(
        `SELECT id, status, started_at, ended_at, cwd FROM ${s}.run WHERE agent_id = $1 ORDER BY (status = 'running') DESC, started_at DESC LIMIT 1`,
        [id],
      )
    ).rows[0];
    let steps: ReturnType<typeof stepsFrom> = [];
    if (run) {
      const log = await pool.query<{ chunk: string }>(`SELECT chunk FROM ${s}.run_log WHERE run_id = $1 AND stream = 'stdout' ORDER BY seq`, [run.id]);
      steps = stepsFrom(log.rows.map((x) => x.chunk).join(""), { cwd: run.cwd });
    }
    return {
      live: run?.status === "running",
      task: null,
      run: run ? { id: run.id, status: run.status, startedAt: run.started_at.toISOString(), finishedAt: run.ended_at?.toISOString() ?? null } : null,
      steps,
      paused: r.paused_at ? { by: PAUSED_BY.includes(r.paused_by ?? "") ? r.paused_by : null, reason: r.paused_reason, at: r.paused_at.toISOString(), canResume: r.paused_by !== "hire" } : null,
      activity: null,
      progress: null,
    };
  }

  async function agent(id: string) {
    const r = await one(id);
    if (r.stage === "gone") throw new TeamError("gone");
    return {
      member: member(r),
      face: r.face,
      hand: r.hand,
      voice: r.voice ?? null,
      personality: r.personality,
      values: r.values,
      skills: r.skills,
      notes: await notes(id),
      models: MODELS.map((m) => ({ ...m })),
      library: SKILLS.map((k) => ({ id: k, words: SKILL_WORDS[k] })),
      /** The four ways of thinking, for its page's picker (lean/culture.ts). */
      ways: WAYS.map((w) => ({ id: w, name: WAY_WORDS[w].name, line: WAY_WORDS[w].line })),
      /** What it keeps: design systems and codebases (lean/keeps.ts). */
      keeps: await keptBy(pool, s, id),
    };
  }

  /**
   * The roles open to hire now: a role opens once the role it follows is on the team (the Tech Lead
   * never waits for the Designer), and stays open however many share it, until the team is full.
   * Each comes with a free name (next-hire.ts defaultName).
   */
  async function choices(c: Pick<pg.Pool, "query"> = pool) {
    const on = (await c.query<{ role: string; name: string }>(`SELECT role, name FROM ${s}.agent WHERE stage <> 'gone'`)).rows;
    const taken = new Set(on.map((x) => x.role));
    if (on.length >= MAX_TEAM) return [];
    return HIRE_ROLES.filter((r) => !("after" in r) || !r.after || r.after === "designer" || taken.has(r.after)).map((r) => ({
      id: r.id,
      label: r.label,
      name: defaultName(r, on.map((x) => x.name)),
      way: wayFor(r.id),
      personality: r.personality,
      kits: [] as string[],
      /** Try them first's brief (H4, lean/try-briefs.ts), shown while the try runs. */
      brief: briefFor(r.id).brief,
    }));
  }
  /** The owner's way (Company) and name (lean.owner), for Who's next? and Team's yellow mark. */
  const ownerOf = async (): Promise<{ way: Way | null; name: string | null }> => {
    const o = (await pool.query<{ way: string | null; name: string | null }>(`SELECT way, name FROM ${s}.owner`)).rows[0];
    return { way: isWay(o?.way) ? o.way : null, name: o?.name ?? null };
  };

  const hireOf = (r: Pick<Row, "id" | "role" | "name" | "personality" | "model" | "stage" | "trial" | "created_at" | "way">) => ({
    id: r.id,
    role: r.role,
    way: isWay(r.way) ? r.way : null,
    agentId: r.id,
    name: r.name,
    personality: r.personality,
    model: r.model ?? d.defaultModel,
    stage: r.stage === "gone" ? "let_go" : r.stage,
    trialResult: r.trial && (r.trial.status === "passed" || r.trial.status === "failed") ? r.trial.status : null,
    trialRunning: false,
    createdAt: r.created_at.toISOString(),
  });

  /** One PATCH: what each field may be. Returns the column and the checked value. */
  function setting(key: string, v: unknown, row: Row): [string, unknown] {
    switch (key) {
      case "name": {
        const n = typeof v === "string" ? tidy(v) : "";
        if (!n || n.length > MAX_NAME) throw new TeamError("bad_input", "name", `A name is 1 to ${MAX_NAME} characters.`);
        return ["name", n];
      }
      case "face":
        try {
          return ["face", checkLook(v)];
        } catch {
          throw new TeamError("bad_input", "face");
        }
      case "hand":
        try {
          return ["hand", checkHand(v)];
        } catch {
          throw new TeamError("bad_input", "hand");
        }
      case "personality": {
        const p = typeof v === "string" ? tidy(v) : "";
        if (!p || p.length > MAX_PERSONALITY) throw new TeamError("bad_input", "personality", `A personality is 1 to ${MAX_PERSONALITY} characters.`);
        return ["personality", p];
      }
      case "values": {
        const p = typeof v === "string" ? tidy(v) : null;
        if (p === null || p.length > MAX_VALUES) throw new TeamError("bad_input", "values", `Values are at most ${MAX_VALUES} characters.`);
        return ["values", p];
      }
      case "skills":
        if (!Array.isArray(v) || v.length > SKILLS.length || !v.every(isSkill)) throw new TeamError("bad_input", "skills");
        return ["skills", SKILLS.filter((k) => v.includes(k))];
      case "mode":
        if (!isAgentMode(v)) throw new TeamError("bad_input", "mode");
        return ["mode", v];
      // A safety switch: on boxes its runs, off runs them as Weemuu's agent OS user (runs/agent-user.ts).
      case "sandbox":
        if (typeof v !== "boolean") throw new TeamError("bad_input", "sandbox", "The sandbox is on (true) or off (false).");
        return ["sandbox", v];
      // How it thinks (lean/culture.ts); null for none.
      case "way":
        if (v !== null && !isWay(v)) throw new TeamError("bad_input", "way", "A way is explorer, maker, finisher or skeptic.");
        return ["way", v];
      // How it sounds in chat (139); null gives it back its own.
      case "voice": {
        if (v === null) return ["voice", null];
        const voice = checkVoice(v);
        if (!voice) throw new TeamError("bad_input", "voice");
        return ["voice", voice];
      }
      case "model":
        if (!MODELS.some((m) => m.id === v)) throw new TeamError("bad_input", "model", `A Weemuu runs on ${MODELS.map((m) => m.name).join(" or ")}.`);
        return ["model", v];
      default:
        void row;
        throw new TeamError("bad_input", key);
    }
  }

  return {
    async team() {
      const all = (await rows()).map(member);
      return { members: all, working: all.filter((m) => m.status === "working").length, waiting: all.filter((m) => m.status === "waiting").length, models: MODELS.map((m) => ({ ...m })) };
    },
    agent,
    now: now_,
    notes,
    /** Every saved face, by agent id (the UI kit draws them everywhere). */
    async faces() {
      const r = await pool.query<{ id: string; face: Row["face"] }>(`SELECT id, face FROM ${s}.agent WHERE face IS NOT NULL AND stage <> 'gone'`);
      return Object.fromEntries(r.rows.map((x) => [x.id, x.face]));
    },

    /** The hire page: the open roles, Who's next? (`suggestion`, its role first as `next`), the owner's way, the hires. */
    /** The role ids open to hire now (Meet drafts only these). */
    openRoles: async () => (await choices()).map((c) => c.id),
    async hiring() {
      const list = await choices();
      const all = (await pool.query<Row>(`SELECT * FROM ${s}.agent WHERE stage <> 'gone' ORDER BY created_at, id`)).rows;
      const me = await ownerOf();
      const you = me.way;
      // The people the owner invited count too, by their own way.
      const people = (await pool.query<{ name: string; way: string | null }>(`SELECT name, way FROM ${s}.member WHERE removed_at IS NULL AND role <> 'owner' AND way IS NOT NULL ORDER BY created_at, id`)).rows.map((p) => ({ name: p.name, way: isWay(p.way) ? p.way : null }));
      const suggestion = nextHire({ team: all.map((r) => ({ name: r.name, role: r.role, way: isWay(r.way) ? r.way : null, live: r.stage === "live" })), you, people, open: list });
      const next = list.find((c) => c.id === suggestion?.role) ?? list[0] ?? null;
      return { next, choices: list, suggestion, you, youName: me.name, sandbox: { ok: true as const, repo: "crew-sandbox" }, model: d.defaultModel, hires: all.map(hireOf), trials: false };
    },

    async hire(raw: unknown, o: { by: string }) {
      owner(o);
      if (!isObj(raw)) throw new TeamError("bad_input", "role");
      const role = HIRE_ROLES.find((r) => r.id === raw.role);
      if (!role) throw new TeamError("bad_input", "role", `Weemuu hires these roles now: ${HIRE_ROLES.map((r) => r.label).join(", ")}.`);
      const name = typeof raw.name === "string" ? tidy(raw.name) : "";
      if (!name || name.length > MAX_NAME) throw new TeamError("bad_input", "name", `Give them a name of 1 to ${MAX_NAME} characters.`);
      const personality = typeof raw.personality === "string" ? tidy(raw.personality.replaceAll("{name}", name)) : "";
      if (!personality || personality.length > MAX_PERSONALITY) throw new TeamError("bad_input", "personality", `Write their personality in 1 to ${MAX_PERSONALITY} characters.`);
      // Meet's draft (H2): its way and what it cares about; a personality without the worker
      // model's lines (roles.ts) gets them, so every Weemuu knows how it works.
      if (raw.way !== undefined && raw.way !== null && !isWay(raw.way)) throw new TeamError("bad_input", "way", "A way is explorer, maker, finisher or skeptic.");
      const way = isWay(raw.way) ? raw.way : wayFor(role.id);
      const values = typeof raw.values === "string" ? tidy(raw.values) : "";
      if (values.length > MAX_VALUES) throw new TeamError("bad_input", "values", `What they care about is at most ${MAX_VALUES} characters.`);
      const told = personality.includes(REPO_LINE) ? personality : [personality, ...SANDBOX_RULES].join("\n");
      if (told.length > MAX_PERSONALITY) throw new TeamError("bad_input", "personality", `Write their personality in 1 to ${MAX_PERSONALITY} characters.`);
      // Its face, when the hire page drew one that isn't a cast member's (a colour no teammate has).
      let face: ReturnType<typeof checkLook> = null;
      if (raw.face !== undefined)
        try {
          face = checkLook(raw.face);
        } catch {
          throw new TeamError("bad_input", "face");
        }
      // Its voice, when the owner picked one on the hire page; none: its own from its way and id.
      const voice = raw.voice === undefined || raw.voice === null ? null : checkVoice(raw.voice);
      if (raw.voice !== undefined && raw.voice !== null && !voice) throw new TeamError("bad_input", "voice");
      return inTx(async (c) => {
        // One hire at a time, so two Hire presses can't pass the cap or share a name.
        await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${s}.hire`]);
        const size = (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.agent WHERE stage <> 'gone'`)).rows[0]!.n;
        if (size >= MAX_TEAM) throw new TeamError("full", "role", `The team has ${MAX_TEAM} Weemuus, the most it takes. Let one go first.`);
        if (!(await choices(c)).some((x) => x.id === role.id)) throw new TeamError("not_yet", "role");
        if ((await c.query(`SELECT 1 FROM ${s}.agent WHERE lower(name) = lower($1) AND stage <> 'gone'`, [name])).rowCount) throw new TeamError("name_taken", "name", `${name} is already on the team. Pick another name.`);
        const r = (
          await c.query<Row>(
            // H3: a hire goes live at once, in Manual mode (the column's default); no "Take live" step.
            `INSERT INTO ${s}.agent (role, name, personality, "values", skills, model, way, face, voice, stage)
             VALUES ($1, $2, $3, $8, $4, $5, $6, $7, $9, 'live') RETURNING *`,
            [role.id, name, told, skillsFor(role.id), d.defaultModel, way, face ? JSON.stringify(face) : null, values, voice ? JSON.stringify(voice) : null],
          )
        ).rows[0]!;
        await log(c, r.id, "agent.hired", `The owner hired ${name} as ${role.label}`, { role: role.id, name, skills: r.skills, way: r.way });
        return hireOf(r);
      });
    },

    async trial(id: string) {
      const r = await one(id);
      return r.trial;
    },

    /** Go live: a hire starts working with the owner. No trial needed until trials are lean (part 7). */
    async live(id: string, o: { by: string }) {
      owner(o);
      return inTx(async (c) => {
        const r = await locked(c, id);
        if (r.stage === "live") throw new TeamError("conflict", "stage");
        const out = (await c.query<Row>(`UPDATE ${s}.agent SET stage = 'live', paused_by = NULL, paused_reason = NULL, paused_at = NULL WHERE id = $1 RETURNING *`, [id])).rows[0]!;
        await log(c, id, "agent.live", `The owner took ${r.name} live`, { from: r.stage });
        return hireOf(out);
      });
    },

    /** Any of the agent's settings, all or nothing. `before`: the personality the owner edited from. */
    async patch(id: string, raw: unknown, o: { by: string }) {
      owner(o);
      if (!isObj(raw) || !Object.keys(raw).some((k) => k !== "before")) throw new TeamError("bad_input");
      await inTx(async (c) => {
        const r = await locked(c, id);
        const set: [string, unknown][] = [];
        for (const [k, v] of Object.entries(raw)) if (k !== "before") set.push(setting(k, v, r as Row));
        if ("personality" in raw && typeof raw.before === "string" && tidy(raw.before) !== r.personality) throw new TeamError("conflict", "personality", "The personality changed since you opened it. Reload and try again.");
        const json = (col: string, v: unknown) => (col === "face" || col === "hand") && v !== null ? JSON.stringify(v) : v;
        await c.query(`UPDATE ${s}.agent SET ${set.map(([col], i) => `"${col}" = $${i + 2}`).join(", ")} WHERE id = $1`, [id, ...set.map(([col, v]) => json(col, v))]);
        const was = r as unknown as Record<string, unknown>;
        const before = Object.fromEntries(set.map(([col]) => [col, was[col]]));
        const after = Object.fromEntries(set);
        await log(c, id, "agent.settings", `The owner changed ${r.name}: ${set.map(([col]) => col.replace(/_/g, " ")).join(", ")}`, { before, after });
      });
      return agent(id);
    },

    async pause(id: string, o: { by: string }) {
      owner(o);
      await inTx(async (c) => {
        const r = await locked(c, id);
        if (r.paused_at) return;
        await c.query(`UPDATE ${s}.agent SET paused_by = 'owner', paused_reason = NULL, paused_at = $2 WHERE id = $1`, [id, new Date(now())]);
        await log(c, id, "agent.paused", `The owner paused ${r.name}`, {});
      });
      await d.stopRuns?.(id);
      return now_(id);
    },

    async resume(id: string, o: { by: string }) {
      owner(o);
      await inTx(async (c) => {
        const r = await locked(c, id);
        if (!r.paused_at) return;
        if (r.paused_by === "hire") throw new TeamError("not_yet", "stage", `Take ${r.name} live on the Hire page first.`);
        await c.query(`UPDATE ${s}.agent SET paused_by = NULL, paused_reason = NULL, paused_at = NULL WHERE id = $1`, [id]);
        await log(c, id, "agent.resumed", `The owner resumed ${r.name}`, { was: r.paused_by });
      });
      return now_(id);
    },

    /**
     * Let go: the Weemuu leaves (stage gone), its runs stop, its records and notes stay; its role
     * opens again. What it kept (lean/keeps.ts) has no keeper now, and the answer says which.
     */
    async letGo(id: string, o: { by: string }) {
      owner(o);
      const { name, cleared } = await inTx(async (c) => {
        const r = await locked(c, id);
        await c.query(`UPDATE ${s}.agent SET stage = 'gone', left_at = $2, paused_by = NULL, paused_reason = NULL, paused_at = NULL WHERE id = $1`, [id, new Date(now())]);
        const cleared = await clearKept(c, s, id);
        await log(c, id, "agent.let_go", `The owner let ${r.name} go${cleared.length ? `; no one keeps ${cleared.join(" or ")} now` : ""}`, { role: r.role, stage: r.stage, cleared });
        return { name: r.name, cleared };
      });
      await d.stopRuns?.(id);
      return { id, name, stage: "gone" as const, cleared };
    },

    async addNote(raw: unknown, o: { by: string }) {
      owner(o);
      if (!isObj(raw) || raw.scope !== "agent" || typeof raw.scopeId !== "string") throw new TeamError("bad_input", "scope");
      const text = typeof raw.text === "string" ? tidy(raw.text).replace(/\s+/g, " ") : "";
      if (!text || text.length > NOTE_MAX) throw new TeamError("bad_input", "text", `A note is 1 to ${NOTE_MAX} characters.`);
      const agentId = raw.scopeId;
      return inTx(async (c) => {
        const r = await locked(c, agentId);
        const n = (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.memory_note WHERE agent_id = $1 AND removed_at IS NULL`, [agentId])).rows[0]!.n;
        if (n >= NOTES_PER_AGENT) throw new TeamError("full", "text", `${r.name} keeps ${NOTES_PER_AGENT} notes at most. Remove one first.`);
        const note = (await c.query<{ id: string; at: Date }>(`INSERT INTO ${s}.memory_note (agent_id, text, by) VALUES ($1, $2, 'owner') RETURNING id, at`, [agentId, text])).rows[0]!;
        await log(c, agentId, "memory.kept", `The owner gave ${r.name} a note`, { noteId: note.id, text });
        return { id: note.id, text, by: "owner", at: note.at.toISOString() };
      });
    },

    async removeNote(noteId: string, o: { by: string }) {
      owner(o);
      if (!UUID.test(noteId)) throw new TeamError("not_found");
      return inTx(async (c) => {
        const n = (await c.query<{ agent_id: string; text: string }>(`UPDATE ${s}.memory_note SET removed_at = $2 WHERE id = $1 AND removed_at IS NULL RETURNING agent_id, text`, [noteId, new Date(now())])).rows[0];
        if (!n) throw new TeamError("not_found");
        await log(c, n.agent_id, "memory.removed", "The owner removed a note", { noteId, text: n.text });
        return { id: noteId, removed: true };
      });
    },
  };
}

export type LeanTeam = ReturnType<typeof createLeanTeam>;
