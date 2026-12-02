// Company's numbers (docs/plans/company.md; the canvas page "Simple"): the shapes crew-server
// sends (lean/company-numbers.ts) and every word and decision the overview draws, pure and
// unit-tested. One answer per screen: the headline sentence, the six bars, then at most one
// card or one calm "Quality held". Types mirror crew-server's, not imported from it.

export type Way = "explorer" | "maker" | "finisher" | "skeptic";
export type GuardId = "sent_back" | "fix_ups" | "after_hours";
export interface Rate {
  n: number;
  of: number;
}
export interface Guard {
  id: GuardId;
  now: Rate;
  before: Rate;
  tripped: boolean;
}
export interface Person {
  id: string;
  name: string;
  role: string;
}
export interface TeamFace extends Person {
  way: Way | null;
}
export type Noticed =
  | { key: string; kind: "guard"; guard: GuardId; now: Rate; before: Rate; skeptic: boolean }
  | { key: string; kind: "one_way"; way: Way; size: number; ideas: { now: number; before: number }; shipped: { now: number; before: number } };
export interface Counts {
  asks: number;
  shipped: number;
}
export interface CompanyOverview {
  ready: boolean;
  shippedEver: number;
  firstShipped: (Person | null)[];
  onIt: Person | null;
  headline: Counts & { before: Counts };
  weeks: Counts[];
  guards: Guard[];
  noticed: Noticed | null;
  culture: string[];
  team: TeamFace[];
  week: { shipped: number };
}

const WAYS: readonly string[] = ["explorer", "maker", "finisher", "skeptic"];
const GUARDS: readonly string[] = ["sent_back", "fix_ups", "after_hours"];
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const str = (v: unknown): v is string => typeof v === "string";
const isRate = (v: unknown): v is Rate => obj(v) && num(v.n) && num(v.of);
const isCounts = (v: unknown): v is Counts => obj(v) && num(v.asks) && num(v.shipped);
const isPerson = (v: unknown): v is Person => obj(v) && str(v.id) && str(v.name) && str(v.role);
const isGuard = (v: unknown): v is Guard => obj(v) && GUARDS.includes(v.id as string) && isRate(v.now) && isRate(v.before) && typeof v.tripped === "boolean";
function isNoticed(v: unknown): v is Noticed {
  if (!obj(v) || !str(v.key)) return false;
  if (v.kind === "guard") return GUARDS.includes(v.guard as string) && isRate(v.now) && isRate(v.before) && typeof v.skeptic === "boolean";
  if (v.kind === "one_way") return WAYS.includes(v.way as string) && num(v.size) && obj(v.ideas) && num(v.ideas.now) && num(v.ideas.before) && obj(v.shipped) && num(v.shipped.now) && num(v.shipped.before);
  return false;
}

/** GET /api/company. */
export function isCompanyOverview(v: unknown): v is CompanyOverview {
  if (!obj(v)) return false;
  const h = v.headline as Record<string, unknown> | undefined;
  return (
    typeof v.ready === "boolean" &&
    num(v.shippedEver) &&
    Array.isArray(v.firstShipped) &&
    v.firstShipped.every((p) => p === null || isPerson(p)) &&
    (v.onIt === null || isPerson(v.onIt)) &&
    isCounts(h) &&
    isCounts(h.before) &&
    Array.isArray(v.weeks) &&
    v.weeks.every(isCounts) &&
    Array.isArray(v.guards) &&
    v.guards.every(isGuard) &&
    (v.noticed === null || isNoticed(v.noticed)) &&
    Array.isArray(v.culture) &&
    v.culture.every(str) &&
    Array.isArray(v.team) &&
    v.team.every((m) => isPerson(m) && ((m as TeamFace).way === null || WAYS.includes((m as TeamFace).way as string))) &&
    obj(v.week) &&
    num(v.week.shipped)
  );
}

/** asks ÷ shipped, or null with nothing shipped. */
export const ratio = (c: Counts): number | null => (c.shipped > 0 ? c.asks / c.shipped : null);

