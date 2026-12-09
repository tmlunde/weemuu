// One record per name (plan "Names: one ID, one record", 26 Nov): GET /api/names/<PHO-12> as the
// record page reads it, in words. Pure, so it is tested; record.ts puts it on the page with
// textContent only. A plan's record is its own view (/api/plans/<id>); a task's is its own
// (/api/work/<id>); this only says them the same quiet way.
import { githubFacts, githubFrom } from "./github-facts.ts";
import { stampText } from "./chats-view.ts";
import { planFrom, type Plan } from "./plan-view.ts";
import { handedOver, handInOf, isTaskDetail, type TaskDetail } from "./work-view.ts";

/** PHO-12 and PHO-12.2 in running text; a key of 2–5 letters or digits, starting with a letter. */
export const NAME_IN_TEXT = /\b([A-Z][A-Z0-9]{1,4}-\d{1,6}(?:\.d?\d{1,2})?)\b/g;
export const recordHref = (name: string) => `/n.html?${encodeURIComponent(name.toUpperCase().replace(/\.D(\d)/, ".d$1"))}`;

/** The name a record page is for, from its address (?PHO-12, or ?name=PHO-12). */
export function nameFrom(search: string): string | null {
  const q = new URLSearchParams(search);
  const raw = q.get("name") ?? search.replace(/^\?/, "").split("&")[0] ?? "";
  const n = decodeURIComponent(raw).trim().toUpperCase().replace(/\.D(\d)/, ".d$1");
  return /^[A-Z][A-Z0-9]{1,4}-\d{1,6}(\.d?\d{1,2})?$/.test(n) ? n : null;
}

/**
 * What a record's address names: a name (?PHO-12), or, from a link that only knew an id, a task,
 * a plan or an ask (?task=, ?plan=, ?item=), which the page turns into the name.
 */
export type RecordAddress = { name: string } | { task: string } | { plan: string } | { item: string } | null;
export function addressOf(search: string): RecordAddress {
  const name = nameFrom(search);
  if (name) return { name };
  const q = new URLSearchParams(search);
  for (const k of ["task", "plan", "item"] as const) {
    const v = q.get(k);
    if (v && /^[A-Za-z0-9_-]{1,100}$/.test(v)) return { [k]: v } as RecordAddress;
  }
  return null;
}

/**
 * Running text cut into plain text and names, for links. Only keys this Weemuu uses count
 * (GET /api/names), so UTF-8 or SHA-256 stay text.
 */
