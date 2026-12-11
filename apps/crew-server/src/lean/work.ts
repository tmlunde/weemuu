// Part 7, Work (work.html, the record n.html; lean spec §2 task, plan, step, hand_in) over
// lean.task (096): one task per piece of work, named per project (PHS-41), with one state
//   todo → doing → review → done, and dropped from any open state; review → doing on a send-back.
// Rules:
//   - A task is made in a project (or as a trial, before Go live, with no project) with the
//     Weemuu who does it, and its own thread (chat.task_ref): the task's runs are turns in it,
//     so the live step trail is the thread's (lean/chats.ts), and the owner talks to the Weemuu
//     there.
//   - Its Weemuu raises what the owner answers: a plan (submit_plan: a plan item, one OK), a
//     question (ask_owner), the hand-in (hand_in: result_to_review, or ship when the project is
//     at Ship), and a proposal for a new task (propose_task). An agent only ever acts on the
//     task its own run is for (run.task_id): it never names another.
//   - Done or dropped ends it: its threads become read-only and leave Recent, and every write
//     it was allowed on a server (a grant scoped to the task) ends, in the same transaction as
//     the state and its task-log line. The next write on that server asks again.
import { BOB_NO_TASK, isBob } from "./bob.ts";
import type pg from "pg";
import { keyCandidates } from "../names/names.ts";
import { roleById } from "../roles.ts";
import { isAgentMode, type AgentMode } from "../runs/mode.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import type { Level } from "./access.ts";
import type { MachineCheck } from "./checks.ts";
import type { ItemView, LeanItems } from "./items.ts";
import type { TaskSetup } from "./task-setup.ts";
import type { AmplifyFollowView } from "./amplify.ts";
import { taskTrail } from "./task-trail.ts";

export const TASK_STATES = ["todo", "doing", "review", "done", "dropped"] as const;
/**
 * Where a task is in the process (docs/plans/process.md, migration 131): one task evolves through
 * these and keeps its number, thread and copy. A small task's path skips design and plan.
 */
export const STEPS = ["brief", "design", "plan", "build", "verify", "ship"] as const;
export type Step = (typeof STEPS)[number];
export const isStep = (v: unknown): v is Step => (STEPS as readonly unknown[]).includes(v);
export type TaskPath = "full" | "small";
/** The steps a path takes, in order. */
export const stepsOf = (path: TaskPath): readonly Step[] => (path === "small" ? ["brief", "build", "verify", "ship"] : STEPS);
/** The step after `step` on `path`; null after ship. */
export function nextStep(step: Step, path: TaskPath): Step | null {
  const list = stepsOf(path);
  const i = list.indexOf(step);
  return i >= 0 && i < list.length - 1 ? list[i + 1]! : i < 0 ? (list.find((s) => STEPS.indexOf(s) > STEPS.indexOf(step)) ?? null) : null;
}
/** Where a task came from (task.came_from). */
export interface CameFrom {
  kind: "coffee" | "proposal" | "check" | "owner" | "part";
  chatId?: string | null;
  itemId?: string | null;
  /** The task whose thread it was proposed in: its copy starts from that task's work (stuck-work.md §7). */
  taskRef?: string | null;
}
export type TaskState = (typeof TASK_STATES)[number];
export const MAX_TITLE = 200;
export const MAX_GOAL = 4000;
export const MAX_STEPS = 12;
/** A task's ref, and a part's (EAR-1.1: its parent's and its own number, migration 131). */
export const TASK_REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$/;
/** At most this many parts under one task. */
export const MAX_PARTS = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A trial's tasks have no project: TRY-1, TRY-2… */
export const TRIAL_KEY = "TRY";

/** A project's key (PHO), made on first use from its name; the example project takes no work. Locks the row. */
export async function projectKey(c: pg.PoolClient, s: string, projectId: string): Promise<string> {
  const p = (await c.query<{ key: string | null; name: string; example: boolean }>(`SELECT key, name, example FROM ${s}.project WHERE id = $1 FOR UPDATE`, [projectId])).rows[0];
  if (!p) throw new WorkError("no_project", "projectId");
  // Weemuu's example project (lean/example.ts) has no repo and shows the way; work goes in a real one.
  if (p.example) throw new WorkError("no_project", "projectId", `${p.name} is Weemuu's example project. Start the task in one of your own projects.`);
  if (p.key) return p.key;
  const taken = new Set((await c.query<{ key: string }>(`SELECT key FROM ${s}.project WHERE key IS NOT NULL`)).rows.map((r) => r.key));
  const key = keyCandidates(p.name).find((k) => !taken.has(k) && k !== TRIAL_KEY && /^[A-Z][A-Z0-9]{1,5}$/.test(k));
  if (!key) throw new WorkError("no_project", "projectId", "Give the project a short key first.");
  await c.query(`UPDATE ${s}.project SET key = $2 WHERE id = $1`, [projectId, key]);
  return key;
}

/**
 * The next number in a project's own series, shared by tasks and boards (docs/plans/boards.md §2):
 * one past the highest of either. Call inside the transaction, after the lock below.
 */
