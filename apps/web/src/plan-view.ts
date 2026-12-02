// What a plan's pages say (plan section "Plan first"), kept apart from the DOM so it can be
// tested. Shapes match crew-server's GET /api/plans/<id> and the queue's plan and ask_owner items.
import type { Answer, QueueItem } from "./queue-view.ts";

export interface PlanStep {
  id: string;
  title: string;
  goal: string;
  agentId: string;
  doneWhen: string[];
  /** The owner reviews this step's result before the next one starts. */
  review: boolean;
  /** The steps (by id) it builds on; left out, the step before it; [] none (crew-server plans.ts). */
  after?: string[];
  /** Set once the step's task exists. */
  taskId?: string | null;
  stage?: string | null;
  /** The commit the step brought onto the plan branch. */
  commit?: string | null;
}

export interface OwnerDecision {
  question: string;
  options: string[];
  /** 0-based index into options. */
  recommended: number;
}

export interface Plan {
  id: string;
  goal: string;
  summary: string;
  status: "proposed" | "approved" | "done" | "dropped";
  leadAgentId: string;
  steps: PlanStep[];
  /** Choices the Tech Lead already made, said plainly. */
  decisionsTaken?: string[];
  ownerDecisions: OwnerDecision[];
  doneWhen: string[];
  costCapUsd: number;
  costSoFarUsd?: number | null;
  ownerNote?: string | null;
  branch?: string | null;
  /** Why the plan is paused (cost limit, a conflict, a refused step, git trouble), or null. */
  stopped?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown): v is string => typeof v === "string";
const strs = (v: unknown, min = 0, max = 20): v is string[] => Array.isArray(v) && v.length >= min && v.length <= max && v.every(str);

/** The plan in GET /api/plans/<id>'s answer, or null when it isn't one (nothing odd is shown). */
export function planFrom(body: unknown): Plan | null {
  const p = ((body as { plan?: unknown } | null)?.plan ?? body) as Record<string, unknown> | null;
  if (!p || typeof p !== "object") return null;
  if (!str(p.id) || !str(p.goal) || !str(p.status) || !str(p.leadAgentId) || typeof p.costCapUsd !== "number") return null;
  if (!Array.isArray(p.steps) || !strs(p.doneWhen) || !Array.isArray(p.ownerDecisions)) return null;
  const steps = (p.steps as Record<string, unknown>[]).filter((s) => s && str(s.id) && str(s.title) && str(s.agentId) && strs(s.doneWhen)) as unknown as PlanStep[];
  if (steps.length !== p.steps.length) return null;
  const ownerDecisions = (p.ownerDecisions as Record<string, unknown>[]).filter(
    (d) => d && str(d.question) && strs(d.options, 2, 4) && typeof d.recommended === "number" && Number.isInteger(d.recommended) && d.recommended >= 0 && d.recommended < (d.options as string[]).length,
  ) as unknown as OwnerDecision[];
  if (ownerDecisions.length !== p.ownerDecisions.length) return null;
  return {
    id: p.id,
    goal: p.goal,
    summary: str(p.summary) ? p.summary : "",
    status: p.status as Plan["status"],
    leadAgentId: p.leadAgentId,
    steps: steps.map((s): PlanStep => {
      const { after, ...rest } = s;
      return { ...rest, goal: str(s.goal) ? s.goal : "", review: s.review === true, ...(strs(after, 0, 7) ? { after } : {}) };
    }),
    decisionsTaken: strs(p.decisionsTaken) ? p.decisionsTaken : [],
    ownerDecisions,
    doneWhen: p.doneWhen,
    costCapUsd: p.costCapUsd,
    costSoFarUsd: typeof p.costSoFarUsd === "number" ? p.costSoFarUsd : null,
    ownerNote: str(p.ownerNote) ? p.ownerNote : null,
    branch: str(p.branch) ? p.branch : null,
    stopped: str(p.stopped) ? p.stopped : null,
  };
}

export type PlanItemKind = "proposal" | "stopped" | "done";

