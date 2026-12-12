// A task's record over lean.task (part 7), apart from the DOM: what GET /api/names/:ref adds to
// the record (`lean`), what the owner can do from it, and a push or merge that didn't happen in
// the owner's words (an expired install is Reconnect GitHub, never "GitHub down").
import { isItem, isWaiting, type Item } from "./item-card-view.ts";
import { processOf, type RecordProcess } from "./pipeline-view.ts";
import { isBoardCard, type BoardCard } from "./board-view.ts";

export type TaskState = "todo" | "doing" | "review" | "done" | "dropped";
/** A part's spec (crew-server lean/work.ts PartSpec). */
export interface PartSpec {
  story: string;
  design: string | null;
  api: string | null;
  tests: string[];
}
/** The spec, checked; null when there is none. */
export function specOf(v: unknown): PartSpec | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const s = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
  const story = s(o.story);
  const tests = Array.isArray(o.tests) ? o.tests.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  return story && tests.length ? { story, design: s(o.design), api: s(o.api), tests } : null;
}
/** A board named in a part's design ("EAR-1-B1 screens 1–3"), and its first screen, for a link. */
export function designLink(design: string): { ref: string; screen: number | null } | null {
  const m = /\b([A-Z][A-Z0-9]{1,5}-\d{1,6}(?:\.\d{1,2})?-B\d{1,2})\b(?:\D{0,12}(\d{1,2}))?/.exec(design);
  return m ? { ref: m[1]!, screen: m[2] ? Number(m[2]) : null } : null;
}