export async function nextNumber(c: Pick<pg.PoolClient, "query">, s: string, projectId: string | null): Promise<number> {
  await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lean.task:${projectId ?? "trial"}`]);
  const r = await c.query<{ n: number }>(
    `SELECT greatest((SELECT coalesce(max(n), 0) FROM ${s}.task WHERE project_id IS NOT DISTINCT FROM $1),
                     (SELECT coalesce(max(n), 0) FROM ${s}.board WHERE project_id IS NOT DISTINCT FROM $1)) + 1 AS n`,
    [projectId],
  );
  return r.rows[0]!.n;
}
const LIST_LIMIT = 300;

export class WorkError extends Error {
  readonly code: "not_found" | "bad_input" | "bad_state" | "no_agent" | "no_project" | "busy" | "not_yours";
  readonly field: string | null;
  constructor(code: WorkError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "WorkError";
    this.code = code;
    this.field = field;
  }
}

/** Which state may follow which. Done and dropped are the end. */
const NEXT: Record<TaskState, readonly TaskState[]> = {
  todo: ["doing", "dropped"],
  doing: ["review", "todo", "dropped"],
  review: ["doing", "done", "dropped"],
  done: [],
  dropped: [],
};
export const mayMove = (from: TaskState, to: TaskState) => NEXT[from].includes(to);

export type Face = { colour: string; ears: string } | null;
export interface TaskView {
  id: string;
  ref: string;
  title: string;
  goal: string;
  state: TaskState;
  mode: AgentMode | null;
  trial: boolean;
  project: { id: string; name: string; access: Level } | null;
  agent: { id: string; name: string; role: string; face: Face; mode: AgentMode; stage: string; paused: boolean } | null;
  chatId: string | null;
  note: string | null;
  createdBy: "owner" | "agent";
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
  /** A run of this task is open now (the run table, the one source of whether it works). */
  running: boolean;
  /** Its latest run, from the run table: how it ended and when; null before its first. */
  lastRun: { status: "running" | "done" | "failed" | "stopped" | "lost"; endedAt: string | null } | null;
  /** Its latest run ended without its Weemuu's say (the watchdog, a restart, a failure, the time limit): why, in the owner's words; null otherwise. */
  stop: TaskStop | null;
  /** Turns the gate gave it since it last stood still at this step (gate.ts stalls, at most MAX_NUDGES). */
  nudges: number;
  /** The gate's stall clock (gate.ts stalls): its step's start, its thread's last word or its last run's end, whichever is latest. */
  quietSince: string;
  plan: { revision: number; summary: string; steps: string[]; itemId: string | null; state: "open" | "yes" | "no" | "undone" | null } | null;
  handIn: HandInView | null;
  /**
   * The latest hand-in of each other repo the task changed and hasn't merged (a task may change
   * several, EAR-1 the app and its backend): Ship pushes and merges them with handIn, oldest first.
   */
  others: HandInView[];
  /** Where it is in the process (migration 131): its step, its path, since when. */
  step: Step;
  path: TaskPath;
  stepAt: string;
  /** A part's whole task, and where it is (a done part ships with it: stuck-work.md §6); null for a whole task. */
  parent: { ref: string; title: string; state: TaskState } | null;
  /** A whole task's parts, in order: where each is, who has it, and whether a run of it is open. */
  parts: { ref: string; title: string; step: Step; state: TaskState; agent: string | null; agentId: string | null; running: boolean; forOwner?: boolean }[];
  /** It starts when this one is handed in. */
  waitsFor: { ref: string; title: string; state: TaskState } | null;
  cameFrom: CameFrom | null;
  /** The gate owes it a turn: in its Weemuu's line (todo), or the step's new holder's (doing). */
  turnDue: boolean;
  /** A part's spec from the plan (135): its story, the design it builds, its APIs, its test criteria. */
  spec: PartSpec | null;
  /** A part the owner does (144): no Weemuu, no run; its For you card's Done finishes it. */
  forOwner: boolean;
  /** What the owner OK'd with the brief (lean/task-setup.ts); null until then, and on a part. */
  setup: TaskSetup | null;
  /** The Amplify build of its merge Weemuu follows (148, lean/amplify.ts); never its log. */
  amplify?: AmplifyFollowView | null;
}

/** Where a whole task goes live: the site in its brief, else where its Amplify app serves it. */
export const siteOf = (t: { setup?: TaskView["setup"]; amplify?: TaskView["amplify"] }): { url: string; host: string } | null => t.setup?.site ?? t.amplify?.site ?? null;

/** Why a run ended without its Weemuu's say: the watchdog (stuck, looping), its time limit, a restart (lost), a failure, a sign-out. */
export type StopCode = "stuck" | "looping" | "time_limit" | "lost" | "failed" | "signed_out";
export interface TaskStop {
  code: StopCode;
  /** In the owner's words, after "Stopped: ": "no progress for 45 min". */
  words: string;
  at: string | null;
}

/**
 * Why a task's latest run stopped, from its status and exit reason (runs/runner.ts, lean/watchdog.ts,
 * runs/store.ts markLost); null when it ran to its end, runs still, or the owner stopped or paused it.
 * The exit reason itself never leaves the server: only these fixed words do.
 */
export function stopOf(run: { status: string; endedAt: string | null; reason: string | null } | null): TaskStop | null {
  if (!run) return null;
  const why = run.reason ?? "";
  const at = run.endedAt;
  if (run.status === "lost") return { code: "lost", words: "the server restarted", at };
  if (run.status === "failed") return /signed out/i.test(why) ? { code: "signed_out", words: "Claude is signed out", at } : { code: "failed", words: "its run failed", at };
  if (run.status !== "stopped") return null;
  if (why.includes("watchdog: stuck")) {
    const m = /no progress for (\d+) minutes?/.exec(why);
    return { code: "stuck", words: `no progress for ${m ? m[1] : "45"} min`, at };
  }
  if (why.includes("watchdog: looping")) {
    const m = /the same step (\d+) times/.exec(why);
    return { code: "looping", words: `the same step ${m ? m[1] : "6"} times`, at };
  }
  if (why.includes("time limit")) return { code: "time_limit", words: "it ran past its time limit", at };
  return null;
}

/**
 * What Weemuu checks when the owner says a part for them is done (process.md §For you): the repo is
 * one Weemuu's GitHub App sees, or the site answers. Weemuu checks; the Weemuu never does.
 */
export type OwnerCheck = { kind: "repo_ready"; repo: string } | { kind: "site_up"; url: string };
/** What a part made from the picked design carries (migration 135); a part for the owner (144) its steps and check. */
export interface PartSpec {
  story: string;
  design: string | null;
  api: string | null;
  tests: string[];
  steps?: string[];
  check?: OwnerCheck | null;
}
/** One part as the plan names it: its title, spec and who builds it ("owner": the owner does it); after: the part (1-based, earlier in the list) it waits for. */
export interface PlannedPart extends PartSpec {
  title: string;
  who: string | null;
  after: number | null;
}

/** "owner" or "you" in a plan's who: a part the owner does. */
export const forOwner = (who: string | null): boolean => !!who && ["owner", "you", "the owner"].includes(who.trim().toLowerCase());
const REPO_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

/** A check as a plan names it: {repo_ready: "owner/name"} or {site_up: "https://…"}; null when none. */
export function ownerCheckOf(v: unknown, title: string): OwnerCheck | null {
  if (v === undefined || v === null) return null;
  const o = (typeof v === "object" ? v : {}) as Record<string, unknown>;
  // As the Weemuu sends it ({repo_ready: …}), or as a stored plan keeps it ({kind, repo}), read back at its OK.
  const repo = o.repo_ready ?? (o.kind === "repo_ready" ? o.repo : undefined);
  const site = o.site_up ?? (o.kind === "site_up" ? o.url : undefined);
  if (typeof repo === "string" && REPO_NAME.test(repo.trim())) return { kind: "repo_ready", repo: repo.trim() };
  if (typeof site === "string") {
    try {
      const u = new URL(site.trim());
      if (u.protocol === "https:" && !u.username && !u.password) return { kind: "site_up", url: u.toString() };
    } catch {
      // Not a URL: said below.
    }
  }
  throw new WorkError("bad_input", "parts", `${title}: check is {"repo_ready": "owner/name"} or {"site_up": "https://…"}.`);
}

const line = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/**
 * The parts of a plan or a split, checked: 2 to MAX_PARTS, each a title, a user story and 1 to 10 test criteria; the design
 * it builds and its APIs when it has them. Throws in words the Weemuu can act on.
 */
export function readParts(raw: unknown): PlannedPart[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_PARTS) throw new WorkError("bad_input", "parts", `parts: 2 to ${MAX_PARTS}, each {title, story, design, api, tests, who}.`);
  return raw.map((x, i) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const title = line(o.title, 200);
    if (!title) throw new WorkError("bad_input", "parts", `Part ${i + 1} needs a title.`);
    const who = line(o.who, 100);
    const after = o.after === undefined || o.after === null ? null : Number(o.after);
    if (after !== null && (!Number.isInteger(after) || after < 1 || after > i)) throw new WorkError("bad_input", "parts", `${title}: after is the number of an earlier part (1 to ${i}), the one it waits for.`);
    if (forOwner(who)) {
      // A part the owner does: why, the steps they take, and what Weemuu checks on their Done.
      const why = line(o.story, 600) ?? line(o.why, 600) ?? line(o.goal, 600);
      if (!why) throw new WorkError("bad_input", "parts", `${title}: say why the owner does it, in story.`);
      const steps = Array.isArray(o.steps) ? o.steps.map((v) => line(v, 300)).filter((v): v is string => !!v).slice(0, 10) : [];
      if (!steps.length) throw new WorkError("bad_input", "parts", `${title}: give the owner's steps in steps, an array of strings, one thing to do each, with the exact names and values ("Make the repo example-org/earnestio-web on GitHub, private, empty").`);
      return { title, story: why, design: null, api: null, tests: [], steps, check: ownerCheckOf(o.check, title), who: "owner", after };
    }
    const story = line(o.story, 600) ?? line(o.goal, 600);
    if (!story) throw new WorkError("bad_input", "parts", `${title}: give its user story in its own field, story ("As a …, I want …, so that …").`);
    const tests = Array.isArray(o.tests) ? o.tests.map((v) => line(v, 300)).filter((v): v is string => !!v).slice(0, 10) : [];
    // Not in goal or story as text: each criterion its own string in tests, so the tester ticks them one by one.
    if (!tests.length) throw new WorkError("bad_input", "parts", `${title}: give its test criteria in its own field, tests: an array of strings, one check each (["Shows today's golden hour", "Reads in 2 seconds on a phone"]). Not inside goal or story.`);
    return { title, story, design: line(o.design, 300), api: line(o.api, 1500), tests, who, after };
  });
}

/** A part's spec as words, for its goal and its Weemuu's turn. */
export function specWords(s: PartSpec): string {
  if (s.steps?.length) return [`Why: ${s.story}`, `The owner's steps:\n${s.steps.map((x, i) => `${i + 1}. ${x}`).join("\n")}`, ...(s.check ? [`Weemuu checks on Done: ${s.check.kind === "repo_ready" ? `its GitHub App sees ${s.check.repo}` : `${s.check.url} answers`}`] : [])].join("\n");
  return [`User story: ${s.story}`, ...(s.design ? [`Design: ${s.design}`] : []), ...(s.api ? [`APIs and data: ${s.api}`] : []), `Test criteria:\n${s.tests.map((x) => `- ${x}`).join("\n")}`].join("\n");
}
export interface HandInView {
  id: string;
  branch: string | null;
  commit: string | null;
  repo: string | null;
  files: { path: string; added: number | null; removed: number | null }[];
  moreFiles: boolean;
  /** docs: what the hand-in changed in the design system and the docs (the house rule, 2 Dec); older hand-ins have none. */
  report: { changed: string; howToCheck: string; docs?: string };
  pushedBranch: string | null;
  pr: { number: number; url: string } | null;
  failed: { code: string; reason: string; at: string; tries: number } | null;
  /** The latest check on this machine (lean/checks.ts), when the repo is checked here. */
  machineCheck: MachineCheck | null;
  mergedAt: string | null;
  at: string;
}

