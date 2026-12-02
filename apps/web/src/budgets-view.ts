// The Budgets page (review 2, "Budgets and the watchdog"): the month's total as the hero, each
// Weemuu's cap with − and + in $5 steps, the rules that stop work, and the last stops. Pure, so
// it is unit-tested; budgets.ts puts it on the page as text.
import { dayTime, type Amount, type UsageView } from "./usage-view.ts";

/** The step of − and +, and the bounds, as crew-server checks them (budgets/caps.ts). */
export const CAP_STEP = 5;
export const CAP_MAX = 10_000;

/** "$240" for whole dollars, "$76.10" otherwise. */
export function money(n: number): string {
  const c = Math.round(n * 100) / 100;
  return Number.isInteger(c) ? `$${c}` : `$${c.toFixed(2)}`;
}

/** "$76.10 of $240": what an amount used of its cap, in dollars. */
export const ofText = (a: Amount) => `${money(a.used)} of ${money(a.limit)}`;

/** The hero line: "$76.10 of $240 this month", or "At least …" past 1000 runs. */
export function heroText(v: UsageView): string {
  const line = `${ofText(v.team.estimatedUsd)} this month`;
  return v.atLeast ? `At least ${line}` : line;
}

/** The bar's fill, 0 to 100. */
export function share(a: Amount): number {
  if (!(a.limit > 0)) return a.used > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((a.used / a.limit) * 100)));
}

/** "November", in the owner's language and time zone. */
export function monthName(iso: string, locale?: string, timeZone = "UTC"): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat(locale, { month: "long", timeZone }).format(d);
}

/**
 * The cap one step up or down, on the $5 grid: a share's cap of $52.20 goes to $55 or $50.
 * Null when it can't go further ($5 at the bottom, $10,000 at the top).
 */
export function stepCap(current: number, dir: 1 | -1): number | null {
  const next = dir > 0 ? Math.floor(current / CAP_STEP + 1e-9) * CAP_STEP + CAP_STEP : Math.ceil(current / CAP_STEP - 1e-9) * CAP_STEP - CAP_STEP;
  return next < CAP_STEP || next > CAP_MAX ? null : next;
}

/** The words under a Weemuu's row: whose cap it is, and how close. */
export function capNote(a: UsageView["agents"][number]): string {
  const whose = a.ownCap ? "Its own cap" : "The share's cap";
  const lvl = a.estimatedUsd.level === "at" ? " · stopped: at its cap" : a.estimatedUsd.level === "near" ? " · near its cap" : "";
  return `${whose}${lvl}${a.atLeast ? " · at least, past 1000 runs" : ""}`;
}

/**
 * The rules that are always on, in true words, as crew-server runs them (budgets/enforce.ts,
 * watchdog/watchdog.ts). None has a switch: each is a safety rule, changed only in code with the
 * owner's yes.
 */
export function alwaysOn(warnAt: number): string[] {
  const pct = Math.round(warnAt * 100);
  return [
    `You are warned at ${pct}% of any monthly cap`,
    "A Weemuu at its own cap is stopped: its runs are cancelled and it is paused",
    "A Weemuu that wakes itself is stopped and paused",
    // watchdog.ts: the task is cancelled and the Weemuu paused; a proposal only while its weekly allowance lasts.
    "A task a Weemuu makes on its own is cancelled and the Weemuu paused; it comes to you as a proposal while that Weemuu has proposals left this week",
    "Everyone is paused at the team's 100% cap, and live runs are cancelled",
    "Nothing new starts while usage can't be read",
  ];
}

/** The four rules the owner can switch off (crew-server watchdog/rules.ts), as GET /api/watchdog/rules gives them. */
export type RuleId = "failed_tries" | "plan_cap" | "stuck" | "month_90";
export interface Rule {
  id: RuleId;
  name: string;
  on: boolean;
  changedAt: string | null;
}

const RULE_IDS: readonly string[] = ["failed_tries", "plan_cap", "stuck", "month_90"];

export function isRules(v: unknown): v is { rules: Rule[]; off: number } {
  if (!v || typeof v !== "object") return false;
  const o = v as { rules?: unknown; off?: unknown };
  return typeof o.off === "number" && Array.isArray(o.rules) && o.rules.every((r) => !!r && typeof r === "object" && RULE_IDS.includes((r as Rule).id) && typeof (r as Rule).name === "string" && typeof (r as Rule).on === "boolean");
}

/** What each switchable rule does, in one sentence. */
export const RULE_WHAT: Record<RuleId, string> = {
  failed_tries: "When a task's runs end without finishing it 3 times, it stops and comes to you.",
  plan_cap: "A plan stops when its runs have cost its cap, and asks you to raise it.",
  stuck: "Weemuu asks a Weemuu for a progress line after 45 quiet minutes, and pauses it 5 minutes later.",
  month_90: "At 90% of the team's monthly cap every Weemuu is paused once, so the last 10% is yours.",
};

/** Which switchable rule made a stop in Last stops, by its log action; null for an always-on rule. */
export function stopRule(action: string): RuleId | null {
  if (action === "flow.run_lost") return "failed_tries";
  if (action === "plan.stopped") return "plan_cap";
  if (action === "watchdog.stuck") return "stuck";
  if (action === "budget.month_90" || action === "budget.month_90_paused") return "month_90";
  return null;
}

/** The confirm before turning a rule off. Turning one on needs none. */
export function offConfirm(rule: Pick<Rule, "name">): { question: string; keep: string; off: string; note: string } {
  return { question: `${rule.name} off?`, keep: "Keep", off: "Turn off", note: "The change is logged with who and when. You can turn it on again here at any time." };
}

/** "1 watchdog rule off": the calm line while any rule is off; null when none is. */
export function rulesOffText(off: number): string | null {
  if (!Number.isInteger(off) || off <= 0) return null;
  return off === 1 ? "1 watchdog rule off" : `${off} watchdog rules off`;
}

export interface Stop {
  at: string;
  action: string;
  agentId: string | null;
  summary: string;
}

export function isStops(v: unknown): v is { stops: Stop[] } {
  if (!v || typeof v !== "object" || !Array.isArray((v as { stops?: unknown }).stops)) return false;
  return (v as { stops: unknown[] }).stops.every(
    (s) => !!s && typeof s === "object" && typeof (s as Stop).at === "string" && typeof (s as Stop).summary === "string",
  );
}

/** When a stop happened: "25 Nov 22:14", local time. */
export const stopWhen = (iso: string, timeZone?: string): string => dayTime(iso, timeZone);

/** What a failed cap change says, from crew-server's error code. */
export function capError(status: number, code: string | null): string {
  if (status === 401) return "You're signed out. Sign in again to change a cap.";
  if (code === "limits_invalid") return "The budget limits are broken, so every Weemuu is stopped. Fix them in Set up first.";
  if (code === "invalid_cap" || code === "bad_input") return `A cap is a whole number of $${CAP_STEP} steps, from $${CAP_STEP} to $${CAP_MAX.toLocaleString("en")}.`;
  if (status === 404) return "That Weemuu isn't on the team any more.";
  return "Weemuu couldn't save the cap. Try again.";
}
