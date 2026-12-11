// The alive Work page (design 8 Dec, "An alive Work page"): what each Weemuu's face says about a task,
// from the facts GET /api/work sends (crew-server work-routes.ts workTask), and only those. Five rules:
// motion means a run is open; only "waits for you" asks for the owner's eye; words always carry the
// state; changes are shown once; never show what the data can't prove. Pure, so every row of the
// state table is unit-tested (alive-view.test.ts); pipeline.ts, record.ts, team.ts and weemuu.ts draw it.
import type { FaceState } from "@workforce/ui";
import type { PipelineTask, StepId } from "./pipeline-view.ts";

/** How long a doing task may stand with nothing running, asked or due before the gate calls it stalled (crew-server gate.ts STALL_MS). */
export const STALL_MS = 15 * 60_000;
/** Turns the gate gives a stalled task before it asks the owner (gate.ts MAX_NUDGES). */
export const MAX_NUDGES = 2;
/** A run that has said nothing this long thinks quietly (the design's "Thinking, quiet"). */
export const QUIET_MS = 3 * 60_000;
/** The watchdog stops a run with no progress this long (crew-server watchdog/stuck-rule.ts): then it is Stopped. */
export const WATCHDOG_MS = 45 * 60_000;

/** What a running run's latest step is (crew-server now/live-activity.ts LiveActivity). */
export interface LiveActivity {
  phase: "thinking" | "tool" | "writing" | "stopped";
  kind: "read" | "write" | "tests" | "look" | "run" | "think";
  what: string;
  startedAt: string;
  stepAt: string;
  lastAt: string;
  open: boolean;
  test: { outcome: "passed" | "failed"; at: string } | null;
}

/** The facts GET /api/work adds for the faces (older servers leave them out). */
export interface AliveFields {
  forOwner?: boolean;
  paused?: boolean;
  lastRun?: { status: string; endedAt: string | null } | null;
  nudges?: number;
  quietSince?: string | null;
  live?: LiveActivity | null;
  askKinds?: string[];
  shippingWhy?: string | null;
  /** Where a whole task at Ship stands (crew-server lean/ship-state.ts): its words are Work's. */
  ship?: { kind: "yes" | "blocked" | "shipping" | "hand_in" | "live" | "shipped"; words: string } | null;
  stuck: { reason: string; note: string | null; code?: string | null } | null;
}
export type AliveTask = PipelineTask & AliveFields;

/** The states of the design's table (one per row), plus "run" (a command that is none of the others: the face thinks) and "parts" (a whole task waiting for its parts: its card says so, no face). */
export type AliveState = "read" | "look" | "write" | "test" | "run" | "think" | "quiet" | "you" | "forYou" | "after" | "inline" | "todo" | "between" | "stood" | "stopped" | "done" | "paused" | "ship" | "parts";
/** The wrapper's loop (alive.css): only while a run is open. */
export type Motion = "" | "read" | "look" | "write" | "test" | "think" | "quiet";

export interface Alive {
  state: AliveState;
  /** face()'s state; null: no Weemuu's face (a part for the owner: the You chip; a whole task's parts). */
  face: FaceState | null;
  motion: Motion;
  /** 1: not started, done, paused, free (0.55, less colour); 2: in line, waits for a part (0.8). */
  dim: 0 | 1 | 2;
  /** The line under the name, the fact: "Editing src/tiles.ts". */
  fact: string;
  /** The fact with its clock, as shown: "Editing src/tiles.ts · 40 s". */
  line: string;
  /** The owner's turn: yellow, in weight. */
  you: boolean;
  /** Stopped: the broken-ink edge and words. */
  broken: boolean;
  /** A run of it is open (the face may move). */
  running: boolean;
  /** Shipping: the brand Weemuu does it, not the holder. */
  brand: boolean;
  /** The floor's word for it: "writing", "waits for you", "in line". */
  word: string;
}

export const RUNNING_STATES: readonly AliveState[] = ["read", "look", "write", "test", "run", "think", "quiet"];
export const isRunningState = (s: AliveState | "free") => (RUNNING_STATES as readonly string[]).includes(s);

