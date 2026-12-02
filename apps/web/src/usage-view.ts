// "This month": how much of the owner's Claude plan the team has used, as GET /api/usage
// counts it. Pure, so it is unit-tested; team.ts puts it on the page as text.

export type Level = "ok" | "near" | "at";

export interface Amount {
  used: number;
  limit: number;
  /** Worked out by crew-server as the budget rules do: near = past the warning share, at = capped. */
  level: Level;
}

export interface UsageView {
  plan: "light" | "normal" | "heavy" | "custom" | null;
  stopped: boolean;
  month: { start: string; resets: string };
  warnAt: number;
  team: { runs: Amount; hours: Amount; estimatedUsd: Amount };
  agents: { agentId?: string; agent: string; runs: Amount; hours: Amount; estimatedUsd: Amount; /** The owner set this Weemuu's own monthly cap. */ ownCap?: boolean; /** Ran 1000 times or more this month: at least these numbers. */ atLeast?: boolean }[];
  /** More than 1000 runs this month: the team is at its run cap, and the totals are at least these. */
  atLeast?: boolean;
  /** What trials used this month, already in the team's total. Null or missing without trials. */
  trials?: { runs: number; hours: number; estimatedUsd: number } | null;
}

const LEVELS: readonly string[] = ["ok", "near", "at"];
const isAmount = (v: unknown): v is Amount =>
  !!v && typeof v === "object" && typeof (v as Amount).used === "number" && typeof (v as Amount).limit === "number" && LEVELS.includes((v as Amount).level);

export function isUsageView(v: unknown): v is UsageView {
  if (!v || typeof v !== "object") return false;
  const o = v as Partial<UsageView>;
  return (
    typeof o.stopped === "boolean" &&
    typeof o.warnAt === "number" &&
    !!o.month &&
    typeof o.month.resets === "string" &&
    !!o.team &&
    isAmount(o.team.runs) &&
    isAmount(o.team.hours) &&
    isAmount(o.team.estimatedUsd) &&
    Array.isArray(o.agents)
  );
}

const PLAN_NAMES = { light: "Light", normal: "Normal", heavy: "Heavy", custom: "Custom" } as const;

/** The card's first line: which share of the plan, or that everything is stopped. */
export function planLine(v: UsageView): string {
  if (v.stopped || v.plan === null) return "Every agent is stopped: the monthly limits are missing or broken. Pick a monthly limit in Set up, under Your company and goals.";
  if (v.plan === "custom") return "Your team uses hand-set monthly limits on your Claude plan.";
  return `Your team uses the ${PLAN_NAMES[v.plan]} share of your Claude plan.`;
}

/** Up to two decimals, no trailing zeros: 2, 1.5, 9.96, 0.04. */
const num = (n: number) => String(Math.round(n * 100) / 100);

export const runsText = (a: Amount) => `${num(a.used)} of ${num(a.limit)} runs`;
export const hoursText = (a: Amount) => `${num(a.used)} of ${num(a.limit)} hours`;
export const valueText = (a: Amount) => `$${a.used.toFixed(2)} of $${a.limit.toFixed(2)} estimated API value`;

/** Why the dollar figure is there: it's a third cap, not a bill. */
export const VALUE_NOTE = "The estimated API value is a third cap next to runs and hours. Nothing is billed: your plan covers the runs.";

const worst = (levels: Level[]): Level => (levels.includes("at") ? "at" : levels.includes("near") ? "near" : "ok");

/** The same in words, so it doesn't rest on colour: "", " · near its limit", " · stopped: at its limit". */
export function levelText(l: Level): string {
  return l === "at" ? " · stopped: at its limit" : l === "near" ? " · near its limit" : "";
}

export const agentLevel = (a: UsageView["agents"][number]): Level => worst([a.runs.level, a.hours.level, a.estimatedUsd.level]);

export const agentText = (a: UsageView["agents"][number]) =>
  `${a.agent}: ${a.atLeast ? "at least " : ""}${runsText(a.runs)}, ${hoursText(a.hours)}, ${valueText(a.estimatedUsd)}${levelText(agentLevel(a))}`;

/** Past 1000 runs in a month: what the totals mean then. Null in a normal month. */
export function atLeastText(v: UsageView): string | null {
  return v.atLeast ? "More than 1000 runs this month, so the team is at its run cap. Weemuu counted them Weemuu by Weemuu; the numbers are at least these." : null;
}

/**
 * "25 Nov 22:14": Weemuu's one date format (the design's), day before month and a 24-hour clock,
 * whatever the browser's language; in the owner's time zone unless one is given.
 */
export function dayTime(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).formatToParts(d);
  const part = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "";
  return `${part("day")} ${part("month")} ${part("hour")}:${part("minute")}`;
}

/**
 * When the month's counts start again, as the server keeps the month: at 00:00 UTC on the 1st.
 * Said in UTC, so it never pretends the reset is at a local 01:00 ("1 Dec, 00:00 UTC").
 */
export function resetsText(iso: string): string {
  const at = dayTime(iso, "UTC");
  return at ? `Counts start again ${at.replace(/ (\d\d:\d\d)$/, ", $1")} UTC.` : "";
}


/** "Trials this month: 3 runs, 0.25 h, about $1.20. That's counted in the team's use above." */
export function trialsText(t: UsageView["trials"]): string | null {
  if (!t || t.runs <= 0) return null;
  const runs = t.runs === 1 ? "1 run" : `${t.runs} runs`;
  return `Trials this month: ${runs}, ${t.hours} h, about $${t.estimatedUsd.toFixed(2)}. That's counted in the team's use above.`;
}
