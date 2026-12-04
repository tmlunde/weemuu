// Work's pipeline (docs/plans/process.md W3; design https://claude.ai/artifact/1xmfjBitSmsENti5bo8smK,
// boards Main, Phone and Record): where every task is in the process and who has it. Six steps, brief to
// ship; the board moves itself (Weemuus hand over), so nothing here is dragged. Only the owner's turn is in
// weight and yellow; everything else is calm words. Pure, so it is unit-tested; work.ts and record.ts draw it.
import type { WorkTask } from "./work-view.ts";
import type { StripStage } from "./stage-strip-view.ts";

export const STEP_LIST = ["brief", "design", "plan", "build", "verify", "ship"] as const;
export type StepId = (typeof STEP_LIST)[number];
export const isStepId = (v: unknown): v is StepId => (STEP_LIST as readonly unknown[]).includes(v);
export const stepWord = (s: StepId) => s.charAt(0).toUpperCase() + s.slice(1);

/** Under each column: who does the step (by role; the record names the Weemuu). */
export const STEP_WHO: Record<StepId, string> = {
  brief: "The Tech Lead writes it",
  design: "The designer designs",
  plan: "The Tech Lead plans",
  build: "The builder builds",
  verify: "The tester tries to break it",
  ship: "The keeper looks, you ship",
};

/** What its holder is doing now, while a run of it is open. */
const DOING: Record<StepId, string> = {
  brief: "writing the brief",
  design: "designing",
  plan: "planning",
  build: "building",
  verify: "trying to break it",
  ship: "handed in",
};

/** The process fields GET /api/work adds to a row (crew-server work-routes.ts workTask). */
export interface ProcessFields {
  step?: StepId;
  path?: "full" | "small";
  stepAt?: string;
  running?: boolean;
  inLine?: boolean;
  turnDue?: boolean;
  parent?: string | null;
  parts?: { name: string; title: string; step: StepId; done: boolean; agent: string | null }[];
  waitsFor?: { name: string; handedIn: boolean } | null;
  /** Asks of this task that wait for the owner (an Allow, a plan, a question): the owner's turn too. */
  asks?: number;
}
export type PipelineTask = WorkTask & ProcessFields;

/** A step's place on the task's path: done, now (or the owner's turn), not yet, or skipped by a small task. */
export type Dot = "past" | "now" | "you" | "later" | "skip";

/** How long it has been in its step: "5 min", "3 h", "2 d"; "now" under a minute. */
export function ageOf(since: string | undefined, now: number): string {
  const t = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.floor((now - t) / 60_000));
  if (m < 1) return "now";
  if (m < 60) return `${m} min`;
  const hours = Math.floor(m / 60);
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

/** The owner's turn on it: a hand-in to look at, or an ask (a pick, a plan's OK) that waits. */
export const isYours = (t: PipelineTask) => (t.stage === "review" && !t.shipping) || t.stage === "proposed" || t.stage === "stuck" || (t.asks ?? 0) > 0;
const asksWords = (n: number) => `${n} ${n === 1 ? "ask" : "asks"}`;

/** Its steps as dots: done, now, not yet; design and plan skipped on a small path. */
export function dotsOf(t: PipelineTask): Dot[] {
  const at = STEP_LIST.indexOf(t.step ?? "brief");
  return STEP_LIST.map((s, i) => (t.path === "small" && (s === "design" || s === "plan") ? "skip" : i < at ? "past" : i === at ? (isYours(t) ? "you" : "now") : "later"));
}

/** Who has it and what they're doing, in a few words: "Nuvi · designing", "Duuni · next, when free". */
export function doingOf(t: PipelineTask): string {
  const step = t.step ?? "brief";
  if (t.parts?.length && !t.agent) return `Waiting for its parts: ${t.parts.filter((p) => p.done).length} of ${t.parts.length} in`;
  const who = t.agent ?? "Nobody yet";
  if (t.shipping) return `${who} handed it in · shipping`;
  if (t.stage === "review") return `${who} handed it in`;
  if (t.stage === "approved") return t.inLine ? `${who} · in line` : `${who} · not started`;
  if (t.stage === "stuck") return `${who} · stopped`;
  if (t.running) return `${who} · ${DOING[step]}`;
  if ((t.asks ?? 0) > 0) return `${who} · waiting for you`;
  if (t.turnDue) return `${who} · next, when free`;
  return `${who} · waiting`;
}

/** The one line under a card that matters most: the owner's turn, the line, a part, its parts. */
export function noteOf(t: PipelineTask): string | null {
  if (t.shipping) return "Shipping: Weemuu merges when the checks pass";
  if (t.stage === "review") return t.step === "ship" || !t.step ? "Your turn: Ship it?" : "Your turn: look at it";
  if (t.stage === "stuck") return "Your turn: it stopped";
  if ((t.asks ?? 0) > 0) return `Your turn: ${asksWords(t.asks!)}`;
  if (t.stage === "approved" && t.inLine) return t.waitsFor && !t.waitsFor.handedIn ? `In line for ${t.agent ?? "its Weemuu"}, after ${t.waitsFor.name}` : `In line for ${t.agent ?? "its Weemuu"}`;
  if (t.parent) return `Part of ${t.parent}`;
  if (t.parts?.length) return `${t.parts.length} parts, ${t.parts.filter((p) => p.done).length} in`;
  return null;
}