export interface WorkDeps {
  pool: pg.Pool;
  schema: string;
  /** Needs you (lean/items.ts): what a Weemuu raises on its task. */
  items?: Pick<LeanItems, "raise"> | null;
  now?: () => number;
}

type Row = {
  id: string; ref: string; title: string; goal: string; state: TaskState; mode: AgentMode | null; trial: boolean; project_id: string | null; project_name: string | null; access: Level | null;
  agent_id: string | null; agent_name: string | null; agent_role: string | null; agent_face: Face; agent_mode: AgentMode | null; agent_stage: string | null; agent_paused: boolean | null;
  chat_id: string | null; note: string | null; created_by: "owner" | "agent"; created_at: Date; updated_at: Date; ended_at: Date | null; running: boolean;
  last_run: { status: NonNullable<TaskView["lastRun"]>["status"]; ended_at: string | null; exit_reason: string | null } | null;
  nudges: number; quiet_since: Date;
  plan: { revision: number; summary: string; steps: string[] | null; item_id: string | null; state: "open" | "yes" | "no" | "undone" | null } | null;
  others: NonNullable<Row["hand_in"]>[] | null;
  hand_in: { id: string; branch: string | null; commit: string | null; repo: string | null; files: HandInView["files"]; more_files: boolean; report: HandInView["report"]; pushed_branch: string | null; pr_number: number | null; pr_url: string | null; failed: HandInView["failed"]; machine_check: MachineCheck | null; merged_at: string | null; created_at: string } | null;
  step: Step; path: TaskPath; step_at: Date; came_from: CameFrom | null; turn_due: boolean; spec: PartSpec | null; for_owner: boolean; setup: TaskSetup | null; amplify: (AmplifyFollowView & Record<string, unknown>) | null;
  parent: { ref: string; title: string; state: TaskState } | null;
  parts: { ref: string; title: string; step: Step; state: TaskState; agent: string | null; agentId: string | null; running: boolean; forOwner?: boolean }[] | null;
  waits_for: { ref: string; title: string; state: TaskState } | null;
};

const str = (v: unknown, field: string, max: number, min = 1): string => {
  if (typeof v !== "string" || v.trim().length < min || v.length > max) throw new WorkError("bad_input", field);
  return v.trim();
};
const opt = (v: unknown, field: string, max: number): string | null => (v === undefined || v === null || v === "" ? null : str(v, field, max));

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A body's cameFrom, checked; null when there is none or it doesn't fit. */
function cameFromOf(v: unknown): CameFrom | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const kinds: CameFrom["kind"][] = ["coffee", "proposal", "check", "owner", "part"];
  if (!kinds.includes(o.kind as CameFrom["kind"])) return null;
  const id = (x: unknown) => (typeof x === "string" && UUID.test(x) ? x : null);
  const ref = typeof o.taskRef === "string" && TASK_REF.test(o.taskRef) ? o.taskRef : null;
  return { kind: o.kind as CameFrom["kind"], ...(id(o.chatId) ? { chatId: id(o.chatId) } : {}), ...(id(o.itemId) ? { itemId: id(o.itemId) } : {}), ...(ref ? { taskRef: ref } : {}) };
}