/** One decimal, without a trailing ".0": 1.6, 2, 0.3. */
export function fmt(x: number): string {
  const r = Math.round(x * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** "1.6 times", "once", "2 times". */
const times = (x: number) => (fmt(x) === "1" ? "once" : `${fmt(x)} times`);

/** The overview's one answer: the sentence, the line under it, and where the count starts. */
export function headline(o: Pick<CompanyOverview, "headline">): { h1: string; sub: string; value: number | null; from: number | null } {
  const now = ratio(o.headline);
  const before = ratio(o.headline.before);
  if (now === null) return { h1: "Nothing shipped in the last four weeks.", sub: o.headline.asks ? `The team needed you ${o.headline.asks === 1 ? "once" : `${o.headline.asks} times`}.` : "A quiet month.", value: null, from: null };
  const h1 = now === 0 ? "The team shipped without needing you." : `The team needed you ${times(now)} per thing it shipped.`;
  let sub: string;
  if (before === null) sub = `${o.headline.shipped} shipped in the last four weeks.`;
  else if (fmt(before) === fmt(now)) sub = "The same as the four weeks before.";
  else sub = `${now < before ? "Down" : "Up"} from ${fmt(before)} the four weeks before.`;
  return { h1, sub, value: now, from: before };
}

/** The six bars: heights 0–1 against the tallest, the label on the last, and words for a screen reader. */
export function bars(weeks: readonly Counts[]): { heights: (number | null)[]; label: string; aria: string } {
  const values = weeks.map(ratio);
  const top = Math.max(0, ...values.filter((x): x is number => x !== null));
  const heights = values.map((x) => (x === null ? null : top > 0 ? Math.max(0.04, x / top) : 0.04));
  const last = values[values.length - 1];
  const shown = values.filter((x): x is number => x !== null);
  const first = shown[0];
  const end = shown[shown.length - 1];
  const aria = shown.length < 2 || first === undefined || end === undefined ? "Six weeks: too little shipped to draw a trend." : `Six weeks, ${end < first ? "falling" : end > first ? "rising" : "level"} from ${fmt(first)} to ${fmt(end)}.`;
  return { heights, label: last === null || last === undefined ? "–" : fmt(last), aria };
}

/** The calm line, only when nothing is tripped and no card shows. */
export const qualityHeld = (o: Pick<CompanyOverview, "ready" | "guards" | "noticed">): boolean => o.ready && !o.noticed && !o.guards.some((g) => g.tripped);

const WAY_PLURAL: Record<Way, string> = { explorer: "Explorers", maker: "Makers", finisher: "Finishers", skeptic: "Skeptics" };

export interface CardWords {
  title: string;
  body: string;
  action: { label: string; href: string; primary: boolean };
}

/** The one noticed card's words; "But" only when the headline got better (the answer first, then the catch). */
export function cardWords(n: Noticed, o: Pick<CompanyOverview, "headline">): CardWords {
  if (n.kind === "one_way")
    return {
      title: `${n.ideas.now} ideas, ${n.shipped.now} shipped.`,
      body: `All ${WAY_PLURAL[n.way]}. Grey is the four weeks before: ${n.ideas.before} ideas, ${n.shipped.before} shipped.`,
      action: { label: "Who's next?", href: "/hire.html", primary: false },
    };
  const now = ratio(o.headline);
  const before = ratio(o.headline.before);
  const but = now !== null && before !== null && now < before ? "But " : "";
  const was = `The four weeks before: ${n.before.n} of ${n.before.of}.`;
  const who = n.skeptic ? { label: "See the work", href: "/work.html", primary: true } : { label: "Who's next?", href: "/hire.html", primary: true };
  if (n.guard === "sent_back") return { title: `${but}${n.now.n} of ${n.now.of} hand-ins came back.`, body: `Fewer asks only helps if the work holds. ${was}`, action: who };
  if (n.guard === "fix_ups") return { title: `${but}${n.now.n} of ${n.now.of} shipped tasks needed a fix.`, body: `A later task named each one within two weeks. ${was}`, action: who };
  return { title: `${but}${n.now.n} of ${n.now.of} answers came outside your hours.`, body: `Fewer asks only helps if they can wait for you. ${was}`, action: { label: "See your week", href: "#week", primary: true } };
}

/** Bar widths for the one-way card, 0–1 against the largest of the four. */
export function oneWayBars(n: Extract<Noticed, { kind: "one_way" }>): { ideas: [number, number]; shipped: [number, number] } {
  const top = Math.max(1, n.ideas.now, n.ideas.before, n.shipped.now, n.shipped.before);
  return { ideas: [n.ideas.now / top, n.ideas.before / top], shipped: [n.shipped.now / top, n.shipped.before / top] };
}

/** Day one: the sentence, the line, and the three marks (who shipped each, who is on the next). */
export function dayOne(o: Pick<CompanyOverview, "shippedEver" | "firstShipped" | "onIt">, ready = 3): { h1: string; sub: string; marks: { state: "done" | "next" | "empty"; who: Person | null }[]; aria: string } {
  const n = Math.min(o.shippedEver, ready);
  const sub = o.onIt ? `${o.onIt.name} is on the ${n === 0 ? "first" : "next"} one.` : n === 0 ? "Give a Weemuu its first task." : `${n} of ${ready} shipped.`;
  const marks = Array.from({ length: ready }, (_, i) => (i < n ? { state: "done" as const, who: o.firstShipped[i] ?? null } : i === n ? { state: "next" as const, who: o.onIt } : { state: "empty" as const, who: null }));
  return { h1: `Your numbers start after ${ready} shipped tasks.`, sub, marks, aria: `${n} of ${ready} shipped` };
}

/** The Team row's words when the team is all one way ("3 Explorers"), else null: faces instead. */
export function teamValue(team: readonly TeamFace[]): string | null {
  if (!team.length) return "No one yet";
  const ways = new Set(team.map((m) => m.way));
  const w = team[0]!.way;
  return team.length >= 2 && ways.size === 1 && w ? `${team.length} ${WAY_PLURAL[w]}` : null;
}

/** The Culture row's value: "Learning, Results", or "Not picked". */
export const cultureValue = (ids: readonly string[], names: Readonly<Record<string, string>>) => (ids.length ? ids.map((i) => names[i] ?? i).join(", ") : "Not picked");

/** Why the overview couldn't load. */
export function overviewError(status: number): { text: string; signIn: boolean } {
  if (status === 401) return { text: "Sign in to see your company.", signIn: true };
  if (status === 403) return { text: "Only the owner sees Company.", signIn: false };
  return { text: "Weemuu couldn't read your numbers right now. Nothing changed.", signIn: false };
}

/** cubic-bezier(.16,1,.3,1) at t (0–1): the count's curve, matching --motion-settle. */
export function settle(t: number, p1x = 0.16, p1y = 1, p2x = 0.3, p2y = 1): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const bx = (u: number) => 3 * (1 - u) * (1 - u) * u * p1x + 3 * (1 - u) * u * u * p2x + u * u * u;
  const by = (u: number) => 3 * (1 - u) * (1 - u) * u * p1y + 3 * (1 - u) * u * u * p2y + u * u * u;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (bx(mid) < t) lo = mid;
    else hi = mid;
  }
  return by((lo + hi) / 2);
}