export interface Card {
  id: string;
  ref: string;
  project: string | null;
  title: string;
  yours: boolean;
  doing: string;
  dots: Dot[];
  age: string;
  note: string | null;
  agent: string | null;
  agentId: string | null;
  step: StepId;
  /** A whole task's parts, as rows on its card. */
  parts?: Card[];
  /** It is a part of another task (its server row's parent), not a whole task. */
  part?: boolean;
}

export function cardOf(t: PipelineTask, now: number): Card {
  return { id: t.id, ref: t.name ?? "", project: t.project?.name ?? null, title: t.title, yours: isYours(t), doing: doingOf(t), dots: dotsOf(t), age: ageOf(t.stepAt ?? t.updatedAt, now), note: noteOf(t), agent: t.agent, agentId: t.agentId ?? null, step: t.step ?? "brief", part: !!t.parent };
}

/**
 * One card per task: a part is a row on its whole task's card, not a card of its own. The card stands at its earliest open part's
 * step, is the owner's turn when any part is, and says how its parts are doing. A part whose whole
 * task isn't shown keeps its own card.
 */
export function groupCards(tasks: readonly PipelineTask[], now: number): Card[] {
  const shown = new Set(tasks.map((t) => t.name));
  const out: Card[] = [];
  for (const t of tasks) {
    if (t.parent && shown.has(t.parent)) continue;
    const card = cardOf(t, now);
    const mine = tasks.filter((p) => p.parent && p.parent === t.name);
    if (mine.length) {
      const rows = mine.map((p) => cardOf(p, now));
      const open = mine.filter((p) => p.stage !== "done" && p.stage !== "dropped");
      const first = open.length ? STEP_LIST.find((s) => open.some((p) => (p.step ?? "brief") === s)) : undefined;
      const working = mine.filter((p) => p.running).length;
      const line = mine.filter((p) => p.stage === "approved" && p.inLine).length;
      const yours = rows.filter((r) => r.yours).length;
      const total = t.parts?.length ?? mine.length;
      const done = t.parts?.filter((p) => p.done).length ?? 0;
      card.parts = rows;
      card.step = first ?? card.step;
      card.yours = card.yours || yours > 0;
      card.doing = [`${total} parts`, ...(working ? [`${working} working`] : []), ...(line ? [`${line} in line`] : []), ...(done ? [`${done} in`] : [])].join(" · ");
      card.note = yours ? `Your turn: ${yours === 1 ? "1 part waits" : `${yours} parts wait`} for you` : card.note && !card.note.startsWith(`${total} parts`) ? card.note : null;
    }
    out.push(card);
  }
  return out;
}

export interface Column {
  step: StepId;
  word: string;
  who: string;
  cards: Card[];
}

/** The six columns, the owner's turn first in each, then the longest in its step. One project's, when asked. */
export function pipelineOf(tasks: readonly PipelineTask[], now: number, projectId: string | null = null): Column[] {
  const cards = groupCards(tasks.filter((t) => !projectId || t.project?.id === projectId), now);
  const since = (c: Card) => {
    const t = tasks.find((x) => x.id === c.id);
    return Date.parse(t?.stepAt ?? t?.updatedAt ?? "") || 0;
  };
  return STEP_LIST.map((step) => ({
    step,
    word: stepWord(step),
    who: STEP_WHO[step],
    cards: cards.filter((c) => c.step === step).sort((a, b) => Number(b.yours) - Number(a.yours) || since(a) - since(b)),
  }));
}

/**
 * Where a dragged card may go: another step, never Ship (a hand-in and the Ship yes); a part, or a task with
 * parts, only design, build or verify.
 */
export function mayDrop(c: { step: StepId; part?: boolean; hasParts?: boolean; parts?: readonly unknown[] }, to: StepId): boolean {
  if (to === "ship" || to === c.step) return false;
  const parted = !!c.part || !!c.hasParts || !!c.parts?.length;
  return !parted || to === "design" || to === "build" || to === "verify";
}

/** The phone's step tabs: Your turn first, then the six, each with its count. */
export function phoneTabs(cols: readonly Column[]): { id: "you" | StepId; label: string; count: number }[] {
  const yours = cols.reduce((n, c) => n + c.cards.filter((x) => x.yours).length, 0);
  return [{ id: "you" as const, label: "Your turn", count: yours }, ...cols.map((c) => ({ id: c.step, label: c.word, count: c.cards.length }))];
}

/** The cards a phone tab shows. */
export const cardsFor = (cols: readonly Column[], tab: "you" | StepId): Card[] => (tab === "you" ? cols.flatMap((c) => c.cards.filter((x) => x.yours)) : (cols.find((c) => c.step === tab)?.cards ?? []));