/** The plan a queue item is about, and what it asks: its proposal, a stop, or the final review. */
export function planItemOf(item: Pick<QueueItem, "sourceId">): { planId: string; ask: PlanItemKind; stop?: string } | null {
  const source = item.sourceId ?? "";
  // propose_plan:<id>:v2 is a brief the lead revised after the owner sent it back.
  // plan_done:<id>:r2 is a task's second Ship card; :you when the owner ticks Verify's checks first.
  const m = /^(propose_plan|plan_stopped|plan_done):([0-9a-f-]{36})(?::\d+:(cost|conflict|refused|git)|(:v\d{1,3})|(?::r\d{1,3})?(?::you)?)?$/i.exec(source);
  if (!m || !UUID.test(m[2]!)) return null;
  if (m[4] && m[1] !== "propose_plan") return null;
  if (m[1] === "plan_stopped" && !m[3]) return null;
  if (m[1] !== "plan_stopped" && m[3]) return null;
  const ask: PlanItemKind = m[1] === "propose_plan" ? "proposal" : m[1] === "plan_stopped" ? "stopped" : "done";
  return { planId: m[2]!, ask, ...(m[3] ? { stop: m[3] } : {}) };
}

export const planIdOf = (item: Pick<QueueItem, "sourceId">): string | null => planItemOf(item)?.planId ?? null;

const usd = (n: number) => `$${n.toFixed(2)}`;

/** The plan's spending against its limit. */
export function costText(p: Pick<Plan, "costCapUsd" | "costSoFarUsd" | "status">): string {
  if (p.costSoFarUsd === null || p.costSoFarUsd === undefined) return p.status === "proposed" ? `Cost limit ${usd(p.costCapUsd)}` : `Cost limit ${usd(p.costCapUsd)}. Weemuu can't count what it has spent right now.`;
  if (p.costSoFarUsd <= 0) return `Nothing spent yet of the ${usd(p.costCapUsd)} limit`;
  return `${usd(p.costSoFarUsd)} of ${usd(p.costCapUsd)} spent`;
}

/** Share of the cap spent, 0 to 1, for a meter; null before anything is counted. */
export function costShare(p: Pick<Plan, "costCapUsd" | "costSoFarUsd">): number | null {
  if (p.costSoFarUsd === null || p.costSoFarUsd === undefined || p.costCapUsd <= 0) return null;
  return Math.min(1, Math.max(0, p.costSoFarUsd / p.costCapUsd));
}

const STAGES: Record<string, string> = {
  proposed: "Not started",
  approved: "Starting",
  working: "Working",
  review: "Waiting for your review",
  stuck: "Stuck",
  done: "Done",
  dropped: "Dropped",
};

/** A step's stage in plain words; a step whose task doesn't exist yet hasn't started. */
export const stepStage = (s: Pick<PlanStep, "stage">): string => (s.stage ? (STAGES[s.stage] ?? "Working") : "Not started");

/**
 * The owner's picks on the plan's open decisions, as the note crew-server keeps with the plan
 * and gives to every step: "1. <question>: <option>", then the owner's own words.
 */
export function picksNote(decisions: OwnerDecision[], picks: number[], note: string): string {
  const lines = decisions.map((d, i) => `${i + 1}. ${d.question}: ${d.options[picks[i] ?? d.recommended] ?? d.options[d.recommended]}`);
  return [lines.join("\n"), note.trim()].filter(Boolean).join("\n\n");
}

/**
 * What one press of the yellow pill can approve on the spot (the owner's yes of 26 Nov, inline
 * Approve): a task an agent proposed with propose_task, a plan's proposal, and an access request.
 * Everything else (a result to review, a stuck task, a question) opens its page, where the owner
 * reads it first. Only while it waits.
 */
export type QuickWay = "task" | "plan" | "access";
export function quickWay(item: Pick<QueueItem, "kind" | "sourceId" | "status">): QuickWay | null {
  if (item.status !== "waiting") return null;
  if (item.kind === "access") return "access";
  if (item.kind === "proposal" && item.sourceId?.startsWith("propose_task:")) return "task";
  if (item.kind === "plan" && planItemOf(item)?.ask === "proposal") return "plan";
  return null;
}

