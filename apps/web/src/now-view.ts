// What the "Now" tab in a chat shows (Roadmap after go live, 1), kept apart from the DOM so
// it can be tested. The shape is crew-server's GET /api/agents/<id>/now (src/now there).
// Steps are the agent's output: shown as text only.

import { elapsedText } from "./live-view.ts";

export interface Step {
  kind: string;
  title: string;
  detail?: string;
  at?: string;
  about?: string;
}
/** The tool call a live run is on, in words, and since when. */
export interface Activity {
  label: string;
  since: string;
}
export interface ProgressLine {
  line: string;
  at: string;
}
export interface NowView {
  live: boolean;
  task: { id: string; title: string } | null;
  run: { id: string; status: string; startedAt: string | null; finishedAt: string | null } | null;
  steps: Step[];
  /** Set while the agent is paused: who paused it and why. Older servers leave it out. */
  paused?: Paused | null;
  /** While live: what it is on now, and its last progress line. Older servers leave them out. */
  activity?: Activity | null;
  progress?: ProgressLine | null;
}
export interface Paused {
  by: "owner" | "budget" | "month_90" | "gate" | "watchdog" | "hire" | null;
  reason: string | null;
  at: string | null;
  canResume: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";

export function isNowView(v: unknown): v is NowView {
  if (!isObj(v) || typeof v.live !== "boolean" || !Array.isArray(v.steps)) return false;
  if (!(v.task === null || (isObj(v.task) && isStr(v.task.id) && isStr(v.task.title)))) return false;
  if (!(v.run === null || (isObj(v.run) && isStr(v.run.id) && isStr(v.run.status)))) return false;
  if (!(v.paused === undefined || v.paused === null || isPaused(v.paused))) return false;
  if (!(v.activity === undefined || v.activity === null || isActivity(v.activity))) return false;
  if (!(v.progress === undefined || v.progress === null || isProgress(v.progress))) return false;
  return v.steps.every((s) => isObj(s) && isStr(s.kind) && isStr(s.title) && (s.detail === undefined || isStr(s.detail)));
}

export const isActivity = (v: unknown): v is Activity => isObj(v) && isStr(v.label) && isStr(v.since) && !Number.isNaN(Date.parse(v.since));
export const isProgress = (v: unknown): v is ProgressLine => isObj(v) && isStr(v.line) && isStr(v.at);

/** "Running the full checks · 2 min 22 s": the activity label with its timer. */
export function activityText(a: Activity, now: number): string {
  return `${a.label} · ${elapsedText(Math.max(0, now - Date.parse(a.since)))}`;
}

const BY = ["owner", "budget", "month_90", "gate", "watchdog", "hire"];
function isPaused(v: unknown): v is Paused {
  return isObj(v) && (v.by === null || BY.includes(v.by as string)) && (v.reason === null || isStr(v.reason)) && (v.at === null || isStr(v.at)) && typeof v.canResume === "boolean";
}

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** Who paused the agent and why, in Weemuu's words; and, after a stop, what to check first. */
export function pausedText(p: Paused, name: string): string {
  if (p.by === "hire") return `${name} is a new hire, paused until you take ${name} live after the trial.`;
  if (p.by === "owner") return `You paused ${name}.`;
  // The budget's own words name the share; the owner needs what happens and what to do.
  if (p.by === "budget") return `This month's limit is used up, so Weemuu paused ${name}. Raise the limit and Weemuu resumes ${name} by itself.`;
  // The 90% pause: the limit isn't used up, and raising it resumes nobody. The last 10% is the
  // owner's to spend, by pressing Resume (crew-server's resumeBudgetStops never resumes it).
  if (p.by === "month_90") return `The team has used 90% of this month's limit, so Weemuu paused ${name} and cancelled nothing. Press Resume when you want ${name} to go on; Weemuu won't resume ${name} by itself.`;
  if (p.by && p.reason) {
    const check = p.canResume && (p.by === "gate" || p.by === "watchdog") ? ` Check Your turn on Work before you resume ${name}.` : "";
    return `Weemuu paused ${name}: ${sentence(p.reason.replace(/^Paused \S+ because /, ""))}${check}`;
  }
  return `${name} is paused.`;
}

export const liveText = (v: NowView, name: string) => (v.task ? `${name} is working on: ${v.task.title}` : `${name} is working.`);

function ago(iso: string | null, now: number): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return "";
  const m = Math.max(0, Math.floor((now - at) / 60_000));
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
  if (m < 1) return "just now";
  if (m < 60) return plural(m, "minute");
  const h = Math.floor(m / 60);
  return h < 24 ? plural(h, "hour") : plural(Math.floor(h / 24), "day");
}