/** "40 s", "6 min", "2 h", "3 d". */
export function ageWords(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} d`;
}
const since = (iso: string | null | undefined, now: number): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.max(0, now - t) : null;
};
const withAge = (fact: string, ms: number | null) => (ms === null ? fact : `${fact} · ${ageWords(ms)}`);

/** What each open ask waits for, in the owner's words (crew-server items.ts kinds; work.ts askKinds). */
const ASK_WORDS: Record<string, string> = {
  plan: "Plan waits for your OK",
  brief: "Brief waits for your OK",
  design_pick: "Design waits for your pick",
  design_plan: "Design waits for your OK",
  question: "A question waits for you",
  stopped: "Stopped: it asks what to try",
  access: "Waits for your Allow",
  always_ask: "Waits for your Allow",
  change: "Waits for your Allow",
  git: "Waits for your Allow",
  tool: "Waits for your Allow",
  result_to_review: "Hand-in waits for your look",
  view: "Hand-in waits for your look",
  ship: "Waits for your Ship yes",
  proposal: "A proposal waits for you",
  for_you: "A step of yours waits",
  comment: "A comment waits for you",
  lesson: "A lesson waits for your OK",
  hire: "A hire waits for you",
  stuck: "It asks what to do",
};

/** The owner's turn in words: the oldest ask's kind, and how many wait. */
export function askLine(t: Pick<AliveTask, "asks" | "askKinds" | "stage" | "step" | "ship">): string {
  const n = t.asks ?? 0;
  const first = t.askKinds?.[0];
  // A blocked Ship says what blocks it, card or not: the card holds the fix.
  if (t.ship?.kind === "blocked") return `Blocked: ${t.ship.words}`;
  if (n > 0) {
    const w = first ? (ASK_WORDS[first] ?? "Waits for you") : n === 1 ? "An ask waits for you" : `${n} asks wait for you`;
    return first && n > 1 ? `${w} · ${n} asks` : w;
  }
  if (t.stage === "proposed") return "Waits for your yes";
  // No card open: the Ship state's own words, never a yes nothing asks for.
  if (t.ship) return t.ship.words;
  return t.step === "ship" || !t.step ? "Hand-in waits for your Ship yes" : "Hand-in waits for your look";
}

/** Who else holds work that keeps this one in line: its holder's running task, else its doing one. */
function busyWith(t: AliveTask, tasks: readonly AliveTask[]): AliveTask | null {
  if (!t.agentId) return null;
  const others = tasks.filter((o) => o.agentId === t.agentId && o.id !== t.id);
  return others.find((o) => o.running) ?? others.find((o) => o.stage === "working") ?? null;
}

const STOP_CODES = new Set(["stuck", "looping", "time_limit", "lost", "failed", "signed_out"]);

function make(state: AliveState, o: { fact: string; line?: string; you?: boolean; broken?: boolean; brand?: boolean }): Alive {
  const s = STATE[state];
  return { state, face: s.face, motion: s.motion, dim: s.dim, fact: o.fact, line: o.line ?? o.fact, you: !!o.you, broken: !!o.broken, running: isRunningState(state), brand: !!o.brand, word: s.word };
}

/** The table's columns per state: face, board motion, dim, the floor's word. */
export const STATE: Record<AliveState, { face: FaceState | null; motion: Motion; dim: 0 | 1 | 2; word: string }> = {
  read: { face: "read", motion: "read", dim: 0, word: "reading" },
  look: { face: "read", motion: "look", dim: 0, word: "looking at screens" },
  write: { face: "write", motion: "write", dim: 0, word: "writing" },
  test: { face: "read", motion: "test", dim: 0, word: "running tests" },
  run: { face: "think", motion: "think", dim: 0, word: "running a command" },
  think: { face: "think", motion: "think", dim: 0, word: "thinking" },
  quiet: { face: "think", motion: "quiet", dim: 0, word: "thinking, quiet" },
  you: { face: "needs", motion: "", dim: 0, word: "waits for you" },
  forYou: { face: null, motion: "", dim: 0, word: "for you" },
  after: { face: "idle", motion: "", dim: 2, word: "waits for a part" },
  inline: { face: "idle", motion: "", dim: 2, word: "in line" },
  todo: { face: "idle", motion: "", dim: 1, word: "not started" },
  between: { face: "idle", motion: "", dim: 0, word: "between turns" },
  stood: { face: "idle", motion: "", dim: 0, word: "stood still" },
  stopped: { face: "surprised", motion: "", dim: 0, word: "stopped" },
  done: { face: "happy", motion: "", dim: 1, word: "handed in" },
  paused: { face: "asleep", motion: "", dim: 1, word: "paused" },
  ship: { face: "read", motion: "read", dim: 0, word: "watching checks" },
  parts: { face: null, motion: "", dim: 0, word: "waiting for its parts" },
};

/** A running run's state from its live activity: its latest step's kind, or quiet when it has said nothing for QUIET_MS. */
function workingOf(live: LiveActivity | null | undefined, now: number): Alive {
  // A run is open but nothing live says what it does (a restart of the page's server, an older one): it thinks.
  if (!live) return make("think", { fact: "Working" });
  const step = since(live.stepAt, now);
  const quiet = since(live.lastAt, now);
  // Quiet: nothing came out for 3 minutes and no call is waiting for its result (a command still running is not quiet).
  if (quiet !== null && quiet >= QUIET_MS && !live.open) return make("quiet", { fact: "Thinking", line: `Thinking · quiet ${ageWords(quiet)}` });
  if (live.phase === "writing" && live.kind !== "write") return make("write", { fact: "Writing", line: withAge("Writing", step) });
  switch (live.kind) {
    case "read":
      return make("read", { fact: live.what, line: withAge(live.what, step) });
    case "write":
      return make("write", { fact: live.what, line: withAge(live.what, step) });
    case "look":
      return make("look", { fact: live.what, line: withAge(live.what, step) });
    case "tests": {
      // Done: how it went (its own result, never guessed); still running: for how long.
      if (!live.open && live.test) return make("test", { fact: live.test.outcome === "failed" ? "Tests failed" : "Tests passed" });
      return make("test", { fact: "Running the tests", line: withAge("Running the tests", step) });
    }
    case "run":
      return make("run", { fact: live.what, line: withAge(live.what, step) });
    default:
      return make("think", { fact: "Thinking", line: withAge("Thinking", step) });
  }
}

/**
 * The state table, row by row, first match wins:
 *  1. done (handed in): a done or dropped task or part
 *  2. part for you: a part the owner does (no Weemuu, the You chip)
 *  3. shipping: Weemuu merges after the Ship yes (the brand Weemuu, not the holder)
 *  4. waits for you: an open ask, a hand-in, a proposal (beats paused, running and stopped: it is the owner's turn)
 *  5. paused: its Weemuu is paused (beats everything below: nothing of it starts or runs)
 *  6. working: a run is open (reading, writing, tests, screens, a command, thinking, quiet)
 *  7. stopped: its latest run stopped without its say (watchdog, restart, failure, time limit, sign-out) and none runs since
 *  8. not started yet (todo): waits for a part, before in line, before not started
 *  9. a whole task waiting for its parts (no holder)
 * 10. doing, its turn owed: in line for its holder
 * 11. doing, nothing running, asked or due: stood still from STALL_MS (the gate's clock), between turns before
 * `tasks`: the other open tasks (who keeps this one in line).
 */
export function aliveOf(t: AliveTask, now: number, tasks: readonly AliveTask[] = []): Alive {
  const agent = t.agent ?? "its Weemuu";
  if (t.stage === "done" || t.stage === "dropped") return make("done", { fact: t.shipsWith || t.parent ? BUILT : t.stage === "dropped" ? "Dropped" : t.ship?.kind === "shipped" ? t.ship.words : "Shipped" });
  if (t.forOwner) return make("forYou", { fact: `For you: ${t.title}`, you: true });
  if (t.ship?.kind === "shipping" || t.ship?.kind === "live") return make("ship", { fact: t.ship.words, brand: true });
  if (t.shipping) return make("ship", { fact: t.shippingWhy === "github_down" ? "Shipping: waiting for GitHub" : "Shipping: checks running", brand: true });
  if ((t.asks ?? 0) > 0 || t.stage === "review" || t.stage === "proposed") return make("you", { fact: askLine(t), you: true });
  if (t.paused) return make("paused", { fact: "Paused by you" });
  if (t.running) return workingOf(t.live, now);
  if (t.stage === "stuck" || (t.stage === "working" && t.stuck?.code && STOP_CODES.has(t.stuck.code))) return make("stopped", { fact: t.stuck?.reason ?? "Stopped", broken: true });
  if (t.stage === "approved") {
    if (t.waitsFor && !t.waitsFor.handedIn) return make("after", { fact: `Starts after ${t.waitsFor.name}` });
    if (t.turnDue || t.inLine) return inLine(t, tasks, agent);
    return make("todo", { fact: "Not started" });
  }
  if (t.parts?.length && !t.agentId) return make("parts", { fact: partsLine(t, tasks) });
  if (t.turnDue) return inLine(t, tasks, agent);
  const quiet = since(t.quietSince, now);
  if (quiet !== null && quiet > STALL_MS && t.step !== "ship") {
    const n = Math.min(t.nudges ?? 0, MAX_NUDGES);
    return make("stood", { fact: `Stood still${n ? ` · nudged, ${n} of ${MAX_NUDGES}` : ""}`, line: `Stood still ${ageWords(quiet)}${n ? ` · nudged, ${n} of ${MAX_NUDGES}` : ""}` });
  }
  return make("between", { fact: "Between turns", line: withAge("Between turns", quiet) });
}

function inLine(t: AliveTask, tasks: readonly AliveTask[], agent: string): Alive {
  const other = busyWith(t, tasks);
  return make("inline", { fact: other?.name ? `In line: ${agent} is on ${other.name}` : `In line for ${agent}` });
}

/** A finished part: built and checked, and shipped only with its whole task (nothing of it is pushed yet). */
export const BUILT = "Built, ships with the task";

/** A part's state from its whole task's list, when its own row isn't there (a done part is in Finished). */
export function partAlive(p: NonNullable<PipelineTask["parts"]>[number] & { agentId?: string | null; running?: boolean; forOwner?: boolean }, title?: string): Alive {
  if (p.done) return make("done", { fact: BUILT });
  if (p.forOwner) return make("forYou", { fact: `For you: ${title ?? p.title}`, you: true });
  if (p.running) return make("think", { fact: "Working" });
  return make("todo", { fact: "Not started" });
}

/** A whole task's line: "6 parts · 2 working · 1 in". */
export function partsLine(t: AliveTask, tasks: readonly AliveTask[]): string {
  const list = t.parts ?? [];
  const working = list.filter((p) => (tasks.find((x) => x.name === p.name)?.running ?? (p as { running?: boolean }).running) === true).length;
  return `${list.length} parts · ${working} working · ${list.filter((p) => p.done).length} in`;
}

// ---- The floor: one face per Weemuu, what it does now across its tasks.

export interface Mate {
  agentId: string;
  name: string;
  role: string;
  roleWord: string;
  paused?: boolean;
}
export interface MateView {
  agentId: string;
  name: string;
  roleWord: string;
  state: AliveState | "free";
  face: FaceState;
  motion: Motion;
  dim: 0 | 1 | 2;
  /** "writing", "waits for you", "free". */
  word: string;
  /** The task it shows, when it is at work on it or it waits for the owner. */
  ref: string | null;
  /** The task whose card a tap goes to: the one it shows, else its first open one. */
  target: string | null;
  you: boolean;
  rest: boolean;
}

/** The floor's order: by role, then as hired (the server's order); nothing reorders, so faces never jump. */
const ROLE_ORDER = ["tech_lead", "designer", "industrial_designer", "engineer", "builder", "tester", "reviewer", "writer", "ops"];
const roleRank = (r: string) => {
  const i = ROLE_ORDER.indexOf(r);
  return i < 0 ? ROLE_ORDER.length : i;
};

/** A Weemuu's state across its tasks: its run first (one run at a time), then the owner's turn, then a stop, then the rest. */
const PICK: (AliveState | "free")[][] = [["read", "look", "write", "test", "run", "think", "quiet"], ["you"], ["stopped"], ["stood"], ["between"], ["paused"], ["after"], ["inline"], ["todo"]];

export function mateOf(m: Mate, tasks: readonly AliveTask[], now: number): MateView {
  const mine = tasks.filter((t) => t.agentId === m.agentId && !t.forOwner && t.stage !== "done" && t.stage !== "dropped").map((t) => ({ t, a: aliveOf(t, now, tasks) }));
  let hit: { t: AliveTask; a: Alive } | undefined;
  for (const group of PICK) {
    hit = mine.find((x) => group.includes(x.a.state));
    if (hit) break;
  }
  if (!hit) {
    const st = m.paused ? "paused" : "free";
    return { agentId: m.agentId, name: m.name, roleWord: m.roleWord, state: st, face: m.paused ? "asleep" : "idle", motion: "", dim: 1, word: m.paused ? "paused" : "free", ref: null, target: null, you: false, rest: true };
  }
  const a = hit.a;
  const shows = a.running || a.state === "you";
  return { agentId: m.agentId, name: m.name, roleWord: m.roleWord, state: a.state, face: a.face ?? "idle", motion: a.motion, dim: a.state === "todo" ? 1 : a.dim, word: a.word, ref: shows ? (hit.t.name ?? null) : null, target: hit.t.name ?? null, you: a.state === "you", rest: a.state === "paused" || a.state === "todo" };
}

/** A Team row's line from the floor: "On EAR-1.2 · writing", "Stopped · EAR-8"; null when the floor has nothing to add (free, paused). */
export function mateLine(v: MateView): string | null {
  if (v.state === "free" || v.state === "paused") return null;
  if (v.ref) return `On ${v.ref} · ${v.word}`;
  return `${v.word.charAt(0).toUpperCase()}${v.word.slice(1)}${v.target ? ` · ${v.target}` : ""}`;
}

const list = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The floor: the team's faces in a stable order, and one sentence, the owner's turn in bold first:
 * "Duuni waits for you, and a part is yours." "Kiko, Feeni and Kooti are at work; Nuvi stopped and Tellu stood still."
 */
export function floorOf(team: readonly Mate[], tasks: readonly AliveTask[], now: number): { mates: MateView[]; you: string; rest: string } {
  const order = team.map((m, i) => ({ m, i })).sort((a, b) => roleRank(a.m.role) - roleRank(b.m.role) || a.i - b.i);
  const mates = order.map(({ m }) => mateOf(m, tasks, now));
  const you: string[] = [];
  const work: string[] = [];
  const line: string[] = [];
  const rest: string[] = [];
  for (const v of mates) {
    if (v.state === "you") you.push(v.name);
    else if (isRunningState(v.state)) work.push(v.name);
    else if (v.state === "after" || v.state === "inline") line.push(v.name);
    else if (v.state === "stopped" || v.state === "stood") rest.push(`${v.name} ${v.word}`);
  }
  const yours = tasks.filter((t) => t.forOwner && t.stage !== "done" && t.stage !== "dropped").length;
  const first = [...(you.length ? [`${list(you)} ${you.length === 1 ? "waits" : "wait"} for you`] : []), ...(yours ? [yours === 1 ? "a part is yours" : `${yours} parts are yours`] : [])];
  return {
    mates,
    you: first.length ? `${cap(first.join(", and "))}.` : "",
    rest: `${work.length ? `${list(work)} ${work.length === 1 ? "is" : "are"} at work` : "Nobody is at work"}${line.length ? `, ${list(line)} in line` : ""}${rest.length ? `; ${list(rest)}` : ""}.`,
  };
}

// ---- What changed between two polls: one short motion each, never looped.

export type ChangeKind = "arrive" | "move" | "pass" | "yours" | "wake" | "stopped" | "done" | "testFailed";
export interface Change {
  ref: string;
  kind: ChangeKind;
}
/** What a card or part row was at one poll. */
export interface Snap {
  step: StepId;
  agentId: string | null;
  state: AliveState;
  you: boolean;
  testAt: string | null;
}

/** The changes from one poll to the next, by ref. The first poll has none: nothing arrives on page load. */
export function diffOf(prev: ReadonlyMap<string, Snap> | null, next: ReadonlyMap<string, Snap>): Change[] {
  if (!prev) return [];
  const out: Change[] = [];
  for (const [ref, n] of next) {
    const p = prev.get(ref);
    if (!p) {
      out.push({ ref, kind: "arrive" });
      continue;
    }
    if (p.step !== n.step) out.push({ ref, kind: "move" });
    if (p.agentId && n.agentId && p.agentId !== n.agentId) out.push({ ref, kind: "pass" });
    if (n.you && !p.you) out.push({ ref, kind: "yours" });
    else if (n.state === "stopped" && p.state !== "stopped") out.push({ ref, kind: "stopped" });
    else if (n.state === "done" && p.state !== "done") out.push({ ref, kind: "done" });
    else if (isRunningState(n.state) && !isRunningState(p.state)) out.push({ ref, kind: "wake" });
    if (n.testAt && n.testAt !== p.testAt) out.push({ ref, kind: "testFailed" });
  }
  return out;
}

/** A row's snapshot: `testAt` only for a failed test run (the one-shot is for a failure). */
export const snapOf = (t: AliveTask, a: Alive, step: StepId): Snap => ({ step, agentId: t.agentId ?? null, state: a.state, you: a.you, testAt: t.running && t.live?.test?.outcome === "failed" ? t.live.test.at : null });

// ---- Guards: the new fields as GET /api/work sends them.

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isS = (v: unknown): v is string => typeof v === "string";
const KINDS = ["read", "write", "tests", "look", "run", "think"];
const PHASES = ["thinking", "tool", "writing", "stopped"];

/** A live activity, checked; null when it isn't one. */
export function liveOf(v: unknown): LiveActivity | null {
  if (!isRec(v) || !PHASES.includes(v.phase as string) || !KINDS.includes(v.kind as string) || !isS(v.what) || !isS(v.startedAt) || !isS(v.stepAt) || !isS(v.lastAt) || typeof v.open !== "boolean") return null;
  const t = v.test;
  const test: LiveActivity["test"] = isRec(t) && (t.outcome === "passed" || t.outcome === "failed") && isS(t.at) ? { outcome: t.outcome, at: t.at } : null;
  return { phase: v.phase as LiveActivity["phase"], kind: v.kind as LiveActivity["kind"], what: v.what, startedAt: v.startedAt, stepAt: v.stepAt, lastAt: v.lastAt, open: v.open, test };
}

/** A row with only the alive fields that pass their checks: a field of the wrong shape is left out, never trusted. */
export function aliveTaskOf<T extends Record<string, unknown>>(row: T): T & AliveFields {
  const o: Record<string, unknown> = { ...row };
  o.live = liveOf(row.live);
  if (typeof row.paused !== "boolean") delete o.paused;
  if (typeof row.forOwner !== "boolean") delete o.forOwner;
  if (typeof row.nudges !== "number") delete o.nudges;
  if (!isS(row.quietSince)) delete o.quietSince;
  if (!Array.isArray(row.askKinds) || !row.askKinds.every(isS)) delete o.askKinds;
  if (!isS(row.shippingWhy)) delete o.shippingWhy;
  return o as T & AliveFields;
}

// ---- The task page's face, from the live trail (run-trail-view.ts items) as it streams.

type TrailLike = { t: "say"; text: string } | { t: "step"; id: string; tool: string; arg: string; result: string | null; ok: boolean | null };
const READ_TOOLS = new Set(["Read", "Glob", "Grep", "WebFetch", "WebSearch", "ssh", "LS"]);
const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
/** As crew-server now/live-activity.ts kindOf: tests through a package manager or a runner, alone or after a cd. */
const TEST_CMD = /^(?:(?:pnpm|npm|yarn|npx|bunx?)\s+(?:exec\s+|run\s+|dlx\s+)?(?:vitest|jest|mocha|pytest|playwright\s+test|vt|test(?::\S+)?)(?:\s|$)|(?:npx\s+)?(?:vitest|jest|pytest|mocha)\b|go\s+test\b|cargo\s+test\b)/;
const LOOK_CMD = /^(?:\S*\/)?look(?:\s|$)/;
const cmds = (c: string) => c.split(/&&|\|\||;/).map((x) => x.trim()).filter(Boolean);

/** A trail step's state: the table's running rows. */
export function stepState(tool: string, arg: string): "read" | "write" | "test" | "look" | "run" | "think" {
  if (READ_TOOLS.has(tool)) return "read";
  if (WRITE_TOOLS.has(tool)) return "write";
  if (tool === "Bash") {
    if (cmds(arg).some((c) => TEST_CMD.test(c))) return "test";
    if (cmds(arg).some((c) => LOOK_CMD.test(c))) return "look";
    return "run";
  }
  return "think";
}

/**
 * What the live trail says the holder does now: its latest item's state (words between steps: thinking),
 * and a key that changes with each new item. `failed`: the latest step was a test run that failed
 * (the face is surprised for 1.2 s, then thinks); a passed one is only a ✓ in the trail.
 */
export function trailState(items: readonly TrailLike[]): { state: "read" | "write" | "test" | "look" | "run" | "think"; word: string; key: string; failed: boolean } | null {
  const last = items.at(-1);
  if (!last) return null;
  if (last.t === "say") return { state: "think", word: STATE.think.word, key: `say:${items.length}`, failed: false };
  const state = stepState(last.tool, last.arg);
  const failed = state === "test" && last.ok === false;
  return { state, word: STATE[state].word, key: `step:${last.id}:${last.ok === null ? "open" : last.ok ? "ok" : "bad"}`, failed };
}

/** At most one change of the task page's face per 1.5 s: a burst of reads stays "reading". */
export const TRAIL_EVERY_MS = 1500;