export interface LeanRecord {
  ref: string;
  state: TaskState;
  mode: string | null;
  trial: boolean;
  chatId: string | null;
  /** A run of the task is open: from the run table, as is lastRun. The record's one source for "working". */
  running: boolean;
  lastRun: { status: "running" | "done" | "failed" | "stopped" | "lost"; endedAt: string | null } | null;
  level: string | null;
  agent: { id: string; name: string; role: string } | null;
  plan: { revision: number; summary: string; steps: string[]; itemId: string | null; state: string | null } | null;
  failed: { code: string; reason: string; at: string; tries: number } | null;
  /** The latest check on this machine of the hand-in (crew-server lean/checks.ts); null when the repo isn't checked here. */
  machineCheck: MachineCheck | null;
  merged: boolean;
  items: Item[];
  startProblems: string[];
  /** The times the owner stepped in on this whole task since its brief (work.ts touches); null on a part. */
  touches: { answers: number; messages: number; total: number } | null;
  /** Where it is in the process (docs/plans/process.md W3); null from an older server. */
  process: RecordProcess | null;
  /** What it made: the boards in its thread and its parts', newest first (cards as a thread draws them). */
  boards: BoardCard[];
  /** A part made from the picked design (crew-server migration 135): what it builds and how it is tested. */
  spec: PartSpec | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const STATES: readonly string[] = ["todo", "doing", "review", "done", "dropped"];
const RUNS: readonly string[] = ["running", "done", "failed", "stopped", "lost"];
/** An answer the Weemuu wasn't back on after this long: its turn didn't come, so the owner may let it go on. */
export const RESUME_GRACE_MS = 2 * 60_000;

/** A check on this machine, as the record shows it. */
export type MachineCheck = { commit: string; command: string; state: "running" | "passed" | "failed" | "lost"; code: number | null; tail: string };
const CHECK_STATES = ["running", "passed", "failed", "lost"];

/** The line the record shows for a check on this machine: what ran and how it went. */
export function machineCheckLine(c: MachineCheck): string {
  const at = c.commit.slice(0, 7);
  if (c.state === "running") return `Weemuu is checking ${at} on this machine: ${c.command}`;
  if (c.state === "passed") return `The check on this machine passed for ${at}: ${c.command}`;
  if (c.state === "lost") return `The check of ${at} on this machine was cut short by a restart. Weemuu runs it again.`;
  return `The check on this machine failed for ${at}${c.code === null ? "" : ` (exit ${c.code})`}: ${c.command}`;
}

/** The record's lean part, checked; null for a record without one (an older server). */
export function leanOf(body: unknown): LeanRecord | null {
  if (!isObj(body) || !isObj(body.lean)) return null;
  const l = body.lean;
  if (!isStr(l.ref) || !STATES.includes(l.state as string) || typeof l.running !== "boolean" || !Array.isArray(l.items) || !Array.isArray(l.startProblems)) return null;
  const plan = isObj(l.plan) && typeof l.plan.revision === "number" && isStr(l.plan.summary) && Array.isArray(l.plan.steps) ? { revision: l.plan.revision, summary: l.plan.summary, steps: l.plan.steps.filter(isStr), itemId: isStr(l.plan.itemId) ? l.plan.itemId : null, state: isStr(l.plan.state) ? l.plan.state : null } : null;
  const f = l.failed;
  const failed = isObj(f) && isStr(f.code) && isStr(f.reason) && isStr(f.at) && typeof f.tries === "number" ? { code: f.code, reason: f.reason, at: f.at, tries: f.tries } : null;
  const m = l.machineCheck;
  const machineCheck = isObj(m) && isStr(m.commit) && isStr(m.command) && CHECK_STATES.includes(m.state as string) ? { commit: m.commit, command: m.command, state: m.state as MachineCheck["state"], code: typeof m.code === "number" ? m.code : null, tail: isStr(m.tail) ? m.tail : "" } : null;
  const a = l.agent;
  const r = l.lastRun;
  const lastRun = isObj(r) && RUNS.includes(r.status as string) ? { status: r.status as NonNullable<LeanRecord["lastRun"]>["status"], endedAt: isStr(r.endedAt) ? r.endedAt : null } : null;
  return {
    ref: l.ref,
    state: l.state as TaskState,
    mode: isStr(l.mode) ? l.mode : null,
    trial: l.trial === true,
    chatId: isStr(l.chatId) ? l.chatId : null,
    running: l.running,
    lastRun,
    level: isStr(l.level) ? l.level : null,
    agent: isObj(a) && isStr(a.id) && isStr(a.name) ? { id: a.id, name: a.name, role: isStr(a.role) ? a.role : "" } : null,
    plan,
    process: processOf(l.process),
    boards: Array.isArray(l.boards) ? l.boards.filter(isBoardCard) : [],
    spec: specOf(l.spec),
    failed,
    machineCheck,
    merged: l.merged === true,
    items: l.items.filter(isItem),
    startProblems: l.startProblems.filter(isStr),
    touches: isObj(l.touches) && typeof l.touches.total === "number" && typeof l.touches.answers === "number" && typeof l.touches.messages === "number" ? { answers: l.touches.answers, messages: l.touches.messages, total: l.touches.total } : null,
  };
}

/** "You stepped in 4 times": the owner's answers and words since the brief, on the whole task. */
export function touchesWords(t: { answers: number; messages: number; total: number }): string {
  if (!t.total) return "You haven't stepped in since the brief.";
  const parts = [t.answers ? `${t.answers} ${t.answers === 1 ? "answer" : "answers"}` : "", t.messages ? `${t.messages} ${t.messages === 1 ? "message" : "messages"}` : ""].filter(Boolean);
  return `You stepped in ${t.total === 1 ? "once" : `${t.total} times`} since the brief: ${parts.join(" and ")}.`;
}

/** What waits for the owner on this task, oldest first, then what was asked and answered. */
export function asksOf(l: LeanRecord): { open: Item[]; answered: Item[] } {
  return { open: l.items.filter(isWaiting), answered: l.items.filter((i) => !isWaiting(i)) };
}

/**
 * Where a task that is doing stands, from the run table (running, lastRun) and its asks only, so
 * the record never says a run stopped while one is open, nor offers Go on while its Weemuu comes
 * back with the owner's answer. `stopped`: the owner's Let … go on is the way on.
 */
export type DoingNow = "working" | "plan" | "asks" | "starting" | "resuming" | "stopped" | "ended";
export function doingNow(l: LeanRecord, now = Date.now()): DoingNow {
  if (l.running) return "working";
  if (l.plan?.state === "open" || l.plan?.state === "undone") return "plan";
  if (l.items.some((i) => isWaiting(i))) return "asks";
  const r = l.lastRun;
  if (!r) return "starting";
  if (r.status !== "done") return "stopped";
  // An answer given since its last turn ended: Weemuu brings it back with it.
  const end = r.endedAt ? Date.parse(r.endedAt) : 0;
  const answered = l.items.map((i) => (i.answeredAt ? Date.parse(i.answeredAt) : 0)).filter((t) => t >= end);
  if (answered.length && now - Math.max(...answered) < RESUME_GRACE_MS) return "resuming";
  return "ended";
}

export type RecordAction = { id: "start" | "again" | "drop" | "push" | "merge" | "finish" | "start-over" | "delete"; label: string; yes: boolean };

/** Merge failures Weemuu waits out by itself, trying again each minute (crew-server lean/ship.ts RETRY_CODES). */
const WAITED_OUT = new Set(["ci_pending", "github_down", "check_needed", "check_running"]);

/**
 * Shipping: the owner said Ship yes and the merge only waits (CI still running, GitHub down),
 * so Weemuu merges by itself as soon as it can. Not a failure (WEEM-1).
 */
export function isShipping(l: LeanRecord): boolean {
  return l.state === "review" && !!l.failed && WAITED_OUT.has(l.failed.code) && l.items.some((i) => i.kind === "ship" && i.state === "yes");
}

/**
 * The owner's buttons on the record: Start a task that waits (when nothing stops it), Go on when
 * its run stopped or its turn ended with nothing handed in, Merge again on a merge that failed
 * (Check now while it ships: Weemuu tries by itself, this only doesn't wait the minute; a failed
 * push is Push again on its Ship card), Mark done on a whole task waiting at Ship (12 Dec, EAR-28:
 * deployed and checked, its pull request in a conflict, and no way to close it), and Drop while it's open.
 */
export function actionsOf(l: LeanRecord, now = Date.now()): RecordAction[] {
  const out: RecordAction[] = [];
  if (l.state === "todo" && !l.startProblems.length && l.agent) out.push({ id: "start", label: `Start ${l.ref}`, yes: true });
  if (l.state === "doing" && !l.startProblems.length && l.agent && ["stopped", "ended"].includes(doingNow(l, now))) out.push({ id: "again", label: `Let ${l.agent.name} go on`, yes: true });
  if (l.state === "review" && l.failed) {
    const merge = l.items.some((i) => i.kind === "ship" && i.state === "yes");
    // A push that failed with its Ship or review card open: the card has Push again.
    const onCard = !merge && l.items.some((i) => (i.kind === "ship" || i.kind === "result_to_review") && isWaiting(i));
    if (!onCard) out.push({ id: merge ? "merge" : "push", label: !merge ? "Push again" : isShipping(l) ? "Check now" : "Merge again", yes: false });
  }
  if (l.state === "review" && l.process?.step === "ship" && !l.process.parent && !l.trial) out.push({ id: "finish", label: "Mark done", yes: false });
  if (l.state === "todo" || l.state === "doing" || l.state === "review") out.push({ id: "drop", label: "Drop it", yes: false });
  // A whole task, not a part or a trial: start it over at its brief, or delete it once it's over.
  if (!l.ref.includes(".") && !l.trial) {
    if (l.state !== "done") out.push({ id: "start-over", label: "Start over", yes: false });
    if (l.state === "done" || l.state === "dropped") out.push({ id: "delete", label: "Delete for good", yes: false });
  }
  return out;
}

/** A push or merge that didn't happen, and the way to fix it. */
export function failedView(f: NonNullable<LeanRecord["failed"]>): { text: string; fix: { label: string; href: string } | null } {
  if (f.code === "reconnect") return { text: f.reason, fix: { label: "Reconnect GitHub", href: "/connections.html" } };
  if (f.code === "no_connection" || f.code === "read_only_app") return { text: f.reason, fix: { label: "Open Connections", href: "/connections.html" } };
  return { text: f.reason, fix: null };
}

const DOING_WORDS: Record<DoingNow, (who: string) => string> = {
  working: (who) => `${who} is working on it.`,
  plan: (who) => `${who} waits for your OK on the plan.`,
  asks: (who) => `${who} waits for your answer.`,
  starting: (who) => `${who} is getting started.`,
  resuming: (who) => `${who} goes on with your answer.`,
  stopped: (who) => `${who}'s last run stopped. Let ${who} go on when you're ready.`,
  ended: (who) => `${who} ended a turn without handing it in. Let ${who} go on when you're ready.`,
};

/** A done part whose whole task hasn't shipped: that task's ref (stuck-work.md §6); null otherwise. */
export function shipsWith(l: Pick<LeanRecord, "state" | "process">): string | null {
  const p = l.process?.parent;
  return l.state === "done" && p && p.shipped === false ? p.ref : null;
}

/** The record's tag: To do, Doing, Review or Shipping, Done (Handed over for a part not shipped yet), Dropped. */
export function stateTag(l: LeanRecord): string {
  if (l.trial) return "Trial";
  switch (l.state) {
    case "todo":
      return "To do";
    case "doing":
      return "Doing";
    case "review":
      return isShipping(l) ? "Shipping" : "Review";
    case "done":
      return shipsWith(l) ? "Handed over" : "Done";
    default:
      return "Dropped";
  }
}

/** The state in a line, under the title. */
export function stateLine(l: LeanRecord, now = Date.now()): string {
  const who = l.agent?.name ?? "Its Weemuu";
  switch (l.state) {
    case "todo":
      return l.startProblems.length ? l.startProblems.join(" ") : `Waiting to start. ${who} starts when you say so.`;
    case "doing":
      return DOING_WORDS[doingNow(l, now)](who);
    case "review":
      if (isShipping(l)) return l.failed?.code === "github_down" ? "Shipping. GitHub didn't answer; Weemuu tries again each minute." : "Shipping. Nothing waits for you.";
      return l.failed ? `Handed in. ${l.failed.code === "reconnect" ? "Reconnect GitHub, then push again." : "The push or merge didn't happen yet."}` : "Handed in: it waits for your review.";
    case "done": {
      const whole = shipsWith(l);
      if (whole) return `Handed over. Nothing of it is shipped yet: it ships with ${whole}.`;
      return l.merged ? "Done and merged." : "Done.";
    }
    case "dropped":
      return "Dropped.";
  }
}

/** "13:42", in the browser's time zone unless one is given. */
const clock = (iso: string, timeZone?: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone ? { timeZone } : {}) }).format(new Date(iso));