/** The line under Work's title: "2 wait for you. 4 are moving, 1 is in line." */
export function pipelineSummary(tasks: readonly PipelineTask[]): { you: string | null; rest: string } {
  // Counted by task, as the board shows them: a task with parts is one, moving while any part moves.
  const cards = groupCards(tasks, 0);
  const of = (c: Card) => tasks.find((t) => t.id === c.id)!;
  const own = (c: Card) => (c.parts?.length ? c.parts.map(of) : [of(c)]);
  const you = cards.filter((c) => c.yours).length;
  const moving = cards.filter((c) => own(c).some((t) => t.stage === "working")).length;
  const line = cards.filter((c) => !own(c).some((t) => t.stage === "working") && own(c).some((t) => t.stage === "approved" && t.inLine)).length;
  const rest = [moving ? `${moving} ${moving === 1 ? "is" : "are"} moving` : "Nothing is moving", ...(line ? [`${line} ${line === 1 ? "is" : "are"} in line`] : [])].join(", ");
  return { you: you ? `${you} ${you === 1 ? "waits" : "wait"} for you.` : null, rest: `${rest}.` };
}

// ---- The record (board Record): the step strip, who has it, its parts and links.

export interface RecordProcess {
  step: StepId;
  path: "full" | "small";
  stepAt: string;
  inLine: boolean;
  parent: { ref: string; title: string } | null;
  parts: { name: string; title: string; step: StepId; done: boolean; agent: string | null }[];
  waitsFor: { name: string; title: string; handedIn: boolean } | null;
  cameFrom: "coffee" | "proposal" | "check" | "owner" | "part" | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isS = (v: unknown): v is string => typeof v === "string";
const FROM = ["coffee", "proposal", "check", "owner", "part"];

/** The record's process, checked; null from an older server. */
export function processOf(v: unknown): RecordProcess | null {
  if (!isObj(v) || !isStepId(v.step) || (v.path !== "full" && v.path !== "small") || !isS(v.stepAt) || !Array.isArray(v.parts)) return null;
  const parts = v.parts.filter((p): p is RecordProcess["parts"][number] => isObj(p) && isS(p.name) && isS(p.title) && isStepId(p.step) && typeof p.done === "boolean" && (p.agent === null || isS(p.agent)));
  const parent = isObj(v.parent) && isS(v.parent.ref) && isS(v.parent.title) ? { ref: v.parent.ref, title: v.parent.title } : null;
  const w = v.waitsFor;
  const waitsFor = isObj(w) && isS(w.name) && isS(w.title) && typeof w.handedIn === "boolean" ? { name: w.name, title: w.title, handedIn: w.handedIn } : null;
  return { step: v.step, path: v.path, stepAt: v.stepAt, inLine: v.inLine === true, parent, parts, waitsFor, cameFrom: FROM.includes(v.cameFrom as string) ? (v.cameFrom as RecordProcess["cameFrom"]) : null };
}

/** The step strip's stages: the path's steps, done, now (or the owner's turn), not yet. */
export function stripOf(p: RecordProcess, o: { yours: boolean; done: boolean }): StripStage[] {
  const steps = STEP_LIST.filter((s) => p.path === "full" || (s !== "design" && s !== "plan"));
  const at = steps.indexOf(p.step);
  return steps.map((s, i) => ({ stage: s, word: stepWord(s), mark: o.done || i < at ? "done" : i === at ? (o.yours ? "you" : "now") : "later" }));
}

/** Under the strip: who has it, at which step, for how long, and the path it takes. */
export function holderLine(p: RecordProcess, o: { agent: string | null; state: string; running: boolean; now: number }): string {
  const path = p.path === "small" ? "A small task: brief, build, verify, ship." : "The full path: all six steps.";
  if (o.state === "done") return `Shipped. ${path}`;
  if (o.state === "dropped") return `Dropped at ${stepWord(p.step)}. ${path}`;
  if (p.parts.length && !o.agent && o.state === "doing") return `Waiting for its parts at ${stepWord(p.step)}: ${p.parts.filter((x) => x.done).length} of ${p.parts.length} in. ${path}`;
  const age = ageOf(p.stepAt, o.now);
  const who = o.agent ?? "Nobody";
  const when = age && age !== "now" ? `, ${age} in it` : "";
  if (o.state === "review") return `With you at ${stepWord(p.step)}${when}. ${path}`;
  if (o.state === "todo") return `${p.inLine ? `In line for ${who}` : `Not started; ${who} has it`}, at ${stepWord(p.step)}. ${path}`;
  return `${who} has it at ${stepWord(p.step)}${when}${o.running ? `, ${DOING[p.step]}` : ""}. ${path}`;
}

/** Where it came from, in words. */
export const cameFromWords = (k: RecordProcess["cameFrom"]): string | null =>
  k === "coffee" ? "Came from a coffee chat" : k === "proposal" ? "Came from a Weemuu's proposal" : k === "check" ? "Came from a server check" : k === "owner" ? "You made it" : null;
