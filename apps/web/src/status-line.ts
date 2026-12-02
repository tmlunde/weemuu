// A project's status line (plan "Simpler than the terminal", 5): Doing, Waiting on, Done last
// and This month, like the last lines of a terminal session. The shape is crew-server's
// GET /api/projects/<id>/status (spaces/status.ts). Words are built here, apart from the DOM,
// so they can be tested; titles go in with textContent only.
import { itemHref } from "./queue-view.ts";
import { taskHref } from "./work-view.ts";

export interface ProjectStatus {
  doing: { taskId: string; title: string; agent: string | null; since: string }[];
  waiting: { count: number; first: { itemId: string; title: string } | null };
  lastDone: { taskId: string; title: string; at: string } | null;
  month: { runs: number; limit: number } | null;
  /**
   * Older servers leave these out. `about`: the task (PHO-24) a card or a line is about. `group`:
   * on a brief, the owner message it answers; briefs sharing one are one card (step 12, choice 22).
   */
  waitingItems?: { itemId: string; kind: string; title: string; at: string; about?: string | null; group?: string | null }[];
  events?: { at: string; kind: string; text: string; taskId: string | null; about?: string | null }[];
  /** The tray (step 12): this project's tasks that aren't done or dropped, in the owner's order, with the server's stage words. */
  tasks?: TrayTask[];
  /** Questions answered in Weemuu in the last day (plan "Questions"): the chat keeps their folded card. */
  answered?: { itemId: string; at: string; about: string | null }[];
}

export type TrayTask = { name: string; title: string; stage: string; you: boolean };

const isAbout = (v: unknown) => v === undefined || v === null || isStr(v);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";

export function isProjectStatus(v: unknown): v is ProjectStatus {
  if (!isObj(v) || !Array.isArray(v.doing) || !isObj(v.waiting) || typeof v.waiting.count !== "number") return false;
  if (!v.doing.every((d) => isObj(d) && isStr(d.taskId) && isStr(d.title) && isStr(d.since) && (d.agent === null || isStr(d.agent)))) return false;
  const f = v.waiting.first;
  if (!(f === null || (isObj(f) && isStr(f.itemId) && isStr(f.title)))) return false;
  const l = v.lastDone;
  if (!(l === null || (isObj(l) && isStr(l.taskId) && isStr(l.title) && isStr(l.at)))) return false;
  const w = v.month;
  if (!(w === null || (isObj(w) && typeof w.runs === "number" && typeof w.limit === "number"))) return false;
  const items = v.waitingItems;
  if (!(items === undefined || (Array.isArray(items) && items.every((i) => isObj(i) && isStr(i.itemId) && isStr(i.kind) && isStr(i.title) && isStr(i.at) && isAbout(i.about) && isAbout(i.group))))) return false;
  const t = v.tasks;
  if (!(t === undefined || (Array.isArray(t) && t.every((x) => isObj(x) && isStr(x.name) && isStr(x.title) && isStr(x.stage) && typeof x.you === "boolean")))) return false;
  const an = v.answered;
  if (!(an === undefined || (Array.isArray(an) && an.every((a) => isObj(a) && isStr(a.itemId) && isStr(a.at) && isAbout(a.about))))) return false;
  const ev = v.events;
  return ev === undefined || (Array.isArray(ev) && ev.every((e) => isObj(e) && isStr(e.at) && isStr(e.kind) && isStr(e.text) && (e.taskId === null || isStr(e.taskId)) && isAbout(e.about)));
}

/**
 * The chat's status line (board section 10): "3 working · ● 2 wait for you · This month: 412 of
 * 520 runs". Counts are of this project's tasks, as the server lists them for the tray: those
 * that wait for the owner, and the rest. The runs part is as before; each part is left out when
 * there is nothing to say.
 */
export function trayLine(s: ProjectStatus): { working: string | null; waiting: string | null; month: string | null } {
  const tasks = s.tasks ?? [];
  const you = tasks.filter((t) => t.you).length;
  const rest = tasks.length - you;
  return {
    working: !tasks.length ? "No tasks under way" : rest ? `${rest} working` : null,
    waiting: you ? `${you} ${you === 1 ? "waits" : "wait"} for you` : null,
    month: s.month ? `This month: ${s.month.runs} of ${s.month.limit} runs` : null,
  };
}

/** What the thread shows while the tray filters it to one task: the line above it, and the reply bar's words. */
export const filterWords = (name: string) => ({ showing: `Showing ${name} only`, replying: `Replying about ${name}`, placeholder: `Write about ${name}`, stop: `Stop replying about ${name}` });

/** How long since `iso`: "12 min", "3 h", "2 d"; under a minute, "a moment". */
export function span(iso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (!Number.isFinite(m)) return "a while";
  if (m < 1) return "a moment";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
}

