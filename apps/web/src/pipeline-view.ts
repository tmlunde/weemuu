// Work's pipeline (docs/plans/process.md W3; design https://claude.ai/artifact/1xmfjBitSmsENti5bo8smK,
// boards Main, Phone and Record): where every task is in the process and who has it. Six steps, brief to
// ship; the board moves itself (Weemuus hand over). Only the owner's turn is in weight and yellow; what each
// card's face and line say is alive-view.ts's. Pure, so it is unit-tested; pipeline.ts and record.ts draw it.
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
  /** A part the owner does themselves (no Weemuu): theirs until they hand it in. */
  forOwner?: boolean;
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

/**
 * The owner's turn on it: a hand-in to look at, an ask (a pick, a plan's OK) that waits, a part that is theirs.
 * Not while Weemuu ships it, and not a stop: a stop is broken ink, and yellow only when it asks (alive-view.ts).
 */
export const isYours = (t: PipelineTask) => !t.shipping && (!!t.forOwner || t.stage === "review" || t.stage === "proposed" || (t.asks ?? 0) > 0);

/** Its steps as dots: done, now, not yet; design and plan skipped on a small path. */
export function dotsOf(t: PipelineTask): Dot[] {
  const at = STEP_LIST.indexOf(t.step ?? "brief");
  return STEP_LIST.map((s, i) => (t.path === "small" && (s === "design" || s === "plan") ? "skip" : i < at ? "past" : i === at ? (isYours(t) ? "you" : "now") : "later"));
}

export interface Card {
  id: string;
  ref: string;
  project: string | null;
  title: string;
  yours: boolean;
  dots: Dot[];
  age: string;
  agent: string | null;
  agentId: string | null;
  step: StepId;
  /** A whole task's parts, as rows on its card. */
  parts?: Card[];
  /** It is a part of another task (its server row's parent), not a whole task. */
  part?: boolean;
}

export function cardOf(t: PipelineTask, now: number): Card {
  return { id: t.id, ref: t.name ?? "", project: t.project?.name ?? null, title: t.title, yours: isYours(t), dots: dotsOf(t), age: ageOf(t.stepAt ?? t.updatedAt, now), agent: t.agent, agentId: t.agentId ?? null, step: t.step ?? "brief", part: !!t.parent };
}

/**
 * One card per task: a part is a row on its whole task's card, not a card of its own. The card stands at its earliest open part's
 * step and is the owner's turn when any part is. A part whose whole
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
      card.parts = rows;
      card.step = first ?? card.step;
      card.yours = card.yours || rows.some((r) => r.yours);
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

/** Mark done on a card (12 Dec, EAR-28): a whole task waiting for the owner at Ship (POST /api/tasks/:ref/finish). */
export const mayFinish = (t: Pick<PipelineTask, "stage" | "step" | "parent">): boolean => t.stage === "review" && t.step === "ship" && !t.parent;

/** The phone's step tabs: Your turn first, then the six, each with its count. */
export function phoneTabs(cols: readonly Column[]): { id: "you" | StepId; label: string; count: number }[] {
  const yours = cols.reduce((n, c) => n + c.cards.filter((x) => x.yours).length, 0);
  return [{ id: "you" as const, label: "Your turn", count: yours }, ...cols.map((c) => ({ id: c.step, label: c.word, count: c.cards.length }))];
}

/** The cards a phone tab shows. */
export const cardsFor = (cols: readonly Column[], tab: "you" | StepId): Card[] => (tab === "you" ? cols.flatMap((c) => c.cards.filter((x) => x.yours)) : (cols.find((c) => c.step === tab)?.cards ?? []));

// ---- The record (board Record): the step strip, who has it, its parts and links.

export interface RecordProcess {
  step: StepId;
  path: "full" | "small";
  stepAt: string;
  inLine: boolean;
  /** shipped: the whole task is done (a done part ships with it: stuck-work.md §6); older servers leave it out. */
  parent: { ref: string; title: string; shipped?: boolean } | null;
  parts: { name: string; title: string; step: StepId; done: boolean; agent: string | null; you?: boolean }[];
  /** This task is done (shipped); older servers leave it out. */
  shipped?: boolean;
  waitsFor: { name: string; title: string; handedIn: boolean } | null;
  cameFrom: "coffee" | "proposal" | "check" | "owner" | "part" | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isS = (v: unknown): v is string => typeof v === "string";
const FROM = ["coffee", "proposal", "check", "owner", "part"];

/** The record's process, checked; null from an older server. */
export function processOf(v: unknown): RecordProcess | null {
  if (!isObj(v) || !isStepId(v.step) || (v.path !== "full" && v.path !== "small") || !isS(v.stepAt) || !Array.isArray(v.parts)) return null;
  const parts = v.parts.filter((p): p is RecordProcess["parts"][number] => isObj(p) && isS(p.name) && isS(p.title) && isStepId(p.step) && typeof p.done === "boolean" && (p.agent === null || isS(p.agent)) && (p.you === undefined || typeof p.you === "boolean"));
  const parent = isObj(v.parent) && isS(v.parent.ref) && isS(v.parent.title) ? { ref: v.parent.ref, title: v.parent.title, ...(typeof v.parent.shipped === "boolean" ? { shipped: v.parent.shipped } : {}) } : null;
  const w = v.waitsFor;
  const waitsFor = isObj(w) && isS(w.name) && isS(w.title) && typeof w.handedIn === "boolean" ? { name: w.name, title: w.title, handedIn: w.handedIn } : null;
  return { step: v.step, path: v.path, stepAt: v.stepAt, inLine: v.inLine === true, parent, parts, ...(typeof v.shipped === "boolean" ? { shipped: v.shipped } : {}), waitsFor, cameFrom: FROM.includes(v.cameFrom as string) ? (v.cameFrom as RecordProcess["cameFrom"]) : null };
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
  if (o.state === "done") return p.parent?.shipped === false ? `Handed over to ${p.parent.ref}; it ships with it. ${path}` : `Shipped. ${path}`;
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