export function createWork(d: WorkDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;

  const SELECT = `SELECT t.id, t.ref, t.title, t.goal, t.state, t.mode, t.trial, t.project_id, p.name AS project_name, p.access,
            t.agent_id, a.name AS agent_name, a.role AS agent_role, a.face AS agent_face, a.mode AS agent_mode, a.stage AS agent_stage, a.paused_at IS NOT NULL AS agent_paused,
            t.chat_id, t.note, t.created_by, t.created_at, t.updated_at, t.ended_at,
            EXISTS (SELECT 1 FROM ${s}.run r WHERE r.task_id = t.id AND r.status = 'running') AS running,
            (SELECT json_build_object('status', r.status, 'ended_at', r.ended_at, 'exit_reason', r.exit_reason) FROM ${s}.run r WHERE r.task_id = t.id ORDER BY r.started_at DESC LIMIT 1) AS last_run,
            t.nudges,
            greatest(t.step_at, coalesce((SELECT max(m.created_at) FROM ${s}.message m WHERE m.chat_id = t.chat_id), t.step_at),
                     coalesce((SELECT max(r.ended_at) FROM ${s}.run r WHERE r.task_id = t.id), t.step_at)) AS quiet_since,
            (SELECT json_build_object('revision', pl.revision, 'summary', pl.summary, 'item_id', pl.item_id, 'state', i.state,
                    'steps', (SELECT json_agg(st.title ORDER BY st.n) FROM ${s}.step st WHERE st.plan_id = pl.id))
               FROM ${s}.plan pl LEFT JOIN ${s}.item i ON i.id = pl.item_id WHERE pl.task_id = t.id ORDER BY pl.revision DESC LIMIT 1) AS plan,
            (SELECT row_to_json(h) FROM (SELECT id, branch, commit, repo, files, more_files, report, pushed_branch, pr_number, pr_url, failed, machine_check, merged_at, created_at
               FROM ${s}.hand_in WHERE task_id = t.id ORDER BY created_at DESC LIMIT 1) h) AS hand_in,
            (SELECT json_agg(o ORDER BY o.created_at) FROM (SELECT DISTINCT ON (lower(hi.repo)) hi.id, hi.branch, hi.commit, hi.repo, hi.files, hi.more_files, hi.report, hi.pushed_branch, hi.pr_number, hi.pr_url, hi.failed, hi.machine_check, hi.merged_at, hi.created_at
               FROM ${s}.hand_in hi WHERE hi.task_id = t.id AND hi.commit IS NOT NULL
                 AND lower(hi.repo) IS DISTINCT FROM (SELECT lower(l.repo) FROM ${s}.hand_in l WHERE l.task_id = t.id ORDER BY l.created_at DESC LIMIT 1)
               ORDER BY lower(hi.repo), hi.created_at DESC) o WHERE o.merged_at IS NULL) AS others,
            t.step, t.path, t.step_at, t.came_from, t.turn_due, t.spec, t.for_owner, t.setup, t.amplify,
            (SELECT json_build_object('ref', pt.ref, 'title', pt.title, 'state', pt.state) FROM ${s}.task pt WHERE pt.id = t.parent_id) AS parent,
            (SELECT json_agg(json_build_object('ref', c.ref, 'title', c.title, 'step', c.step, 'state', c.state, 'agent', ca.name, 'agentId', c.agent_id, 'forOwner', c.for_owner,
                    'running', EXISTS (SELECT 1 FROM ${s}.run cr WHERE cr.task_id = c.id AND cr.status = 'running')) ORDER BY c.part_n)
               FROM ${s}.task c LEFT JOIN ${s}.agent ca ON ca.id = c.agent_id WHERE c.parent_id = t.id) AS parts,
            (SELECT json_build_object('ref', w.ref, 'title', w.title, 'state', w.state) FROM ${s}.task w WHERE w.id = t.waits_for_id) AS waits_for
       FROM ${s}.task t LEFT JOIN ${s}.project p ON p.id = t.project_id LEFT JOIN ${s}.agent a ON a.id = t.agent_id`;

  const handInOf = (h: NonNullable<Row["hand_in"]>): HandInView => ({
    id: h.id,
    branch: h.branch,
    commit: h.commit,
    repo: h.repo,
    files: h.files,
    moreFiles: h.more_files,
    report: h.report,
    pushedBranch: h.pushed_branch,
    pr: h.pr_number && h.pr_url ? { number: h.pr_number, url: h.pr_url } : null,
    failed: h.failed,
    machineCheck: h.machine_check ?? null,
    mergedAt: h.merged_at ? new Date(h.merged_at).toISOString() : null,
    at: new Date(h.created_at).toISOString(),
  });
  const view = (r: Row): TaskView => ({
    id: r.id,
    ref: r.ref,
    title: r.title,
    goal: r.goal,
    state: r.state,
    mode: r.mode,
    trial: r.trial,
    project: r.project_id ? { id: r.project_id, name: r.project_name ?? "", access: r.access ?? "read" } : null,
    agent: r.agent_id ? { id: r.agent_id, name: r.agent_name ?? "", role: roleById(r.agent_role ?? "")?.label ?? r.agent_role ?? "", face: r.agent_face, mode: r.agent_mode ?? "manual", stage: r.agent_stage ?? "live", paused: !!r.agent_paused } : null,
    chatId: r.chat_id,
    note: r.note,
    createdBy: r.created_by,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    endedAt: r.ended_at?.toISOString() ?? null,
    running: r.running,
    lastRun: r.last_run ? { status: r.last_run.status, endedAt: r.last_run.ended_at ? new Date(r.last_run.ended_at).toISOString() : null } : null,
    stop: r.last_run ? stopOf({ status: r.last_run.status, endedAt: r.last_run.ended_at ? new Date(r.last_run.ended_at).toISOString() : null, reason: r.last_run.exit_reason }) : null,
    nudges: r.nudges ?? 0,
    quietSince: new Date(r.quiet_since).toISOString(),
    plan: r.plan ? { revision: r.plan.revision, summary: r.plan.summary, steps: r.plan.steps ?? [], itemId: r.plan.item_id, state: r.plan.state ?? null } : null,
    handIn: r.hand_in ? handInOf(r.hand_in) : null,
    others: (r.others ?? []).map(handInOf),
    step: r.step,
    path: r.path,
    stepAt: r.step_at.toISOString(),
    parent: r.parent,
    parts: r.parts ?? [],
    waitsFor: r.waits_for,
    cameFrom: r.came_from,
    turnDue: r.turn_due,
    spec: r.spec ?? null,
    forOwner: r.for_owner,
    setup: r.setup,
    amplify: r.amplify && typeof r.amplify.status === "string" ? { status: r.amplify.status, jobId: r.amplify.jobId ?? null, appName: r.amplify.appName, branch: r.amplify.branch, site: r.amplify.site } : null,
  });

  async function rows(where: string, args: unknown[], c: Pick<pg.Pool, "query"> = d.pool): Promise<TaskView[]> {
    return (await c.query<Row>(`${SELECT} WHERE ${where}`, args)).rows.map(view);
  }

  async function get(ref: string, c: Pick<pg.Pool, "query"> = d.pool): Promise<TaskView> {
    const r = typeof ref === "string" ? ref.toUpperCase() : "";
    if (!TASK_REF.test(r)) throw new WorkError("not_found");
    const t = (await rows("t.ref = $1", [r], c))[0];
    if (!t) throw new WorkError("not_found");
    return t;
  }

  async function byId(id: string, c: Pick<pg.Pool, "query"> = d.pool): Promise<TaskView> {
    if (!UUID.test(id)) throw new WorkError("not_found");
    const t = (await rows("t.id = $1", [id], c))[0];
    if (!t) throw new WorkError("not_found");
    return t;
  }

  const entry = (action: string, t: { id: string; ref: string }, summary: string, details: Record<string, unknown>, who: { actorType: "owner" | "agent" | "system"; agentId?: string | null; runId?: string | null }): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: who.actorType,
    actorId: who.actorType === "agent" ? (who.agentId ?? null) : who.actorType === "system" ? "weemuu" : null,
    agentId: who.agentId ?? null,
    runId: who.runId ?? null,
    taskId: null,
    action,
    targetType: "task",
    targetId: t.ref,
    summary: summary.slice(0, 300),
    details: { taskId: t.id, ...details },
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

  /** The project's key, made from its name the first time a task is named in it. */
  const keyOf = (c: pg.PoolClient, projectId: string) => projectKey(c, s, projectId);

  /**
   * A new task: its ref, and its thread with its Weemuu in it. `trial`: a hire's first small task,
   * before Go live, with no project. The owner makes one at Work; a Weemuu's proposal becomes
   * one on the owner's yes (propose_task).
   */
  async function create(body: Record<string, unknown>, by: { actorType: "owner" | "agent"; agentId?: string | null; runId?: string | null } = { actorType: "owner" }): Promise<TaskView> {
    const title = str(body.title, "title", MAX_TITLE);
    const goal = opt(body.goal, "goal", MAX_GOAL) ?? "";
    const trial = body.trial === true;
    const projectId = trial ? null : body.projectId;
    if (!trial && (typeof projectId !== "string" || !UUID.test(projectId))) throw new WorkError("bad_input", "projectId");
    const agentId = body.agentId ?? null;
    if (agentId !== null && (typeof agentId !== "string" || !UUID.test(agentId))) throw new WorkError("bad_input", "agentId");
    if (trial && agentId === null) throw new WorkError("bad_input", "agentId");
    const mode = body.mode ?? null;
    if (mode !== null && !isAgentMode(mode)) throw new WorkError("bad_input", "mode");
    const path: TaskPath = body.path === "small" ? "small" : "full";
    const cameFrom = cameFromOf(body.cameFrom);
    const waitsForRef = body.waitsFor === undefined || body.waitsFor === null ? null : str(body.waitsFor, "waitsFor", 12).toUpperCase();
    const id = await inTx(async (c) => {
      const waitsFor = waitsForRef ? ((await c.query<{ id: string }>(`SELECT id FROM ${s}.task WHERE ref = $1`, [waitsForRef])).rows[0]?.id ?? null) : null;
      if (waitsForRef && !waitsFor) throw new WorkError("bad_input", "waitsFor");
      if (agentId) {
        const a = (await c.query<{ stage: string; name: string }>(`SELECT stage, name FROM ${s}.agent WHERE id = $1`, [agentId])).rows[0];
        if (a && isBob(a.name)) throw new WorkError("no_agent", "agentId", BOB_NO_TASK);
        // A task is a live Weemuu's; a trial is a hire's, before Go live.
        if (!a || (trial ? !["hired", "trial"].includes(a.stage) : a.stage !== "live")) throw new WorkError("no_agent", "agentId", trial ? "Only a hire not yet live takes a trial." : "Only a Weemuu on the team takes a task.");
      }
      const key = projectId ? await keyOf(c, projectId as string) : TRIAL_KEY;
      // One number after another, per project, shared with boards (the advisory lock keeps two creates apart).
      const n = await nextNumber(c, s, projectId as string | null);
      const ref = `${key}-${n}`;
      const chat = (await c.query<{ id: string }>(`INSERT INTO ${s}.chat (title, titled, project_id, task_ref, mode) VALUES ($1, true, $2, $3, $4) RETURNING id`, [`${ref} · ${title}`.slice(0, 120), projectId, ref, mode])).rows[0]!.id;
      if (agentId) await c.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0)`, [chat, agentId]);
      const tid = (await c.query<{ id: string }>(
        `INSERT INTO ${s}.task (ref, project_id, n, title, goal, agent_id, mode, trial, chat_id, created_by, path, came_from, waits_for_id, turn_due) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
        [ref, projectId, n, title, goal, agentId, mode, trial, chat, by.actorType === "agent" ? "agent" : "owner", trial ? "small" : path, cameFrom ? JSON.stringify(cameFrom) : null, waitsFor, !trial && body.queued === true],
      )).rows[0]!.id;
      await appendInTransaction(c, [entry("task.created", { id: tid, ref }, `${ref} made: ${title}`, { projectId, agentId, trial }, by)]);
      return tid;
    });
    return byId(id);
  }

  /**
   * Moves a task on. Done or dropped also closes its threads and ends the writes it was allowed
   * on servers, in the same transaction. `from`: only when it is still in one of these states.
   */
  async function setState(ref: string, to: TaskState, by: { actorType: "owner" | "agent" | "system"; agentId?: string | null; runId?: string | null }, o: { note?: string | null; from?: readonly TaskState[] } = {}): Promise<TaskView> {
    if (!(TASK_STATES as readonly string[]).includes(to)) throw new WorkError("bad_input", "state");
    const note = o.note === undefined ? undefined : opt(o.note, "note", 4000);
    return inTx(async (c) => {
      const t = await get(ref, c);
      await c.query(`SELECT 1 FROM ${s}.task WHERE id = $1 FOR UPDATE`, [t.id]);
      const cur = (await c.query<{ state: TaskState }>(`SELECT state FROM ${s}.task WHERE id = $1`, [t.id])).rows[0]!.state;
      if (cur === to) return get(ref, c);
      if (!mayMove(cur, to) || (o.from && !o.from.includes(cur))) throw new WorkError("bad_state", "state", `${t.ref} is ${cur}; it can't go to ${to}.`);
      const end = to === "done" || to === "dropped";
      await c.query(`UPDATE ${s}.task SET state = $2, updated_at = $3, ended_at = $4${note !== undefined ? ", note = $5" : ""} WHERE id = $1`, [t.id, to, new Date(now()), end ? new Date(now()) : null, ...(note !== undefined ? [note] : [])]);
      const log: NewEntry[] = [entry(`task.${to}`, t, `${t.ref} ${cur} → ${to}${note ? `: ${note}` : ""}`, { from: cur, to, ...(note ? { note } : {}) }, by)];
      if (end) {
        const closed = await c.query(`UPDATE ${s}.chat SET closed_at = $2 WHERE task_ref = $1 AND closed_at IS NULL`, [t.ref, new Date(now())]);
        const ended = await c.query<{ connection_id: string; agent_id: string }>(`UPDATE ${s}."grant" SET ended_at = $2 WHERE scope = $1 AND ended_at IS NULL RETURNING connection_id, agent_id`, [t.ref, new Date(now())]);
        for (const g of ended.rows)
          log.push({ ...entry("grant.task_ended", t, `A write allowed for ${t.ref} ended: the task is ${to}`, { agentId: g.agent_id, scope: t.ref, why: to }, { actorType: "system" }), targetType: "connection", targetId: g.connection_id });
        log[0]!.details = { ...(log[0]!.details as Record<string, unknown>), threadsClosed: closed.rowCount ?? 0, grantsEnded: ended.rowCount ?? 0 };
      }
      await appendInTransaction(c, log);
      return get(ref, c);
    });
  }

  /**
   * The owner's words in a shipped task's thread (EAR-1, 8 Dec: "after that, what I say in this
   * thread is a fix you make"): the whole task opens again at build, waiting for one new part,
   * "EAR-1.7: what you said", which starts at build with the owner's words as its goal and goes
   * through verify and Ship as any part does. The one way out of done, and only the owner's: the
   * Allows that ended with the task stay ended, so a server write asks again.
   */
  async function reopenForFix(ref: string, words: string, builderId: string | null): Promise<{ task: TaskView; part: TaskView }> {
    const said = str(words, "words", MAX_GOAL);
    const first = await get(ref);
    const rootRef = first.parent?.ref ?? first.ref;
    await inTx(async (c) => {
      const t = await get(rootRef, c);
      await c.query(`SELECT 1 FROM ${s}.task WHERE id = $1 FOR UPDATE`, [t.id]);
      const cur = (await c.query<{ state: TaskState }>(`SELECT state FROM ${s}.task WHERE id = $1`, [t.id])).rows[0]!.state;
      if (cur !== "done") throw new WorkError("bad_state", "state", `${t.ref} is ${cur}: say it in its thread as it is.`);
      if (t.trial || !t.project) throw new WorkError("bad_state", null, "A trial isn't fixed after it ends.");
      const at = new Date(now());
      await c.query(`UPDATE ${s}.task SET state = 'doing', ended_at = NULL, note = NULL, step = 'build', step_at = $2, agent_id = NULL, turn_due = false, nudges = 0, updated_at = $2 WHERE id = $1`, [t.id, at]);
      if (t.chatId) await c.query(`UPDATE ${s}.chat SET closed_at = NULL, last_activity_at = $2 WHERE id = $1`, [t.chatId, at]);
      await appendInTransaction(c, [entry("task.reopened", t, `${t.ref} done → doing: the owner asked for a fix after it shipped`, { from: "done", to: "doing", words: said.slice(0, 600) }, { actorType: "owner" })]);
    });
    const plain = said.replace(/\s+/g, " ").trim();
    const title = `What you said: ${plain.length > 60 ? `${plain.slice(0, 57).trimEnd()}…` : plain}`;
    const part = await createPart(rootRef, { title, goal: said, agentId: builderId, step: "build", queued: true, said: "A fix from what the owner said after it shipped" }, { actorType: "owner" });
    return { task: await get(rootRef), part };
  }

  /**
   * A handoff (docs/plans/process.md): the task moves to `step`, held by `agentId` (the step's owner,
   * who joins its thread), logged as task.step, with one quiet line in the thread saying who has it
   * now and what was passed on. `path` may change at the brief (small skips design and plan).
   */
  async function setStep(ref: string, step: Step, by: { actorType: "owner" | "agent" | "system"; agentId?: string | null; runId?: string | null }, o: { agentId?: string | null; note?: string | null; path?: TaskPath; due?: boolean } = {}): Promise<TaskView> {
    if (!isStep(step)) throw new WorkError("bad_input", "step");
    const note = o.note === undefined || o.note === null ? null : str(o.note, "note", 600);
    return inTx(async (c) => {
      const t = await get(ref, c);
      await c.query(`SELECT 1 FROM ${s}.task WHERE id = $1 FOR UPDATE`, [t.id]);
      const to = o.agentId === undefined ? (t.agent?.id ?? null) : o.agentId;
      if (to !== null && !UUID.test(to)) throw new WorkError("bad_input", "agentId");
      const who = to ? (await c.query<{ name: string; stage: string }>(`SELECT name, stage FROM ${s}.agent WHERE id = $1`, [to])).rows[0] : null;
      if (to && (!who || who.stage !== "live")) throw new WorkError("no_agent", "agentId");
      const same = t.step === step;
      await c.query(`UPDATE ${s}.task SET step = $2, step_at = CASE WHEN $6 THEN step_at ELSE $3 END, agent_id = $4, updated_at = $3, turn_due = $5, nudges = CASE WHEN $6 THEN nudges ELSE 0 END${o.path ? ", path = $7" : ""} WHERE id = $1`, [t.id, step, new Date(now()), to, o.due ?? t.turnDue, same, ...(o.path ? [o.path] : [])]);
      if (to && t.chatId) await c.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, (SELECT coalesce(max(position), -1) + 1 FROM ${s}.chat_member WHERE chat_id = $1)) ON CONFLICT DO NOTHING`, [t.chatId, to]);
      const from = t.step;
      const words = `${t.ref}: ${same ? cap(step) : `${cap(from)} → ${cap(step)}`}${who ? `, ${who.name} has it` : to === null ? ", waiting for its parts" : ""}${note ? `. "${note}"` : ""}`;
      if (t.chatId) {
        await c.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'note', $2)`, [t.chatId, words.slice(0, 1000)]);
        await c.query(`UPDATE ${s}.chat SET last_activity_at = now() WHERE id = $1`, [t.chatId]);
      }
      await appendInTransaction(c, [entry("task.step", t, words, { from, to: step, agentId: to, ...(o.path ? { path: o.path } : {}), ...(note ? { note } : {}) }, by)]);
      return get(ref, c);
    });
  }

  /**
   * A part of a whole task (docs/plans/process.md): EAR-1.1, under EAR-1, in its project, with its
   * own thread (a line in the whole task's says so), owner and goal; one level only, at most MAX_PARTS. It starts at `step` (build by
   * default: the whole task's brief, design and plan are its own).
   */
  async function createPart(parentRef: string, body: Record<string, unknown> & { spec?: PartSpec | null }, by: { actorType: "owner" | "agent" | "system"; agentId?: string | null; runId?: string | null }): Promise<TaskView> {
    const title = str(body.title, "title", MAX_TITLE);
    const spec = body.spec ?? null;
    // A part made from the plan: its goal is its user story (the rest of its spec is on the record).
    const goal = opt(body.goal, "goal", MAX_GOAL) ?? spec?.story ?? "";
    const owner = body.forOwner === true;
    const agentId = owner ? null : (body.agentId ?? null);
    if (agentId !== null && (typeof agentId !== "string" || !UUID.test(agentId))) throw new WorkError("bad_input", "agentId");
    const waitsForRef = typeof body.waitsFor === "string" && TASK_REF.test(body.waitsFor) ? body.waitsFor : null;
    const step = body.step === undefined ? "build" : body.step;
    if (!isStep(step)) throw new WorkError("bad_input", "step");
    const id = await inTx(async (c) => {
      const p = await get(parentRef, c);
      if (p.parent) throw new WorkError("bad_state", null, `${p.ref} is a part already; parts have no parts.`);
      if (p.trial || !p.project) throw new WorkError("bad_state", null, "A trial has no parts.");
      await c.query(`SELECT 1 FROM ${s}.task WHERE id = $1 FOR UPDATE`, [p.id]);
      const k = ((await c.query<{ n: number }>(`SELECT coalesce(max(part_n), 0) + 1 AS n FROM ${s}.task WHERE parent_id = $1`, [p.id])).rows[0]!.n);
      if (k > MAX_PARTS) throw new WorkError("bad_state", null, `${p.ref} has ${MAX_PARTS} parts already.`);
      if (agentId) {
        const a = (await c.query<{ stage: string; name: string }>(`SELECT stage, name FROM ${s}.agent WHERE id = $1`, [agentId])).rows[0];
        if (!a || a.stage !== "live" || isBob(a.name)) throw new WorkError("no_agent", "agentId");
      }
      const ref = `${p.ref}.${k}`;
      const n = Number(p.ref.split("-")[1]!.split(".")[0]);
      // Its own thread (parts run side by side; a thread runs one reply at a time), and a line in the whole task's.
      const chat = (await c.query<{ id: string }>(`INSERT INTO ${s}.chat (title, titled, project_id, task_ref, mode) VALUES ($1, true, $2, $3, $4) RETURNING id`, [`${ref} · ${title}`.slice(0, 120), p.project.id, ref, p.mode])).rows[0]!.id;
      if (agentId) await c.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0)`, [chat, agentId]);
      const name = agentId ? ((await c.query<{ name: string }>(`SELECT name FROM ${s}.agent WHERE id = $1`, [agentId])).rows[0]?.name ?? null) : null;
      const said = typeof body.said === "string" && body.said.trim() ? `. ${body.said.trim()}` : "";
      if (p.chatId) await c.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'note', $2)`, [p.chatId, `${ref}: ${title}${owner ? ", for the owner" : name ? `, ${name} has it` : ""}${said}`.slice(0, 1000)]);
      const tid = (await c.query<{ id: string }>(
        `INSERT INTO ${s}.task (ref, project_id, n, title, goal, agent_id, mode, chat_id, created_by, path, step, parent_id, part_n, came_from, turn_due, spec, for_owner, waits_for_id, state)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, (SELECT id FROM ${s}.task WHERE ref = $18 AND parent_id = $12), $19) RETURNING id`,
        [ref, p.project.id, n, title, goal, agentId, p.mode, chat, by.actorType === "agent" ? "agent" : "owner", p.path, step, p.id, k, JSON.stringify({ kind: "part", ...(p.chatId ? { chatId: p.chatId } : {}) }), !owner && body.queued === true, spec ? JSON.stringify(spec) : null, owner, waitsForRef, owner ? "doing" : "todo"],
      )).rows[0]!.id;
      await appendInTransaction(c, [entry("task.created", { id: tid, ref }, `${ref} made: ${title} (part of ${p.ref})`, { projectId: p.project.id, agentId, parent: p.ref }, by)]);
      return tid;
    });
    return byId(id);
  }

  /** A part for the owner, done: its For you card's Done passed its check (lean/gate.ts onAnswer). */
  async function ownerDid(ref: string): Promise<TaskView> {
    return inTx(async (c) => {
      const t = await get(ref, c);
      if (!t.forOwner) throw new WorkError("bad_state", null, `${t.ref} isn't a part for the owner.`);
      if (t.state === "done") return t;
      const at = new Date(now());
      await c.query(`UPDATE ${s}.task SET state = 'done', updated_at = $2, ended_at = $2 WHERE id = $1`, [t.id, at]);
      await c.query(`UPDATE ${s}.chat SET closed_at = $2 WHERE task_ref = $1 AND closed_at IS NULL`, [t.ref, at]);
      if (t.parent) {
        const parent = (await c.query<{ chat_id: string | null }>(`SELECT chat_id FROM ${s}.task WHERE ref = $1`, [t.parent.ref])).rows[0];
        if (parent?.chat_id) await c.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'note', $2)`, [parent.chat_id, `${t.ref}: the owner did it. ${t.title}`.slice(0, 1000)]);
      }
      await appendInTransaction(c, [entry("task.done", t, `The owner did ${t.ref}: ${t.title}`, { from: t.state, to: "done", forOwner: true }, { actorType: "owner" })]);
      return get(ref, c);
    });
  }

  /** Whether the gate owes the task a turn (lean/gate.ts tick). */
  async function due(ref: string, v: boolean): Promise<void> {
    await d.pool.query(`UPDATE ${s}.task SET turn_due = $2 WHERE ref = $1`, [ref.toUpperCase(), v]);
  }

  /**
   * The turns a restart took (runs/store.ts markLost): a lost task run that was its holder's turn
   * makes that turn owed again (turn_due), so the gate's tick gives it as usual, at any step,
   * the live check after Ship too. Not when its step moved on or changed hands since the run
   * started (that move gave the next turn), the task isn't doing, or an ask of it waits for the
   * owner (the answer resumes it: no second ask). Once per run, logged. The refs given back.
   */
  async function turnsBack(runIds: readonly string[]): Promise<string[]> {
    if (!runIds.length) return [];
    const { rows } = await d.pool.query<{ id: string; ref: string; run_id: string; agent_id: string }>(
      `SELECT t.id, t.ref, r.id AS run_id, r.agent_id FROM ${s}.run r JOIN ${s}.task t ON t.id = r.task_id
        WHERE r.id = ANY($1::uuid[]) AND r.status = 'lost' AND r.kind = 'task'
          AND t.state = 'doing' AND NOT t.trial AND NOT t.turn_due AND t.agent_id = r.agent_id AND t.chat_id IS NOT NULL
          AND t.step_at <= r.started_at
          AND NOT EXISTS (SELECT 1 FROM audit_event a WHERE a.source = 'crew' AND a.source_id = 'turn_back:' || r.id::text)
          AND NOT EXISTS (SELECT 1 FROM ${s}.item i WHERE (i.task_ref = t.ref OR i.chat_id = t.chat_id) AND (i.state = 'open' OR i.resume_due))`,
      [runIds],
    );
    const back: string[] = [];
    for (const r of rows) {
      await inTx(async (c) => {
        const up = await c.query(`UPDATE ${s}.task SET turn_due = true WHERE id = $1 AND NOT turn_due AND state = 'doing'`, [r.id]);
        if (!up.rowCount) return;
        await appendInTransaction(c, [{ ...entry("task.turn_back", r, `${r.ref}: its turn came back: Weemuu restarted while it ran`, { runId: r.run_id }, { actorType: "system", agentId: r.agent_id }), sourceId: `turn_back:${r.run_id}` }]);
        back.push(r.ref);
      });
    }
    return back;
  }

  /** The task a running Weemuu's run is for, and that it is that Weemuu's. */
  async function ofRun(caller: { runId: string; agentId: string }): Promise<TaskView> {
    const r = (await d.pool.query<{ task_id: string | null }>(`SELECT task_id FROM ${s}.run WHERE id = $1 AND agent_id = $2 AND status = 'running'`, [caller.runId, caller.agentId])).rows[0];
    if (!r?.task_id) throw new WorkError("not_yours", null, "This run isn't on a task. Use it from a task only.");
    const t = await byId(r.task_id);
    if (t.agent?.id !== caller.agentId) throw new WorkError("not_yours", null, "This task isn't yours.");
    return t;
  }

  return {
    get,
    turnsBack,
    ownerDid,
    byId,
    create,
    setState,
    setStep,
    createPart,
    reopenForFix,
    due,
    ofRun,

    /** Work's rows: open tasks first, newest change first, then the latest finished. */
    async list(): Promise<{ open: TaskView[]; finished: TaskView[]; finishedTotal: number }> {
      const open = await rows(`t.state IN ('todo', 'doing', 'review') AND NOT t.trial ORDER BY t.updated_at DESC, t.id LIMIT ${LIST_LIMIT}`, []);
      const finished = await rows(`t.state IN ('done', 'dropped') AND NOT t.trial ORDER BY t.ended_at DESC, t.id LIMIT 50`, []);
      const total = (await d.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.task WHERE state IN ('done', 'dropped') AND NOT trial`)).rows[0]!.n;
      return { open, finished, finishedTotal: total };
    },

    /**
     * The @ list's records (GET /api/names/records): tasks whose ref or a word of whose title starts
     * with `q`, refs first, open before finished, at most `limit`. Trials are never named.
     */
    async find(q: string, limit = 7): Promise<{ ref: string; title: string; projectId: string | null }[]> {
      const k = q.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`);
      if (!k) return [];
      const r = await d.pool.query<{ ref: string; title: string; project_id: string | null }>(
        `SELECT ref, title, project_id FROM ${s}.task
          WHERE NOT trial AND (lower(ref) LIKE ($1 || '%') OR lower(title) LIKE ($1 || '%') OR lower(title) LIKE ('% ' || $1 || '%'))
          ORDER BY (lower(ref) LIKE ($1 || '%')) DESC, (state IN ('todo', 'doing', 'review')) DESC, updated_at DESC, id
          LIMIT $2`,
        [k, Math.max(1, Math.min(limit, 20))],
      );
      return r.rows.map((x) => ({ ref: x.ref, title: x.title, projectId: x.project_id }));
    },

    /**
     * What each open ask waits for, oldest first, by task ref (Work's faces say it: "Plan waits for
     * your OK"): the item's kind, a plan with a setup as "brief", a stop's question as "stopped".
     */
    async askKinds(): Promise<Map<string, string[]>> {
      const out = new Map<string, string[]>();
      const r = await d.pool.query<{ ref: string; kind: string }>(
        `SELECT task_ref AS ref, CASE WHEN kind = 'plan' AND payload ? 'setup' THEN 'brief' WHEN kind = 'question' AND payload ? 'stopped' THEN 'stopped' ELSE kind END AS kind
           FROM ${s}.item WHERE state IN ('open', 'undone') AND task_ref IS NOT NULL ORDER BY created_at, id`,
      );
      for (const x of r.rows) out.set(x.ref, [...(out.get(x.ref) ?? []), x.kind]);
      return out;
    },

    /** A hire's trials, newest first. */
    async trialsOf(agentId: string): Promise<TaskView[]> {
      if (!UUID.test(agentId)) return [];
      return rows(`t.trial AND t.agent_id = $1 ORDER BY t.created_at DESC LIMIT 10`, [agentId]);
    },

    /** The task's items (open and answered), for the record. */
    async itemsOf(ref: string): Promise<string[]> {
      return (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.item WHERE task_ref = $1 ORDER BY created_at, id`, [ref])).rows.map((r) => r.id);
    },

    /** What happened: the task log's lines about this task, oldest first. */
    /**
     * What happened on the task, oldest first, one owner's line per moment (task-trail.ts). Its own
     * events by its id, never its ref: a ref can name an earlier task in the log (one made and
     * removed before), and its asks by the items it has now.
     */
    async trail(ref: string): Promise<{ at: string; summary: string }[]> {
      const t = await get(ref);
      const items = (await d.pool.query<{ id: string; kind: string; title: string; server: string | null; agent: string | null }>(
        `SELECT i.id, i.kind, i.title, i.payload->>'server' AS server, a.name AS agent FROM ${s}.item i LEFT JOIN ${s}.agent a ON a.id = i.agent_id WHERE i.task_ref = $1 AND i.created_at >= $2`,
        [t.ref, new Date(t.createdAt)],
      )).rows;
      const r = await d.pool.query<{ at: Date; action: string; target_type: string | null; target_id: string | null; summary: string; details: Record<string, unknown> | null; actor_type: string }>(
        `SELECT at, action, target_type, target_id, summary, details, actor_type FROM audit_event
          WHERE (target_type = 'task' AND target_id = $1 AND details->>'taskId' = $2) OR (target_type = 'item' AND target_id = ANY($3::text[]))
          ORDER BY seq LIMIT 400`,
        [t.ref, t.id, items.map((i) => i.id)],
      );
      return taskTrail(
        r.rows.map((x) => ({ at: new Date(x.at).toISOString(), action: x.action, targetType: x.target_type, targetId: x.target_id, summary: x.summary, details: x.details, actorType: x.actor_type })),
        items,
        t.agent?.name ?? "Its Weemuu",
      );
    },

    /**
     * The times the owner stepped in on a task and its parts since it started (or started over;
     * EAR-1, 8 Dec: success is four): their answers on its cards (not the lead's, not a plan OK'd
     * for them inside the brief) and their messages in its threads, but the first one, the brief.
     */
    async touches(ref: string): Promise<{ answers: number; messages: number; total: number }> {
      const t = await get(ref);
      // Since the brief: the owner's first message in the task's own thread (Start over writes the
      // new brief there), else the task's start. The brief itself isn't a step-in.
      const r = (await d.pool.query<{ answers: number; messages: number }>(
        `WITH tree AS (SELECT ref, chat_id FROM ${s}.task WHERE id = $1 OR parent_id = $1),
              since AS (SELECT coalesce((SELECT min(created_at) FROM ${s}.message WHERE chat_id = $2 AND author = 'owner' AND kind = 'text'), $3::timestamptz) AS at)
         SELECT (SELECT count(*)::int FROM ${s}.item i, since WHERE i.task_ref IN (SELECT ref FROM tree) AND i.answered_by = 'owner' AND i.state IN ('yes', 'no') AND i.answer->>'covered' IS NULL AND i.answered_at >= since.at) AS answers,
                (SELECT count(*)::int FROM ${s}.message m, since WHERE m.chat_id IN (SELECT chat_id FROM tree) AND m.author = 'owner' AND m.kind = 'text' AND m.created_at > since.at) AS messages`,
        [t.id, t.chatId, new Date(t.createdAt)],
      )).rows[0]!;
      return { answers: r.answers, messages: r.messages, total: r.answers + r.messages };
    },

    /**
     * submit_plan: the Weemuu's plan for its task, as a new revision with its steps, and one plan
     * item for the owner's OK. A plan waiting for its OK is replaced by the new one (the old item
     * is answered no on the Weemuu's behalf, never by the owner).
     */
    async submitPlan(caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<{ task: TaskView; item: ItemView }> {
      const summary = str(body.summary, "summary", 4000);
      const raw = body.steps;
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_STEPS) throw new WorkError("bad_input", "steps", `steps: 1 to ${MAX_STEPS} lines. Parts go in parts.`);
      const steps = raw.map((x, i) => {
        if (typeof x === "string" && x.length > 300) throw new WorkError("bad_input", `steps[${i}]`, `Step ${i + 1} is over 300 characters: a step is one line. A part with its story and tests goes in parts, each {title, story, design, api, tests}.`);
        return str(x, `steps[${i}]`, 300);
      });
      // The split from the picked design, made on the owner's OK (lean/gate.ts onAnswer).
      const parts = body.parts === undefined || body.parts === null ? null : readParts(body.parts);
      if (!d.items) throw new WorkError("bad_state");
      const t = await ofRun(caller);
      if (parts && (t.parent || t.parts.length)) throw new WorkError("bad_state", "parts", t.parent ? "A part has no parts." : `${t.ref} has parts already.`);
      if (t.state !== "doing") throw new WorkError("bad_state", null, `${t.ref} is ${t.state}; a plan goes in while you work on it.`);
      const item = await d.items.raise({ kind: "plan", title: `${t.agent!.name}'s plan for ${t.ref}: ${t.title}`.slice(0, 300), why: summary, agentId: caller.agentId, runId: caller.runId, chatId: t.chatId, projectId: t.project?.id ?? null, taskRef: t.ref, payload: { steps, revision: (t.plan?.revision ?? 0) + 1, ...(parts ? { parts } : {}) } });
      await inTx(async (c) => {
        const rev = (await c.query<{ n: number }>(`SELECT coalesce(max(revision), 0) + 1 AS n FROM ${s}.plan WHERE task_id = $1`, [t.id])).rows[0]!.n;
        const pid = (await c.query<{ id: string }>(`INSERT INTO ${s}.plan (task_id, revision, summary, agent_id, item_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [t.id, rev, summary, caller.agentId, item.id])).rows[0]!.id;
        for (const [i, st] of steps.entries()) await c.query(`INSERT INTO ${s}.step (plan_id, n, title) VALUES ($1, $2, $3)`, [pid, i + 1, st]);
        await c.query(`UPDATE ${s}.task SET updated_at = $2 WHERE id = $1`, [t.id, new Date(now())]);
        await appendInTransaction(c, [entry("task.plan_submitted", t, `${t.agent!.name} submitted plan ${rev} for ${t.ref} (${steps.length} steps)`, { revision: rev, itemId: item.id }, { actorType: "agent", agentId: caller.agentId, runId: caller.runId })]);
      });
      return { task: await get(t.ref), item };
    },

    /** The hand-in's row (hand_in, close_task): what Weemuu took in, before any push. */
    async addHandIn(t: TaskView, h: { agentId: string; branch: string | null; commit: string | null; repo: string | null; files: HandInView["files"]; moreFiles: boolean; report: HandInView["report"] }): Promise<string> {
      return inTx(async (c) => {
        const id = (await c.query<{ id: string }>(
          `INSERT INTO ${s}.hand_in (task_id, agent_id, branch, commit, repo, files, more_files, report) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [t.id, h.agentId, h.branch, h.commit, h.repo, JSON.stringify(h.files), h.moreFiles, JSON.stringify(h.report)],
        )).rows[0]!.id;
        await appendInTransaction(c, [entry("task.handed_in", t, h.commit ? `${t.ref} handed in: commit ${h.commit.slice(0, 7)} on ${h.branch}, ${h.files.length} files` : `${t.ref} handed in, with nothing to push`, { handInId: id, commit: h.commit }, { actorType: "agent", agentId: h.agentId })]);
        return id;
      });
    },

    /**
     * Tasks in review whose latest hand-in has the owner's Ship yes and a merge that waits for
     * one of these failure codes (CI still running, GitHub down): lean/ship.ts tries them again.
     */
    /**
     * Whole tasks sent back to Ship's holder to hand in the rest (doing at Ship, a hand-in not
     * merged) whose turn is over: none owed, the holder in no run, nothing asked for it (an open Ship
     * card from before stays and is the owner's ask again), and its
     * last run on it ended a minute ago or more.
     */
    async handInTurnsOver(now: Date): Promise<string[]> {
      const r = await d.pool.query<{ ref: string }>(
        `SELECT t.ref FROM ${s}.task t
          WHERE t.state = 'doing' AND t.step = 'ship' AND t.parent_id IS NULL AND NOT t.trial AND NOT t.turn_due AND t.agent_id IS NOT NULL
            AND (SELECT h.merged_at IS NULL FROM ${s}.hand_in h WHERE h.task_id = t.id ORDER BY h.created_at DESC LIMIT 1)
            AND NOT EXISTS (SELECT 1 FROM ${s}.run r WHERE r.agent_id = t.agent_id AND r.status = 'running')
            AND NOT EXISTS (SELECT 1 FROM ${s}.item i WHERE i.task_ref = t.ref AND i.kind NOT IN ('ship', 'result_to_review') AND (i.state = 'open' OR i.resume_due))
            AND coalesce((SELECT max(r.ended_at) FROM ${s}.run r WHERE r.task_id = t.id), t.step_at) < $1
          ORDER BY t.ref`,
        [new Date(now.getTime() - 60_000)],
      );
      return r.rows.map((x) => x.ref);
    },

    /** Notes work in a task's folders as not the task's (146), so Ship doesn't ask for it again. */
    async leaveOut(ref: string, left: { repo: string; commit: string; why: string }[]): Promise<void> {
      const at = new Date(now()).toISOString();
      await d.pool.query(`UPDATE ${s}.task SET ship_left = ship_left || $2::jsonb WHERE ref = $1`, [ref, JSON.stringify(left.map((l) => ({ ...l, at })))]);
    },

    /** Whole tasks (not trials, not parts) waiting in review with a hand-in not merged: Ship's sweep for work not handed in. */
    async atReview(): Promise<string[]> {
      const r = await d.pool.query<{ ref: string }>(
        `SELECT t.ref FROM ${s}.task t WHERE t.state = 'review' AND t.parent_id IS NULL AND NOT t.trial AND EXISTS (SELECT 1 FROM ${s}.hand_in h WHERE h.task_id = t.id AND h.merged_at IS NULL) ORDER BY t.ref`,
      );
      return r.rows.map((x) => x.ref);
    },

    async waitingMerges(codes: string[]): Promise<string[]> {
      const r = await d.pool.query<{ ref: string }>(
        `SELECT t.ref FROM ${s}.task t
           JOIN LATERAL (SELECT created_at FROM ${s}.hand_in WHERE task_id = t.id ORDER BY created_at DESC LIMIT 1) h ON true
          WHERE t.state = 'review'
            AND EXISTS (SELECT 1 FROM ${s}.hand_in w WHERE w.task_id = t.id AND w.merged_at IS NULL AND w.failed->>'code' = ANY($1::text[]))
            AND EXISTS (SELECT 1 FROM ${s}.item i WHERE i.task_ref = t.ref AND i.kind = 'ship' AND i.state = 'yes' AND i.created_at >= h.created_at)
          ORDER BY t.ref`,
        [codes],
      );
      return r.rows.map((x) => x.ref);
    },

    /**
     * The commit Weemuu itself last pushed for this task to this weemuu/ branch, or null: the only
     * tip a later hand-in of the same task may replace (hire/branch-push.ts replace).
     */
    async lastPushed(t: Pick<TaskView, "id">, repo: string, branch: string): Promise<string | null> {
      const r = await d.pool.query<{ pushed_commit: string }>(`SELECT pushed_commit FROM ${s}.hand_in WHERE task_id = $1 AND lower(repo) = lower($2) AND pushed_branch = $3 AND pushed_commit IS NOT NULL ORDER BY created_at DESC LIMIT 1`, [t.id, repo, branch]);
      return r.rows[0]?.pushed_commit ?? null;
    },

    /** What the push, the pull request or the merge did to the latest hand-in. */
    async noteHandIn(t: Pick<TaskView, "id" | "ref">, set: { pushedBranch?: string; pushedCommit?: string; pr?: { number: number; url: string }; failed?: HandInView["failed"] | null; merged?: { commit: string | null } }, line?: string, handInId?: string): Promise<void> {
      await inTx(async (c) => {
        // The one named (another repo's, Ship merges each), else the latest.
        const h = (handInId
          ? await c.query<{ id: string }>(`SELECT id FROM ${s}.hand_in WHERE task_id = $1 AND id = $2 FOR UPDATE`, [t.id, handInId])
          : await c.query<{ id: string }>(`SELECT id FROM ${s}.hand_in WHERE task_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [t.id])
        ).rows[0];
        if (!h) return;
        const sets: string[] = [];
        const args: unknown[] = [h.id];
        const put = (col: string, v: unknown) => {
          args.push(v);
          sets.push(`${col} = $${args.length}`);
        };
        if (set.pushedBranch !== undefined) put("pushed_branch", set.pushedBranch);
        if (set.pushedCommit !== undefined) put("pushed_commit", set.pushedCommit);
        if (set.pr) {
          put("pr_number", set.pr.number);
          put("pr_url", set.pr.url);
        }
        if (set.failed !== undefined) put("failed", set.failed ? JSON.stringify(set.failed) : null);
        if (set.merged) {
          put("merged_at", new Date(now()));
          put("merge_commit", set.merged.commit);
        }
        if (sets.length) await c.query(`UPDATE ${s}.hand_in SET ${sets.join(", ")} WHERE id = $1`, args);
        // The open Ship or review card shows the latest hand-in's push as it is now: Ship it only once it is pushed.
        const latest = handInId ? (await c.query<{ id: string }>(`SELECT id FROM ${s}.hand_in WHERE task_id = $1 ORDER BY created_at DESC LIMIT 1`, [t.id])).rows[0]?.id === h.id : true;
        if (sets.length && latest)
          await c.query(
            `UPDATE ${s}.item i SET payload = i.payload || jsonb_build_object('pushedBranch', h.pushed_branch, 'failed', h.failed,
                    'pr', CASE WHEN h.pr_number IS NULL THEN NULL ELSE jsonb_build_object('number', h.pr_number, 'url', h.pr_url) END)
               FROM ${s}.hand_in h WHERE h.id = $1 AND i.task_ref = $2 AND i.kind IN ('ship', 'result_to_review') AND i.state IN ('open', 'undone')`,
            [h.id, t.ref],
          );
        if (line) await appendInTransaction(c, [entry("task.github", { id: t.id, ref: t.ref }, line, { ...set }, { actorType: "system" })]);
      });
    },
  };
}

export type LeanWork = ReturnType<typeof createWork>;