/** One line of the status: a label, words, and the page that shows more, when there is one. */
export type StatusPart = { label: string; text: string; href: string | null; alert?: boolean };

export function statusParts(s: ProjectStatus, now: number): StatusPart[] {
  const parts: StatusPart[] = [];
  const d = s.doing[0];
  if (d) {
    const who = d.agent ? `${d.agent}, ` : "";
    const more = s.doing.length > 1 ? ` and ${s.doing.length - 1} more` : "";
    parts.push({ label: "Doing", text: `${d.title} (${who}for ${span(d.since, now)})${more}`, href: taskHref(d.taskId) });
  } else parts.push({ label: "Doing", text: "Nothing right now", href: null });
  const w = s.waiting.first;
  if (w) {
    const more = s.waiting.count > 1 ? ` and ${s.waiting.count - 1} more` : "";
    parts.push({ label: "Waiting on you", text: `${w.title}${more}`, href: itemHref(w.itemId), alert: true });
  } else parts.push({ label: "Waiting on", text: "Nothing: the team carries on by itself", href: null });
  if (s.lastDone) parts.push({ label: "Done last", text: `${s.lastDone.title}, ${span(s.lastDone.at, now)} ago`, href: taskHref(s.lastDone.taskId) });
  if (s.month) parts.push({ label: "This month", text: `${s.month.runs} of ${s.month.limit} runs`, href: "/team.html" });
  return parts;
}

/** What happened, as a line in the project chat, linking to the task when there is one. */
/** `about`: the task the line is about (the tray's filter keeps it); `stage`: a stage line, "PHO-21 moved to Verify · Kooti". */
export type EventLine = { id: string; at: string; text: string; href: string | null; stopped: boolean; about: string | null; stage: boolean };

export function eventLines(s: ProjectStatus): EventLine[] {
  return (s.events ?? []).map((e) => ({ id: `ev:${e.at}:${e.kind}:${e.taskId ?? e.about ?? ""}`, at: e.at, text: e.text, href: e.taskId ? taskHref(e.taskId) : null, stopped: e.kind === "stopped", about: e.about ?? null, stage: e.kind === "stage" && !!e.about }));
}

const NEEDS_LABEL: Record<string, string> = {
  plan: "Look at the plan",
  proposal: "Decide",
  result_to_review: "Review it",
  always_ask: "Answer",
  stuck: "Decide what's next",
  budget_warning: "Read it",
};

/** What waits for the owner, as the chat's "Needs you" strip: the title and the one button. */
/**
 * The status without asks the owner has just answered on this page: a read that set out before
 * the answer still lists them, and must not say they wait (finding 20). Count and first follow.
 */
export function withoutAnswered(s: ProjectStatus, answered: ReadonlySet<string>): ProjectStatus {
  const listed = s.waitingItems ?? [];
  const left = listed.filter((i) => !answered.has(i.itemId));
  const firstGone = s.waiting.first !== null && answered.has(s.waiting.first.itemId);
  const gone = listed.length - left.length || (firstGone ? 1 : 0);
  if (!gone) return s;
  const first = left[0] ? { itemId: left[0].itemId, title: left[0].title } : null;
  return { ...s, waitingItems: left, waiting: { count: Math.max(0, s.waiting.count - gone), first } };
}

export type NeedsItem = { itemId: string; kind: string; title: string; at: string; label: string; href: string; about: string | null; group: string | null };

export function needsYou(s: ProjectStatus): NeedsItem[] {
  return (s.waitingItems ?? []).map((i) => ({ itemId: i.itemId, kind: i.kind, title: i.title, at: i.at, label: NEEDS_LABEL[i.kind] ?? "Open", href: itemHref(i.itemId), about: i.about ?? null, group: i.group ?? null }));
}

/**
 * What waits, as the chat's cards: briefs that answer one owner message (the server's `group`)
 * share one card once two or more of them wait, or once their card is already shown (`shown`), so
 * an answered row doesn't turn the rest into single cards. Everything else is a card of its own.
 * In the order of each card's first item.
 */
export function needsCards(items: NeedsItem[], shown: ReadonlySet<string> = new Set()): ({ one: NeedsItem } | { group: string; items: NeedsItem[] })[] {
  const count = new Map<string, number>();
  for (const i of items) if (i.group) count.set(i.group, (count.get(i.group) ?? 0) + 1);
  const out: ({ one: NeedsItem } | { group: string; items: NeedsItem[] })[] = [];
  const groups = new Map<string, NeedsItem[]>();
  for (const i of items) {
    const g = i.group;
    if (!g || ((count.get(g) ?? 0) < 2 && !shown.has(g))) {
      out.push({ one: i });
      continue;
    }
    const list = groups.get(g);
    if (list) list.push(i);
    else {
      const fresh = [i];
      groups.set(g, fresh);
      out.push({ group: g, items: fresh });
    }
  }
  return out;
}