/** The note a one-press approval of a plan sends: its recommended pick on every open decision. */
export const quickNote = (plan: Pick<Plan, "ownerDecisions"> | null): string => (plan?.ownerDecisions.length ? picksNote(plan.ownerDecisions, plan.ownerDecisions.map((d) => d.recommended), "") : "");

const STOPS: Record<string, { question: string; yes: string; hint: string }> = {
  cost: { question: "The plan reached its cost limit. Carry on?", yes: "Yes, carry on with a higher limit", hint: "The limit goes up by half, and the next step starts." },
  conflict: { question: "Two steps changed the same files. Carry on?", yes: "Yes, carry on", hint: "The plan goes on from its branch as it is. The step whose changes clashed isn't on it." },
  refused: { question: "Weemuu refused a step's work. Carry on?", yes: "Yes, carry on without it", hint: "The plan goes on from its branch as it is. The refused work isn't on it." },
  git: { question: "Weemuu had trouble with the plan's git branch. Try again?", yes: "Yes, try again", hint: "Weemuu tries the step's hand-in or start again." },
};

/** The answers to a plan item: its proposal, a stop (carry on or stop), or the final review. */
export function planItemAnswers(kind: PlanItemKind, stop: string | undefined, lead: string | null, capUsd?: number): { question: string; options: Answer[] } {
  if (kind === "proposal") return planAnswers(lead);
  if (kind === "stopped") {
    const s = { ...(STOPS[stop ?? ""] ?? STOPS.git!) };
    // crew-server raises the limit by half on carry on.
    if (stop === "cost" && capUsd) s.hint = `The limit goes up by half, to ${usd(capUsd * 1.5)}, and the next step starts.`;
    return {
      question: s.question,
      options: [
        { decision: "approve", label: s.yes, hint: s.hint, note: "optional" },
        { decision: "drop", label: "No, stop the plan", hint: "Nothing more starts. The work so far stays on the plan's branch.", note: "optional" },
      ],
    };
  }
  return {
    question: "Is the plan done?",
    options: [
      { decision: "approve", label: "Yes, accept it", hint: "The plan is done. Its branch holds all of its work.", note: "optional" },
      { decision: "send_back", label: "Not yet: say what's missing", hint: `Your note is kept with the plan for ${lead ?? "the Tech Lead"}.`, note: "required" },
    ],
  };
}

/** The answers to a plan proposal. */
export function planAnswers(lead: string | null): { question: string; options: Answer[] } {
  const who = lead ?? "the Tech Lead";
  return {
    question: "Approve this plan?",
    options: [
      { decision: "approve", label: "Yes, approve the plan", hint: "Weemuu starts each step when the steps it builds on are done, within the cost limit, with your picks below. You review the steps marked for review.", note: "optional" },
      { decision: "send_back", label: "No, send it back with a note", hint: `Nothing starts. ${who} gets your note and can propose a new plan.`, note: "required" },
      { decision: "drop", label: "Drop it", hint: "Nothing starts. Your note, if any, goes to the Tech Lead.", note: "optional" },
    ],
  };
}

/** The agent's own options on an ask_owner question, when it gave valid ones. */
export function askOptions(item: { options?: unknown; recommended?: unknown }): { options: string[]; recommended: number | null } | null {
  if (!strs(item.options, 2, 4)) return null;
  const options = item.options.map((o) => o.trim()).filter(Boolean);
  if (options.length !== item.options.length) return null;
  const r = item.recommended;
  return { options, recommended: typeof r === "number" && Number.isInteger(r) && r >= 0 && r < options.length ? r : null };
}