export function idleText(v: NowView, now: number): string {
  if (!v.run) return "Not working right now. Nothing yet.";
  const when = ago(v.run.finishedAt ?? v.run.startedAt, now);
  return `Not working right now. Last: ${v.task?.title ?? "a run"}${when ? ` (${when})` : ""}.`;
}

const message = (body: unknown) => (isObj(body) && isStr(body.message) && isStr(body.error) ? body.message : null);

export function nowError(status: number, body: unknown): string {
  if (status === 0) return "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";
  if (status === 401) return "You're signed out.";
  return message(body) ?? "Weemuu couldn't read what the agent is doing. Try again.";
}

export function pauseError(status: number, body: unknown): string {
  if (status === 0) return "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";
  return message(body) ?? "Weemuu couldn't pause the agent. Try again.";
}

export function resumeError(status: number, body: unknown): string {
  if (status === 0) return "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";
  return message(body) ?? "Weemuu couldn't resume the agent. Try again.";
}

/** One thing the owner can do about a stop: a link, as a button. */
export type Fix = { label: string; href: string };
export const RAISE_LIMIT: Fix = { label: "See this month on Team", href: "/team.html" };

/** The button under a pause: what fixes it, when there is one thing to do. */
export function pausedFix(p: Paused, task: { id: string } | null = null): Fix | null {
  if (p.by === "budget") return RAISE_LIMIT;
  // The exact thing, not the whole list (change 14): the task's record holds its ask.
  if ((p.by === "gate" || p.by === "watchdog") && p.canResume) return task ? { label: "Open what needs you", href: `/n.html?task=${encodeURIComponent(task.id)}` } : { label: "See what needs you", href: "/work.html" };
  return null;
}

/** The gate's checks, as the owner reads them: what is wrong, not how Weemuu found out. */
const PLAIN: [RegExp, (name: string) => string][] = [
  [/^its working folder/, (n) => `${n}'s working folder isn't the one Weemuu set up`],
  [/^its run config|^Weemuu couldn't set its environment/, (n) => `Weemuu couldn't prepare ${n}'s run settings`],
  [/sandbox can't|no OS sandbox|bwrap|userns/i, () => "this server can't run agents in their sandbox right now"],
  [/can't count this month's usage|usage can't be counted/i, () => "Weemuu can't count this month's usage right now"],
  [/open refreshes of more than one project/, (n) => `${n} has two refreshes open in different projects`],
];
// A check that only says the checks above it failed adds nothing for the owner.
const FOLLOWS = /because the checks above failed/;

/**
 * A refused Resume: one sentence, the button that fixes it when there is one, and the
 * checks' own words folded under it.
 */
export function resumeProblem(status: number, body: unknown, name: string): { text: string; fix: Fix | null; details: string[] } {
  const code = isObj(body) && isStr(body.error) ? body.error : null;
  const msg = message(body);
  if (code === "budget_stopped") return { text: `This month's limit for ${name} is used up. Raise it and Weemuu resumes ${name} by itself.`, fix: RAISE_LIMIT, details: [] };
  const won = msg ? /^Weemuu won't resume [^:]+: (.*?)\.?$/s.exec(msg) : null;
  if (code === "not_safe" && won) {
    const details = won[1]!.split("; ").filter((d) => d && !FOLLOWS.test(d));
    const first = details[0] ?? "";
    const plain = PLAIN.find(([re]) => re.test(first))?.[1](name) ?? first;
    return { text: sentence(`Weemuu won't resume ${name}: ${plain}`), fix: null, details };
  }
  return { text: resumeError(status, body), fix: null, details: [] };
}