export function splitNames(text: string, keys: ReadonlySet<string>): ({ text: string } | { name: string })[] {
  const out: ({ text: string } | { name: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(NAME_IN_TEXT)) {
    if (!keys.has(m[1]!.split("-")[0]!)) continue;
    if (m.index! > last) out.push({ text: text.slice(last, m.index) });
    out.push({ name: m[1]! });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export type Tone = "done" | "moving" | "needs" | "quiet" | "stopped";

export interface RecordView {
  name: string;
  /** The plan a step belongs to (PHO-12 for PHO-12.2). */
  of: string | null;
  project: { id: string; name: string } | null;
  title: string;
  about: string;
  /** "You said yes 26 Nov, 09:12", or null while it waits. */
  yes: string | null;
  state: { text: string; tone: Tone };
  steps: { name: string; title: string; line: string; state: string; tone: Tone; href: string | null; taskId: string | null }[];
  doneWhen: { text: string; ticked: boolean }[];
  cost: { text: string } | null;
  branch: string | null;
  pr: { label: string; url: string } | null;
  trail: { at: string; text: string }[];
  /** The plan behind it, and the tasks in it (a step's, or the task's own), to find what waits. */
  planId: string | null;
  taskIds: string[];
  /** Who does the work now, and who planned it (agent id and name). */
  does: { id: string; name: string } | null;
  planned: { id: string; name: string } | null;
  /** A work item (PHO-21): its stages, panel and facts; its plans' ids, to find what waits. */
  work?: WorkRecord;
  planIds?: string[];
}

/** What on this record waits for the owner: the plan itself, or one of its tasks. */
/**
 * A step's status in calm words (review 2, rec-steps): a finished step was approved, the one
 * the owner looks at waits for them, one not started is next.
 */
export function stepWords(stage: string | null | undefined): string {
  if (!stage || stage === "proposed") return "Next";
  return ({ approved: "Starting", working: "Working", review: "Waiting for you", stuck: "Stopped", done: "Approved", dropped: "Dropped" } as Record<string, string>)[stage] ?? "Working";
}

/** "$4.10 of $15": what the plan has cost so far of its cap; whole dollars without cents. */
export function costShort(p: Pick<Plan, "costCapUsd" | "costSoFarUsd">): string {
  const usd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
  if (p.costSoFarUsd === null || p.costSoFarUsd === undefined) return `Cap ${usd(p.costCapUsd)}`;
  return `${usd(Math.max(0, p.costSoFarUsd))} of ${usd(p.costCapUsd)}`;
}

/** Everything on this record that waits for the owner: the plan's own ask first, then its steps'. */
export function waitingAll<T extends { sourceId?: string | null; taskId?: string | null }>(r: Pick<RecordView, "planId" | "taskIds" | "planIds">, items: T[]): T[] {
  const ids = [...new Set([...(r.planIds ?? []), ...(r.planId ? [r.planId] : [])])].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const plan = ids.length ? new RegExp(`^(?:propose_plan|plan_stopped|plan_done):(?:${ids.join("|")})(?::|$)`, "i") : null;
  const own = items.filter((i) => plan?.test(i.sourceId ?? ""));
  return [...own, ...items.filter((i) => !own.includes(i) && !!i.taskId && r.taskIds.includes(i.taskId))];
}

export function waitingOn<T extends { sourceId?: string | null; taskId?: string | null }>(r: Pick<RecordView, "planId" | "taskIds">, items: T[]): T | null {
  return (
    items.find((i) => r.planId !== null && new RegExp(`^propose_plan:${r.planId}$`, "i").test(i.sourceId ?? "")) ??
    items.find((i) => !!i.taskId && r.taskIds.includes(i.taskId)) ??
    null
  );
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === "string";

const TONES: Record<string, Tone> = { done: "done", working: "moving", approved: "moving", review: "needs", stuck: "stopped", proposed: "quiet", dropped: "quiet" };
const TASK_STATE: Record<string, string> = { proposed: "Waiting for your yes", approved: "Starting", working: "Working", review: "Waiting for your review", stuck: "Stuck", done: "Done", dropped: "Dropped" };

/** The first sentence of a goal, for a title; the rest stays in the text under it. */
export function titleOf(goal: string): string {
  const first = goal.split(/(?<=[.!?])\s|\n/)[0]!.trim();
  const t = first.length > 90 ? `${first.slice(0, 89).trimEnd()}…` : first;
  return t.replace(/[.]$/, "");
}

function planState(p: Plan): { text: string; tone: Tone } {
  if (p.stopped && p.status === "approved") return { text: "Paused", tone: "stopped" };
  if (p.status === "proposed") return { text: "Waiting for your yes", tone: "needs" };
  if (p.status === "dropped") return { text: "Dropped", tone: "quiet" };
  if (p.status === "done") return { text: "Done", tone: "done" };
  // A step handed in for review waits for the owner: the plan says so, not "Working" (design record).
  const review = p.steps.findIndex((s) => s.stage === "review");
  if (review >= 0) return { text: `Waiting for you · step ${review + 1} of ${p.steps.length}`, tone: "needs" };
  const at = p.steps.findIndex((s) => s.stage !== "done");
  return { text: `Working · step ${at < 0 ? p.steps.length : at + 1} of ${p.steps.length}`, tone: "moving" };
}

/**
 * The record with what waits for the owner said on it: a step whose task has an ask in Needs you
 * says "Waiting for you", and so does the header ("Waiting for you · step 2 of 3"), the same way
 * the design's record does. The asks are the ones waitingAll found for this record.
 */
export function withWaiting<T extends { taskId?: string | null; sourceId?: string | null }>(r: RecordView, items: T[]): RecordView {
  const asked = new Set(items.flatMap((i) => (i.taskId ? [i.taskId] : [])));
  const steps = r.steps.map((s) => (s.taskId && asked.has(s.taskId) && s.tone === "moving" ? { ...s, state: "Waiting for you", tone: "needs" as Tone } : s));
  const at = steps.findIndex((s) => s.tone === "needs");
  let state = r.state;
  if (r.state.tone === "moving" && r.steps.length && at >= 0) state = { text: `Waiting for you · step ${at + 1} of ${steps.length}`, tone: "needs" };
  else if (r.state.tone === "moving" && !r.steps.length && items.length) state = { text: "Waiting for you", tone: "needs" };
  return { ...r, steps, state };
}

/**
 * When the owner said yes, as the design's record has it: the time today ("09:12"), else the
 * date and time ("26 Nov, 09:12"), with the year when it isn't this year. Never "Yesterday".
 */
export function yesStamp(iso: string, now: number, timeZone?: string): string {
  const s = stampText(iso, now, timeZone);
  if (!s.startsWith("Yesterday, ")) return s;
  const tz = timeZone ? { timeZone } : {};
  const at = Date.parse(iso);
  const year = (t: number) => new Intl.DateTimeFormat("en-GB", { ...tz, year: "numeric" }).format(t);
  const date = new Intl.DateTimeFormat("en-GB", { ...tz, day: "numeric", month: "short", ...(year(at) === year(now) ? {} : { year: "numeric" }) }).format(at);
  return `${date}, ${s.slice("Yesterday, ".length)}`;
}

/** The record from the server's answer, or null when it isn't one. */
export function recordFrom(body: unknown, now = Date.now()): RecordView | null {
  if (!isObj(body) || !str(body.name) || (body.kind !== "plan" && body.kind !== "task" && body.kind !== "work")) return null;
  const project = isObj(body.project) && str(body.project.id) && str(body.project.name) ? { id: body.project.id, name: body.project.name } : null;
  const of = str(body.of) ? body.of : null;
  const who = isObj(body.who) ? (body.who as Record<string, unknown>) : {};
  if (body.kind === "work") {
    const work = workRecordFrom(body.work, who, body.name, now);
    if (!work || !isObj(body.work) || !isObj(body.work.item)) return null;
    const item = body.work.item as { title: string; result: string; leadAgentId?: unknown };
    const plans = (body.work.plans as { id?: unknown; steps?: { taskId?: unknown }[] }[]).filter((p) => str(p.id));
    const cur = work.stages.find((x) => x.stage === work.current) ?? null;
    const lead = str(item.leadAgentId) && str(who[item.leadAgentId]) ? { id: item.leadAgentId, name: who[item.leadAgentId] as string } : null;
    const waiting = body.work.waiting === true;
    const stuck = isObj(body.work.item) && str((body.work.item as { stuckReason?: unknown }).stuckReason);
    const state: RecordView["state"] = stuck && cur
      ? { text: `Stuck · ${cur.word}`, tone: "stopped" }
      : !work.current
      ? { text: work.facts[0]!.v, tone: work.facts[0]!.v === "Done" ? "done" : "quiet" }
      : waiting
        ? { text: `Waiting for you · ${cur?.word ?? ""}`.replace(/ · $/, ""), tone: "needs" }
        : { text: `${cur!.word} · ${cur!.doerName}`, tone: "moving" };
    return {
      name: body.name,
      of,
      project,
      title: item.title,
      about: item.result,
      yes: null,
      state,
      steps: [],
      doneWhen: [],
      cost: null,
      branch: null,
      pr: null,
      trail: work.trail,
      planId: str(body.planId) ? body.planId : null,
      planIds: plans.map((p) => p.id as string),
      taskIds: plans.flatMap((p) => (p.steps ?? []).flatMap((s) => (str(s.taskId) ? [s.taskId] : []))),
      does: cur && cur.doer && cur.doer !== "owner" ? cur.doer : null,
      planned: lead,
      work,
    };
  }
  const stepNames = isObj(body.stepNames) ? (body.stepNames as Record<string, unknown>) : {};
  const plan = body.plan ? planFrom(body.plan) : null;
  const approvedAt = isObj(body.plan) && str(body.plan.approvedAt) ? body.plan.approvedAt : null;
  const detail: TaskDetail | null = isTaskDetail(body.task) ? body.task : null;

  if (body.kind === "plan" || (of && !detail)) {
    if (!plan) return null;
    const step = of ? Number(body.name.split(".")[1]) : null;
    return {
      name: body.name,
      of,
      project,
      title: titleOf(plan.goal),
      about: step ? `Step ${step} of ${of}. It hasn't started yet.` : plan.summary || plan.goal,
      yes: approvedAt ? `You said yes ${yesStamp(approvedAt, now)}${plan.ownerNote ? ` · ${plan.ownerNote.split("\n")[0]}` : ""}` : null,
      state: planState(plan),
      steps: plan.steps.map((s) => ({
        name: str(stepNames[s.id]) ? (stepNames[s.id] as string) : s.id,
        title: s.title,
        line: [str(who[s.agentId]) ? (who[s.agentId] as string) : "A teammate", s.goal].filter(Boolean).join(" · "),
        state: stepWords(s.stage),
        tone: s.stage ? (TONES[s.stage] ?? "moving") : "quiet",
        href: s.taskId && str(stepNames[s.id]) ? recordHref(stepNames[s.id] as string) : null,
        taskId: s.taskId ?? null,
      })),
      doneWhen: plan.doneWhen.map((text) => ({ text, ticked: plan.status === "done" })),
      cost: { text: costShort(plan) },
      branch: plan.branch ?? null,
      pr: null,
      trail: [],
      planId: plan.id,
      taskIds: plan.steps.flatMap((s) => (s.taskId ? [s.taskId] : [])),
      does: (() => {
        const cur = plan.steps.find((s) => s.stage && s.stage !== "done") ?? null;
        return cur && str(who[cur.agentId]) ? { id: cur.agentId, name: who[cur.agentId] as string } : null;
      })(),
      planned: str(who[plan.leadAgentId]) ? { id: plan.leadAgentId, name: who[plan.leadAgentId] as string } : null,
    };
  }

  if (!detail) return null;
  const t = detail.task;
  const h = handInOf(detail);
  return {
    name: body.name,
    of,
    project,
    title: t.title,
    about: t.goal,
    yes: null,
    // After the Ship yes, a merge that waits for CI is Weemuu's to finish (WEEM-1).
    state: t.shipping ? { text: "Shipping", tone: "moving" } : t.stage === "done" && t.shipsWith ? { text: handedOver(t.shipsWith), tone: "quiet" } : { text: TASK_STATE[t.stage] ?? t.stage, tone: TONES[t.stage] ?? "moving" },
    steps: [],
    doneWhen: t.doneWhen,
    cost: null,
    branch: h?.pr?.branch ?? h?.pushTo ?? h?.branch ?? null,
    pr: h?.pr ? { label: `${h.repo ? `${h.repo.split("/").pop()}` : "PR"}#${h.pr.number}`, url: h.pr.url } : null,
    trail: detail.timeline.map((e) => ({ at: stampText(e.at, now), text: e.who ? `${e.who}: ${e.summary}` : e.summary })),
    planId: null,
    taskIds: [t.id],
    // The task's own agent id: the face and the link are the Weemuu's, never made from its name.
    does: (() => {
      const id = str(t.agentId) && t.agentId ? t.agentId : Object.entries(who).find(([, n]) => n === t.agent)?.[0];
      return t.agent && id ? { id, name: t.agent } : null;
    })(),
    planned: null,
  };
}

// ---------- A work item (plan "One fixed process", step 3) ----------
// GET /api/names/PHO-21 for a work item: its stages (the server's marks and exit checks, from
// work_tick), its plans and the owner's yeses, said in the board's words (WeemuuProcess,
// sections 4 and 6). A full task has the strip; a short task says its state in words instead.

export type WorkStageMark = "done" | "now" | "you" | "failed" | "later";
/** note: a lesson of a stage no Weemuu ticks (Brief, Design, Review, Plan, Ship): read first, never a box. */
export type WorkCheckMark = "ok" | "failed" | "now" | "you" | "not_yet" | "note";
export interface WorkCheckLine {
  text: string;
  mark: WorkCheckMark;
  /** ✓ ✕ ● ○, or empty for your turn (the yellow dot). */
  glyph: string;
  /** "Duuni · 09:04", "machine · 10:06", "You · 10:40", "waits for you", "not yet". */
  who: string;
  /** A failed check's words: "Differs · phone, journey 1: …". */
  sub?: string;
}
export interface WorkStepLine {
  name: string;
  title: string;
  kind: string;
  state: string;
  tone: Tone;
  href: string | null;
}
export interface WorkStage {
  stage: string;
  word: string;
  mark: WorkStageMark;
  /** Who does it: a Weemuu, the owner, or nobody chosen. */
  doer: { id: string; name: string } | "owner" | null;
  doerName: string;
  /** The panel's line under the stage's name: "Duuni builds it · step 2 of 3". */
  line: string;
  checks: WorkCheckLine[];
  steps: WorkStepLine[];
  /** A repair Weemuu added for a miss in this stage, in words (board section 5). */
  note?: string;
}
export interface WorkRecord {
  path: "full" | "short";
  stages: WorkStage[];
  /** The stage in progress (null once done or dropped). */
  current: string | null;
  /** The stage the panel shows first. */
  shown: string;
  /** Short path: "Verify · Kooti checks it"; full path: null (the strip says it). */
  stateLine: string | null;
  /** Short path: why it is short. */
  reason: string | null;
  facts: { k: string; v: string; mono?: boolean }[];
  /** What happened, from the owner's yeses and the stages' ticks, oldest first. */
  trail: { at: string; text: string }[];
}

const WORDS: Record<string, string> = { brief: "Brief", design: "Design", review: "Review", plan: "Plan", build: "Build", verify: "Verify", use: "Use", ship: "Ship" };
/** What the stage's Weemuu does: now (and later), and once it is done. */
const VERBS: Record<string, [string, string]> = {
  brief: ["writes it", "wrote it"],
  design: ["draws it", "drew it"],
  review: ["shows it", "showed it"],
  plan: ["plans it", "planned it"],
  build: ["builds it", "built it"],
  verify: ["checks it", "checked it"],
  use: ["uses it", "used it"],
  ship: ["ships it", "shipped it"],
};
const CHECK_GLYPH: Record<WorkCheckMark, string> = { ok: "✓", failed: "✕", now: "●", you: "", not_yet: "○", note: "–" };

type ServerCheck = { text: string; by: string; mark: WorkCheckMark; tick: { by: string; byId: string | null; at: string; evidence?: unknown } | null };
type ServerStage = { stage: string; mark: WorkStageMark; doer: string | null; checks: ServerCheck[] };
type ServerStep = { id: string; title: string; agentId: string; taskId: string | null; stage: string | null; kind?: string; repairOf?: string };
type ServerPlan = { id: string; role: string; status: string; costCapUsd: number; costSoFarUsd: number | null; branch: string; approvedAt: string | null; steps: ServerStep[] };
type ServerWork = {
  item: { title: string; result: string; why: string; path: "full" | "short"; phase: string; leadAgentId: string; repairCounts?: Record<string, number>; sendBacks?: number; stuckReason?: string | null };
  stages: ServerStage[];
  current: string | null;
  plans: ServerPlan[];
  yeses: { what: string; at: string }[];
  waiting: boolean;
  /** The task log's lines for the work item (server work.trail): stage moves, the brief, "go without". */
  trail?: unknown;
};
type ServerTrail = { at: string; action: string; by: string | null; summary: string };
const isTrailLine = (x: unknown): x is ServerTrail => isObj(x) && str(x.at) && !Number.isNaN(Date.parse(x.at)) && str(x.action) && str(x.summary) && (x.by === null || str(x.by));

function isWork(x: unknown): x is ServerWork {
  if (!isObj(x) || !isObj(x.item) || !Array.isArray(x.stages) || !Array.isArray(x.plans) || !Array.isArray(x.yeses)) return false;
  const i = x.item;
  return str(i.title) && str(i.result) && str(i.why) && (i.path === "full" || i.path === "short") && str(i.phase) && x.stages.length > 0 && x.stages.every((s) => isObj(s) && str(s.stage) && str(s.mark) && Array.isArray(s.checks));
}

const usd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
const YES_WORD: Record<string, string> = { brief: "Brief", design_plan: "Design and plan", ship: "Ship", change: "Change" };
const YES_LINE: Record<string, string> = { brief: "You said yes to the brief.", design_plan: "You said yes to the design and the plan.", ship: "You said yes to ship it.", change: "You said yes to the change." };

/** The work item's record in words, from the server's view of it. */
export function workRecordFrom(work: unknown, who: Record<string, unknown>, name: string, now = Date.now()): WorkRecord | null {
  if (!isWork(work)) return null;
  const nameOf = (id: string | null | undefined) => (id && str(who[id]) ? (who[id] as string) : null);
  const doerOf = (d: string | null): WorkStage["doer"] => {
    if (d === "owner") return "owner";
    const id = d?.startsWith("agent:") ? d.slice(6) : null;
    return id ? { id, name: nameOf(id) ?? "A teammate" } : null;
  };
  const design = work.plans.find((p) => p.role === "design" && p.status !== "dropped");
  const build = work.plans.find((p) => (p.role === "build" || p.role === "short") && p.status !== "dropped");
  const firstBuilder = build?.steps[0]?.agentId;
  const buildDoer = doerOf(work.stages.find((s) => s.stage === "build")?.doer ?? null);
  const builtBy: { id: string; name: string } | null = (buildDoer !== "owner" ? buildDoer : null) ?? (firstBuilder && nameOf(firstBuilder) ? { id: firstBuilder, name: nameOf(firstBuilder)! } : null);

  // A step's name goes by its id (PHO-21.7), as the server names it; a design plan's are .d1, .d2.
  const stepName = (s: ServerStep, i: number, d: boolean) => `${name}.${d ? "d" : ""}${d ? i + 1 : (/^s(\d+)$/.exec(s.id)?.[1] ?? i + 1)}`;
  const KIND_WORD: Record<string, string> = { repair: "repair, added by Weemuu" };
  const stepLine = (s: ServerStep, i: number, all: ServerStep[], d: boolean): WorkStepLine => {
    const kind = d ? (all.length > 1 && i === all.length - 1 && s.agentId === work.item.leadAgentId ? "draft" : "design") : (s.kind ?? "build");
    const n = stepName(s, i, d);
    return { name: n, title: s.title, kind: KIND_WORD[kind] ?? kind, state: stepWords(s.stage), tone: s.stage ? (TONES[s.stage] ?? "moving") : "quiet", href: s.taskId ? recordHref(n) : null };
  };
  /** The steps a stage's panel lists: Build its build and repair steps, Verify and Use theirs and the repairs between. */
  const STAGE_KINDS: Record<string, string[]> = { build: ["build", "repair"], verify: ["verify", "repair"], use: ["use", "repair"], ship: ["retro"] };
  const stepLines = (p: ServerPlan | undefined, d: boolean, stage?: string): WorkStepLine[] =>
    (p?.steps ?? []).flatMap((s, i, all) => {
      if (d || !stage) return [stepLine(s, i, all, d)];
      const kind = s.kind ?? "build";
      if (!STAGE_KINDS[stage]?.includes(kind)) return [];
      // A repair shows in Verify or Use only when it repairs that stage's miss.
      if (kind === "repair" && stage !== "build" && all.find((x) => x.id === s.repairOf)?.kind !== stage) return [];
      return [stepLine(s, i, all, d)];
    });
  const buildSteps = (build?.steps ?? []).filter((x) => !x.kind || x.kind === "build" || x.kind === "repair");
  // The latest repair not yet done, and the stage whose miss it repairs.
  const openRepair = [...(build?.steps ?? [])].reverse().find((x) => x.kind === "repair" && x.stage !== "done" && x.stage !== "dropped");
  const repairStage = openRepair ? (openRepair.repairOf?.startsWith("ship:") ? "ship" : build?.steps.find((x) => x.id === openRepair.repairOf)?.kind) : undefined;
  const counts = work.item.repairCounts ?? {};
  const MISS: Record<string, string> = { differs: "Differs", bug: "Bug" };

  const stages: WorkStage[] = work.stages.map((s) => {
    const doer = doerOf(s.doer);
    const doerName = doer === "owner" ? "You" : (doer?.name ?? "Nobody yet");
    const [present, past] = VERBS[s.stage] ?? ["does it", "did it"];
    const checks: WorkCheckLine[] = s.checks.map((c) => {
      const t = c.tick;
      const by = t ? (t.by === "machine" ? "machine" : t.by === "owner" ? "You" : (nameOf(t.byId) ?? "A teammate")) : "";
      const whoText = t ? `${by} · ${yesStamp(t.at, now)}` : c.mark === "note" ? "a lesson, read first" : c.mark === "you" ? "waits for you" : c.mark === "now" ? (c.by === "machine" ? "running" : `${doerName} ${s.stage === "verify" || s.stage === "use" ? "is looking" : "is on it"}`) : "not yet";
      const ev = isObj(t?.evidence) ? t.evidence : {};
      const sub = c.mark === "failed" && str(ev.words) ? (str(ev.kind) && MISS[ev.kind] ? `${MISS[ev.kind]} · ${ev.words}` : ev.words) : undefined;
      return { text: c.text, mark: c.mark, glyph: CHECK_GLYPH[c.mark] ?? "○", who: whoText, ...(sub ? { sub } : {}) };
    });
    let line: string;
    if (s.stage === "ship") line = "You say yes · Weemuu merges the commit Verify checked · nothing deploys";
    else if (doer === "owner") line = s.stage === "verify" ? "You check it at Ship: no one else could verify it" : `You ${present.replace(/s it$/, " it")}`;
    else line = `${doerName} ${s.mark === "done" ? past : present}`;
    if (s.stage === "brief" && s.mark === "you") line += " · waits for your yes";
    if (s.stage === "build" && buildSteps.length && (s.mark === "now" || s.mark === "failed")) {
      const at = buildSteps.findIndex((x) => x.stage !== "done");
      line += ` · step ${at < 0 ? buildSteps.length : at + 1} of ${buildSteps.length}`;
    }
    // A failed Verify or Use: who checked it, when, and how many checks failed (board section 5).
    const failedTicks = s.checks.filter((c) => c.mark === "failed" && c.tick);
    if ((s.stage === "verify" || s.stage === "use") && s.mark === "failed" && failedTicks.length && doer !== "owner") {
      const last = failedTicks.map((c) => c.tick!.at).sort().at(-1)!;
      line = `${doerName} ${past} · ${yesStamp(last, now)} · ${failedTicks.length === 1 ? "one check" : `${failedTicks.length} checks`} failed`;
    } else if (s.stage === "verify" && doer && doer !== "owner" && builtBy && doer.id !== builtBy.id) line += work.item.path === "full" ? ` · not ${builtBy.name}, who built it` : ` · ${builtBy.name} built it`;
    const failedN = s.checks.filter((c) => c.mark === "failed").length;
    const steps = (s.stage === "design" ? stepLines(design, true) : ["build", "verify", "use"].includes(s.stage) ? stepLines(build, false, s.stage) : []).map((x) => {
      // The Verify or Use step a repair answers: it failed, in words.
      const id = build?.steps.find((y) => stepName(y, build.steps.indexOf(y), false) === x.name)?.id;
      return id && failedN && build?.steps.some((y) => y.kind === "repair" && y.repairOf === id) ? { ...x, state: `Failed ${failedN === 1 ? "1 check" : `${failedN} checks`}`, tone: "stopped" as Tone } : x;
    });
    let note: string | undefined;
    if (openRepair && repairStage === s.stage && s.stage !== "ship") {
      const i = build!.steps.indexOf(openRepair);
      const fixer = nameOf(openRepair.agentId) ?? "the builder";
      const what = openRepair.title.replace(/^Repair: /, "");
      const again = build!.steps.slice(i + 1).find((x) => x.kind === s.stage);
      note = `Repair ${counts[s.stage] ?? 1} of 2 in ${WORDS[s.stage]}. Weemuu added step ${stepName(openRepair, i, false)} for ${fixer}: “${what.charAt(0).toUpperCase()}${what.slice(1)}”. It makes the build match what you approved, so it needs no yes, and it runs under the plan's cap.${again ? ` ${nameOf(again.agentId) ?? "The verifier"} ${s.stage === "verify" ? "checks again" : "uses it again"} after it.` : ""}`;
    }
    return { stage: s.stage, word: WORDS[s.stage] ?? s.stage, mark: s.mark, doer, doerName, line, checks, steps, ...(note ? { note } : {}) };
  });

  const current = work.current;
  const at = current ? stages.findIndex((x) => x.stage === current) : -1;
  const cur = at >= 0 ? stages[at] : undefined;
  const next = at >= 0 ? stages[at + 1] : undefined;
  const plan = build ?? design;
  const yeses = work.yeses.map((y) => `${YES_WORD[y.what] ?? y.what} ${yesStamp(y.at, now)}`);
  const phaseWord = work.item.phase === "dropped" ? "Dropped" : work.item.phase === "retro" ? "Retro" : "Done";
  const facts: WorkRecord["facts"] = [];
  const stuck = !!work.item.stuckReason;
  const repairing = openRepair?.stage === "working" || openRepair?.stage === "approved" || openRepair?.stage === "review";
  const nowWord = stuck ? "Stuck · waits for you" : repairing && repairStage ? `Repair ${counts[repairStage] ?? 1} of 2 · ${nameOf(openRepair!.agentId) ?? "the builder"}` : cur ? (cur.mark === "you" ? `${cur.word} · waits for you` : `${cur.word} · ${cur.doerName}`) : phaseWord;
  facts.push({ k: "Now", v: nowWord });
  // After a repair: Verify again (or Use again). A short task's facts (board, section 6): no Next.
  const again = openRepair ? build!.steps.slice(build!.steps.indexOf(openRepair) + 1).find((x) => x.kind === "verify" || x.kind === "use") : undefined;
  if (again && !stuck) facts.push({ k: "Next", v: `${WORDS[again.kind!]} again · ${nameOf(again.agentId) ?? "A teammate"}` });
  else if (next && work.item.path === "full") facts.push({ k: "Next", v: `${next.word} · ${next.doerName}` });
  // The two counters (board section 5): the Weemuus' misses in a stage, and your send-backs.
  const counted = Object.entries(counts).filter(([, n]) => n > 0);
  if (counted.length || (work.item.sendBacks ?? 0) > 0) {
    const [st, n] = counted.find(([k]) => k === (repairStage ?? current)) ?? counted.at(-1) ?? [current ?? "verify", 0];
    facts.push({ k: `Repairs in ${WORDS[st] ?? st}`, v: `${n} of 2` });
    facts.push({ k: "Your send-backs", v: `${work.item.sendBacks ?? 0} of 2` });
  }
  if (cur?.stage === "brief" && cur.mark === "you") yeses.unshift("Brief, waits for you");
  if (work.item.path === "short" && cur && cur.stage !== "ship" && !work.yeses.some((y) => y.what === "ship")) yeses.push("Ship, next");
  facts.push({ k: "Path", v: work.item.path === "full" ? `Full · ${stages.length} stages` : "Short task" });
  facts.push({ k: "Your yeses", v: yeses.length ? yeses.join(" · ") : "None yet" });
  if (plan) facts.push({ k: "Cost", v: plan.costSoFarUsd === null ? `Cap ${usd(plan.costCapUsd)}` : `${usd(Math.max(0, plan.costSoFarUsd))} of ${usd(plan.costCapUsd)}` });
  // On GitHub (step 9): the weemuu/ branch once pushed, the pull request, and the merge.
  const gh = githubFrom(work);
  const branch = gh?.branch ?? plan?.branch;
  if (branch) facts.push({ k: "Branch", v: branch, mono: true });
  facts.push(...githubFacts(gh, work.item.path === "full"));

  let stateLine: string | null = null;
  if (work.item.path === "short") {
    if (!cur) stateLine = phaseWord;
    else if (cur.mark === "you") stateLine = `${cur.word} · waits for your yes`;
    else stateLine = `${cur.word} · ${cur.doer === "owner" ? "you" : cur.doerName} ${cur.doer === "owner" ? (VERBS[cur.stage]?.[0] ?? "does it").replace(/s it$/, " it") : (VERBS[cur.stage]?.[0] ?? "does it")}`;
  }

  // What happened: each yes, and on a short task each earlier stage's checks on one line
  // (the board: "Earlier stages' checks are under What happened").
  // The server's task-log lines when it sends them (each yes is said by its stage move there);
  // else each yes on its own line.
  const logged = Array.isArray(work.trail) ? work.trail.filter(isTrailLine) : null;
  const trail: { at: string; text: string; t: number }[] = logged
    ? logged.map((e) => ({ at: yesStamp(e.at, now), text: e.by && e.by !== "owner" ? `${nameOf(e.by) ?? "A teammate"}: ${e.summary}` : e.summary, t: Date.parse(e.at) }))
    : work.yeses.map((y) => ({ at: yesStamp(y.at, now), text: YES_LINE[y.what] ?? "You said yes.", t: Date.parse(y.at) }));
  if (work.item.path === "short") {
    for (const [i, s] of work.stages.entries()) {
      if (i >= at && at >= 0) break;
      const ticked = s.checks.filter((c) => c.tick && c.by !== "owner");
      if (!ticked.length) continue;
      const last = Math.max(...ticked.map((c) => Date.parse(c.tick!.at)));
      const words = ticked.map((c) => `${c.tick && c.mark === "failed" ? "✕" : "✓"} ${c.text} · ${stages[i]!.checks[s.checks.indexOf(c)]!.who.split(" · ")[0]}`).join(" · ");
      trail.push({ at: yesStamp(new Date(last).toISOString(), now), text: `${stages[i]!.word}: ${words}`, t: last });
    }
  }
  trail.sort((a, b) => a.t - b.t);

  return {
    path: work.item.path,
    stages,
    current,
    // A repair under way: the panel opens on the stage whose check failed (board section 5).
    shown: (repairStage && repairStage !== "ship" ? repairStage : null) ?? current ?? stages.at(-1)!.stage,
    stateLine,
    reason: work.item.path === "short" ? (/^short\b/i.test(work.item.why) ? work.item.why : `Short, because ${work.item.why.charAt(0).toLowerCase()}${work.item.why.slice(1)}`) : null,
    facts,
    trail: trail.map(({ at: a, text }) => ({ at: a, text })),
  };
}