/** The answers to a question the agent gave options for: each option, something else, or drop. */
export function askAnswers(asked: { options: string[] }, who: string | null): { question: string; options: Answer[] } {
  const name = who ?? "the agent";
  return {
    question: `What should ${name} do?`,
    options: [
      ...asked.options.map((text): Answer => ({ decision: "approve", label: text, hint: `${name} gets this answer, and your note if you add one.`, note: "optional", noteText: text })),
      { decision: "approve", label: "Something else", hint: `Write your answer; ${name} gets it as written.`, note: "required" },
      { decision: "drop", label: "Drop it", hint: `If ${name}'s task is paused for this question, the task stops. Nobody works on it.`, note: "none" },
    ],
  };
}

/** The why without its "Answers:" list, when the page shows the answers itself. */
export function withoutAnswers(why: string): string {
  const at = why.search(/(^|\n)Answers:\n/);
  return at < 0 ? why : why.slice(0, at).trim();
}

/** The note a chosen answer sends: the option's own words, then the owner's. */
export const answerNote = (o: Pick<Answer, "noteText">, typed: string): string => [o.noteText ?? "", typed.trim()].filter(Boolean).join("\n\n");

const STATUS: Record<Plan["status"], string> = { proposed: "Waiting for your yes", approved: "Under way", done: "Done", dropped: "Dropped" };

/** A plan's state in a few words: paused wins over under way. */
export const planStatusText = (p: Pick<Plan, "status" | "stopped">): string => (p.stopped && p.status === "approved" ? "Paused" : STATUS[p.status] ?? p.status);

/** The plan list's entries (GET /api/plans), or null when the answer isn't a list of plans. */
export function planListFrom(body: unknown): { id: string; goal: string; status: Plan["status"]; createdAt: string }[] | null {
  const plans = (body as { plans?: unknown } | null)?.plans;
  if (!Array.isArray(plans)) return null;
  return (plans as Record<string, unknown>[])
    .filter((p) => p && str(p.id) && UUID.test(p.id) && str(p.goal) && str(p.status))
    .map((p) => ({ id: p.id as string, goal: p.goal as string, status: p.status as Plan["status"], createdAt: str(p.createdAt) ? p.createdAt : "" }));
}

export const planHref = (id: string) => `/n.html?plan=${encodeURIComponent(id)}`;

/** The plan id in the address, or "" when there is none or it isn't a uuid. */
export function planIdFrom(search: string): string {
  const id = new URLSearchParams(search).get("id") ?? "";
  return UUID.test(id) ? id : "";
}

export interface PlanGroup<T> {
  plan: { id: string; goal: string } | null;
  items: T[];
}

/**
 * The queue's items grouped by plan: a plan's own items (its proposal, stops, final review) and
 * those about its steps' tasks, in the order the plans first appear; the rest last, ungrouped.
 */
export function groupByPlan<T extends Pick<QueueItem, "sourceId" | "taskId">>(items: T[], plans: { id: string; goal: string; taskIds: string[] }[]): PlanGroup<T>[] {
  const byTask = new Map<string, string>();
  for (const p of plans) for (const t of p.taskIds) byTask.set(t, p.id);
  const groups = new Map<string, PlanGroup<T>>();
  const rest: T[] = [];
  for (const item of items) {
    const id = planItemOf(item)?.planId ?? (item.taskId ? byTask.get(item.taskId) : undefined);
    const plan = id ? plans.find((p) => p.id === id) : undefined;
    if (!plan) {
      rest.push(item);
      continue;
    }
    if (!groups.has(plan.id)) groups.set(plan.id, { plan: { id: plan.id, goal: plan.goal }, items: [] });
    groups.get(plan.id)!.items.push(item);
  }
  return [...groups.values(), ...(rest.length ? [{ plan: null, items: rest }] : [])];
}

/** When a step starts, in words, where it isn't simply after the one before: "After steps 1 and 2", "At the start". */
export function stepWhen(steps: Pick<PlanStep, "id" | "after">[], i: number): string | null {
  const a = steps[i]?.after;
  if (!a || i === 0) return null;
  if (!a.length) return "At the start, alongside step 1";
  const n = a.map((id) => steps.findIndex((s) => s.id === id) + 1).filter((x) => x > 0);
  if (n.length === 1 && n[0] === i) return null;
  return n.length === 1 ? `After step ${n[0]}` : `After steps ${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
}