/** GET /api/company/week. */
export interface WeekView {
  from: string;
  to: string;
  days: { date: string; inside: number; outside: number }[];
  shipped: { ref: string; title: string }[];
  needed: number;
  outside: number;
  guard: { guard: GuardId; now: Rate; before: Rate } | null;
  hours: { start: number; end: number };
  timeZone: string;
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function isWeekView(v: unknown): v is WeekView {
  if (!obj(v)) return false;
  const g = v.guard as Record<string, unknown> | null;
  const hours = v.hours as Record<string, unknown> | undefined;
  return (
    str(v.from) &&
    DATE.test(v.from) &&
    str(v.to) &&
    DATE.test(v.to) &&
    Array.isArray(v.days) &&
    v.days.length === 7 &&
    v.days.every((d) => obj(d) && str(d.date) && DATE.test(d.date) && num(d.inside) && num(d.outside)) &&
    Array.isArray(v.shipped) &&
    v.shipped.every((s) => obj(s) && str(s.ref) && str(s.title)) &&
    num(v.needed) &&
    num(v.outside) &&
    (g === null || (obj(g) && GUARDS.includes(g.guard as string) && isRate(g.now) && isRate(g.before))) &&
    obj(hours) &&
    num(hours.start) &&
    num(hours.end) &&
    str(v.timeZone)
  );
}

/** GET|PUT /api/company/settings. */
export interface OwnerSettings {
  hours: { start: number; end: number };
  timeZone: string;
  timeZoneSaved: boolean;
  weekTelegram: boolean;
}
export const isOwnerSettings = (v: unknown): v is OwnerSettings => obj(v) && obj(v.hours) && num(v.hours.start) && num(v.hours.end) && str(v.timeZone) && typeof v.timeZoneSaved === "boolean" && typeof v.weekTelegram === "boolean";

const day = (date: string) => new Date(`${date}T12:00:00Z`);
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "24 to 30 November", "26 November to 2 December". */
export function weekRange(from: string, to: string): string {
  const a = day(from);
  const b = day(to);
  return a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()} to ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}` : `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} to ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}`;
}

/** At most this many dots a day; more say "+n". */
export const MAX_DOTS = 6;

/** Your week's words: the answer, the dates, one dot per ask per day, one line under. */
export function weekWords(w: WeekView): {
  h1: string;
  sub: string;
  days: { letter: string; name: string; dots: ("in" | "out")[]; more: number }[];
  aria: string;
  line: string | null;
  guard: { title: string; action: { label: string; href: string } } | null;
  held: boolean;
} {
  const shipped = w.shipped.length;
  const h1 = `${shipped} ${shipped === 1 ? "thing" : "things"} shipped. ${w.needed === 0 ? "You weren't needed." : `You were needed ${w.needed === 1 ? "once" : `${w.needed} times`}.`}`;
  const days = w.days.map((d) => {
    const name = DAY_NAMES[day(d.date).getUTCDay()]!;
    const all: ("in" | "out")[] = [...Array<"in">(d.inside).fill("in"), ...Array<"out">(d.outside).fill("out")];
    return { letter: name[0]!, name, dots: all.slice(0, MAX_DOTS), more: Math.max(0, all.length - MAX_DOTS) };
  });
  const aria = `Asks per day: ${w.days.map((d, i) => `${days[i]!.name} ${d.inside + d.outside}${d.outside ? `, ${d.outside} outside your hours` : ""}`).join("; ")}.`;
  const outDays = days.filter((_, i) => w.days[i]!.outside > 0).map((d) => d.name);
  const line = w.outside === 0 ? null : w.outside === 1 ? `The open dot: ${outDays[0]}. It could have waited.` : `Open dots came outside your hours: ${outDays.join(", ")}.`;
  const guard = w.guard
    ? {
        title: w.guard.guard === "sent_back" ? `${w.guard.now.n} of ${w.guard.now.of} hand-ins came back this month.` : w.guard.guard === "fix_ups" ? `${w.guard.now.n} of ${w.guard.now.of} shipped tasks needed a fix this month.` : `${w.guard.now.n} of ${w.guard.now.of} answers came outside your hours this month.`,
        action: w.guard.guard === "after_hours" ? { label: "Set your hours", href: "#week-hours" } : { label: "Who's next?", href: "/hire.html" },
      }
    : null;
  return { h1, sub: weekRange(w.from, w.to), days, aria, line, guard, held: !w.guard };
}

/** "Mon–Fri 08–17". */
export const hoursText = (h: { start: number; end: number }) => `Mon–Fri ${String(h.start).padStart(2, "0")}–${String(h.end).padStart(2, "0")}`;

/** A Weemuu's numbers (GET /api/company/weemuus/:id). */
export type MeasureId = "options" | "days" | "first_ok" | "checked" | "shipped";
export interface Period {
  value: number | null;
  n: number;
  of: number;
}
export interface AgentNumbers extends TeamFace {
  ready: boolean;
  measure: MeasureId;
  periods: Period[];
  more: { shipped: number; sentBack: Rate; asks: number };
}
const MEASURES: readonly string[] = ["options", "days", "first_ok", "checked", "shipped"];
const isPeriod = (v: unknown): v is Period => obj(v) && (v.value === null || num(v.value)) && num(v.n) && num(v.of);
export const isAgentNumbers = (v: unknown): v is AgentNumbers =>
  obj(v) && isPerson(v) && (v.way === null || WAYS.includes(v.way as string)) && typeof v.ready === "boolean" && MEASURES.includes(v.measure as string) && Array.isArray(v.periods) && v.periods.length === 4 && v.periods.every(isPeriod) && obj(v.more) && num(v.more.shipped) && isRate(v.more.sentBack) && num(v.more.asks);

/** The sentence for one period of a measure; null when there's nothing to say. */
function said(m: MeasureId, p: Period): string | null {
  if (p.value === null) return null;
  if (m === "options") return `${fmt(p.value)} options per design pick`;
  if (m === "days") return `${fmt(p.value)} ${fmt(p.value) === "1" ? "day" : "days"} from first run to done`;
  if (m === "first_ok") return `${p.n} of ${p.of} plans OK'd the first time`;
  if (m === "checked") return `checked ${p.n} of ${p.of} shipped tasks before hand-in`;
  return `${p.n} ${p.n === 1 ? "thing" : "things"} shipped`;
}
const short = (m: MeasureId, p: Period) => (m === "first_ok" || m === "checked" ? `${p.n} of ${p.of}` : p.value === null ? "–" : fmt(p.value));
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** A Weemuu's one answer, its line, four bars, the row's short value. Lower is better only for days. */
export function agentWords(a: AgentNumbers): { h1: string; sub: string; heights: (number | null)[]; aria: string; value: string; more: string[]; moreValue: string } {
  const sentBack = a.more.sentBack;
  const more = [`Shipped in the last four weeks: ${a.more.shipped}.`, `Hand-ins sent back: ${sentBack.n} of ${sentBack.of}.`, `Times it needed you: ${a.more.asks}.`];
  const moreValue = sentBack.of >= 5 && sentBack.n / sentBack.of >= 0.2 ? `${sentBack.n} of ${sentBack.of} came back` : "All fine";
  if (!a.ready) return { h1: "Numbers show after 3 shipped tasks.", sub: a.more.shipped || a.measure === "checked" ? "Not enough yet." : `${a.name} hasn't shipped one yet.`, heights: [], aria: "", value: "After 3 shipped", more, moreValue };
  const last = a.periods[3]!;
  const before = a.periods[2]!;
  const now = said(a.measure, last);
  const h1 = now ? `${cap(now)}.` : a.measure === "options" ? "No design picks in the last four weeks." : a.measure === "days" ? "Nothing done in the last four weeks." : a.measure === "first_ok" ? "No plans in the last four weeks." : "Nothing shipped to check in the last four weeks.";
  let sub = "The last four weeks.";
  if (now && before.value !== null && last.value !== null) {
    const same = short(a.measure, before) === short(a.measure, last) || fmt(before.value) === fmt(last.value);
    const up = last.value > before.value;
    const rate = a.measure === "first_ok" || a.measure === "checked";
    sub = same ? (rate && short(a.measure, before) !== short(a.measure, last) ? `The same share as the four weeks before: ${short(a.measure, before)}.` : "The same as the four weeks before.") : `${up ? "Up" : "Down"} from ${short(a.measure, before)} the four weeks before.`;
  }
  const values = a.periods.map((p) => p.value);
  const top = Math.max(0, ...values.filter((x): x is number => x !== null));
  const heights = values.map((x) => (x === null ? null : top > 0 ? Math.max(0.04, x / top) : 0.04));
  const aria = `Four 4-week periods: ${a.periods.map((p) => short(a.measure, p)).join(", ")}.`;
  return { h1, sub, heights, aria, value: now ? short(a.measure, last) : "–", more, moreValue };
}
