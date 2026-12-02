// The design-and-plan card (one fixed process, step 6; the design board WeemuuProcess, section 3):
// GET /api/work-items/<PHO-21>/design said in the card's words. Weemuu's renders of the hand-in,
// a Yes or No per change, the plan as the answers make it (a No drops the steps only for that
// change, and the cap moves), the plan's Approve or Send back, and one Send that stays grey until
// every row is answered. design-card.ts draws it; the server checks every answer again (S1b).

export type Theme = "light" | "dark";
export type Render = { url: string; width: number; theme: Theme; label: string };
export type CardFile = { n: number; url: string; kind: string; journey: number; state: string; renders: Render[] };
export type CardStep = { id: string; title: string; who: string; kind: string; forChange: number[]; costUsd: number };
export interface DesignCard {
  name: string;
  title: string;
  revision: number;
  /** The waiting card's queue item; null once answered (the full view still shows the design). */
  itemId: string | null;
  designer: string;
  journeys: { name: string; states: string[] }[];
  files: CardFile[];
  /** The card's pictures: the first page's renders, desktop then phone. */
  renders: Render[];
  /** "No render was possible: …" when Weemuu couldn't render it. */
  renderNote: string | null;
  changes: { n: number; text: string }[];
  steps: CardStep[];
  tail: CardStep[];
  cap: number;
}
export type CardAnswers = { changes: Record<number, "yes" | "no">; plan: "approve" | "send_back" | null };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === "string" && x.length > 0;
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const ORDER: [number, Theme][] = [
  [1280, "light"],
  [1280, "dark"],
  [390, "light"],
  [390, "dark"],
];
export const renderLabel = (width: number, theme: Theme) => `${width} · ${theme}`;
const usd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/** The card from the server's answer; null when it isn't one. `who` names agents by id. */
export function designCardFrom(body: unknown, who: Record<string, unknown>): DesignCard | null {
  if (!isObj(body) || !str(body.name) || !isObj(body.design)) return null;
  const d = body.design;
  if (!num(d.revision) || !Array.isArray(d.files) || !Array.isArray(d.changes) || !Array.isArray(d.journeys)) return null;
  const nameOf = (id: unknown) => (str(id) && str(who[id]) ? (who[id] as string) : "A teammate");
  const files: CardFile[] = d.files.filter(isObj).map((f) => {
    const renders = (Array.isArray(f.renders) ? f.renders : [])
      .filter((r): r is Record<string, unknown> => isObj(r) && str(r.url) && num(r.width) && (r.theme === "light" || r.theme === "dark"))
      .map((r) => ({ url: r.url as string, width: r.width as number, theme: r.theme as Theme, label: renderLabel(r.width as number, r.theme as Theme) }));
    renders.sort((a, b) => ORDER.findIndex(([w, t]) => w === a.width && t === a.theme) - ORDER.findIndex(([w, t]) => w === b.width && t === b.theme));
    return { n: num(f.n) ? f.n : 0, url: str(f.url) ? f.url : "", kind: str(f.kind) ? f.kind : "page", journey: num(f.journey) ? f.journey : 1, state: str(f.state) ? f.state : "", renders };
  });
  const plan = isObj(body.plan) ? body.plan : null;
  const steps: CardStep[] = (plan && Array.isArray(plan.steps) ? plan.steps : []).filter(isObj).map((st) => ({
    id: str(st.id) ? st.id : "",
    title: str(st.title) ? st.title : "",
    who: nameOf(st.agentId),
    kind: str(st.kind) ? st.kind : "build",
    forChange: Array.isArray(st.forChange) ? st.forChange.filter(num) : [],
    costUsd: num(st.costUsd) ? st.costUsd : 0,
  }));
  const item = isObj(body.item) && str(body.item.id) ? body.item.id : null;
  return {
    name: body.name,
    title: str(body.title) ? body.title : body.name,
    revision: d.revision,
    itemId: item,
    designer: nameOf(d.agentId),
    journeys: d.journeys.filter(isObj).map((j) => ({ name: str(j.name) ? j.name : "", states: Array.isArray(j.states) ? j.states.filter(str) : [] })),
    files,
    renders: files.find((f) => f.renders.length)?.renders ?? [],
    renderNote: str(d.renderNote) ? d.renderNote : null,
    changes: d.changes.filter(isObj).filter((c) => num(c.n) && str(c.text)).map((c) => ({ n: c.n as number, text: c.text as string })),
    steps: steps.filter((s) => s.kind === "build" || s.kind === "repair"),
    tail: steps.filter((s) => s.kind === "verify" || s.kind === "use" || s.kind === "retro"),
    cap: plan && num(plan.costCapUsd) ? plan.costCapUsd : 0,
  };
}

/** The plan as the answers make it: a step is dropped only when every change it is for got a No. */
export function planAsAnswered(c: Pick<DesignCard, "steps" | "cap">, a: CardAnswers): { steps: (CardStep & { dropped: boolean })[]; cap: number } {
  const steps = c.steps.map((s) => ({ ...s, dropped: s.forChange.length > 0 && s.forChange.every((n) => a.changes[n] === "no") }));
  const off = steps.filter((s) => s.dropped).reduce((n, s) => n + s.costUsd, 0);
  return { steps, cap: Math.max(0.5, Math.round((c.cap - off) * 100) / 100) };
}

/** How many rows there are (each change and the plan) and how many are answered. */
export function answered(c: Pick<DesignCard, "changes">, a: CardAnswers): { done: number; total: number } {
  return { done: c.changes.filter((x) => a.changes[x.n]).length + (a.plan ? 1 : 0), total: c.changes.length + 1 };
}

/** Why Send is grey, or null when it can go. */
export function sendBlock(c: Pick<DesignCard, "changes" | "itemId">, a: CardAnswers, note: string): string | null {
  if (!c.itemId) return "This card has its answers already.";
  const { done, total } = answered(c, a);
  if (done < total) return `${done} of ${total} answered`;
  if (a.plan === "approve" && c.changes.every((x) => a.changes[x.n] === "no")) return "Every change is a No, so nothing would be built. Drop the task instead.";
  if (a.plan === "send_back" && !note.trim()) return "Say what to change in the plan";
  return null;
}

export const sendLabel = (c: Pick<DesignCard, "changes">) => `Send my ${c.changes.length + 1} answers`;
export const capText = (cap: number) => usd(cap);

/** The words under the pictures. */
export function rendersLine(c: Pick<DesignCard, "designer" | "journeys" | "renderNote" | "renders">): string {
  const j = `${c.journeys.length} journey${c.journeys.length === 1 ? "" : "s"}`;
  if (c.renderNote) return c.renderNote;
  return `Rendered by Weemuu from ${c.designer}'s hand-in, not drawn by ${c.designer} · ${j} · every state`;
}

/** The answers as the server takes them (POST /api/queue/<id>/answers). */
export const answersBody = (a: CardAnswers, note: string) => ({
  answers: { changes: Object.fromEntries(Object.entries(a.changes).map(([n, v]) => [n, v])), plan: a.plan },
  ...(note.trim() ? { note: note.trim() } : {}),
});

/** The line the thread keeps once the answers are sent. */
export function sentLine(c: Pick<DesignCard, "changes" | "name">, a: CardAnswers, cap: number): string {
  const yes = c.changes.filter((x) => a.changes[x.n] === "yes").length;
  const no = c.changes.length - yes;
  return a.plan === "approve" ? `Sent: ${yes} yes, ${no} no, plan approved at ${usd(cap)}. ${c.name} moves to Build.` : `Sent back: ${yes} yes, ${no} no, with your note on the plan.`;
}