/**
 * The side's Your yes, from the task's own asks: "Plan OK'd 13:42 · photon02 allowed for this
 * task · Ship yes 13:43". An undone or refused answer isn't a yes; with none yet, what waits.
 */
export function yesLine(l: LeanRecord, timeZone?: string): string {
  const parts: string[] = [];
  for (const i of l.items) {
    if (i.state !== "yes") continue;
    const at = i.answeredAt ? ` ${clock(i.answeredAt, timeZone)}` : "";
    if (i.kind === "plan") parts.push(`Plan OK'd${at}`);
    else if (i.kind === "access") parts.push(`${typeof i.payload.server === "string" ? i.payload.server : "A server"} allowed for this task`);
    else if (i.kind === "ship") parts.push(`Ship yes${at}`);
    else if (i.kind === "result_to_review") parts.push(`Taken${at}`);
    else if (i.kind === "design_pick") parts.push(`Design picked${at}`);
  }
  if (parts.length) return parts.join(" · ");
  return l.items.some((i) => isWaiting(i)) ? "Waiting for it" : "Not asked yet";
}

/** Mark done's question when Weemuu hasn't merged its pull requests (POST /api/tasks/:ref/finish {done: false, unmerged}). */
export function finishQuestion(ref: string, unmerged: readonly string[]): string {
  const prs = unmerged.join(" and ");
  const one = unmerged.length === 1;
  return `${prs} ${one ? "isn't" : "aren't"} merged. Mark ${ref} done anyway? Weemuu won't merge ${one ? "it" : "them"}, and ${one ? "the pull request stays" : "they stay"} open on GitHub.`;
}

/**
 * What an action on the record did, said in a toast: the ⋯ panel closes when the record draws
 * again, so a line in it was never seen (12 Dec: "buttons are there, but no action").
 */
export function actionSaid(id: RecordAction["id"], ref: string, body: unknown): string | null {
  const b = body && typeof body === "object" ? (body as { task?: unknown; failed?: unknown }) : {};
  const t = b.task && typeof b.task === "object" ? (b.task as { stage?: unknown }) : null;
  const f = b.failed && typeof b.failed === "object" ? (b.failed as { reason?: unknown }) : null;
  const failed = typeof f?.reason === "string" ? f.reason : null;
  switch (id) {
    case "finish":
      return `${ref} is done.`;
    case "drop":
      return `${ref} is dropped.`;
    case "merge":
      return t?.stage === "done" ? `${ref} is merged and done.` : failed ? `Still not merged: ${failed}` : `Weemuu is merging ${ref}.`;
    case "push":
      return failed ? `Still not pushed: ${failed}` : `${ref} is pushed.`;
    case "start":
    case "again":
      return `${ref} is started.`;
    default:
      return null;
  }
}
