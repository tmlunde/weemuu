// A task's "What happened" (part 7, the record): one plain line per event, in the owner's words,
// from the task log. Pure. The log keeps both sides of one moment (the plan item raised and the
// task's plan_submitted, the hand-in and its review item and state change): each moment is said
// once here, by the event that says it best, and the rest are left out.
export interface TrailEvent {
  at: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  summary: string;
  details: Record<string, unknown> | null;
  actorType: string;
}
export interface TrailItemRow {
  id: string;
  kind: string;
  title: string;
  server: string | null;
  agent: string | null;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** The owner's line for one event; null when another event says that moment. */
export function trailLine(e: TrailEvent, items: ReadonlyMap<string, TrailItemRow>, who: string): string | null {
  const d = e.details ?? {};
  if (e.targetType === "item") {
    const it = e.targetId ? items.get(e.targetId) : undefined;
    if (!it) return null;
    const by = it.agent ?? who;
    const yes = str(d.choice) === "yes";
    if (e.action === "item.raised") {
      // A plan and a hand-in are said by the task's own events.
      if (it.kind === "access") return `${by} asked to change ${it.server ?? "a server"}`;
      if (it.kind === "question") return `${by} asked you: ${clip(it.title, 140)}`;
      if (it.kind === "proposal") return clip(it.title, 160);
      return null;
    }
    if (e.action === "item.answered") {
      const via = d.via === "telegram" ? " on Telegram" : "";
      switch (it.kind) {
        case "plan":
          return yes ? `You OK'd the plan${via}` : `You said no to the plan${via}`;
        case "access":
          return yes ? `You allowed ${it.server ?? "the server"} for this task${via}` : `You said no to changing ${it.server ?? "the server"}${via}`;
        case "ship":
          return yes ? `You said Ship it${via}` : `You sent it back${via}`;
        case "result_to_review":
          return yes ? `You took it: done${via}` : `You sent it back${via}`;
        case "question":
          return `You answered: ${clip(str(d.choice) ?? "in words", 120)}${via}`;
        case "proposal":
          return yes ? `You made it a task${via}` : `You said no to the proposal${via}`;
        default:
          return yes ? `You said yes${via}` : `You said no${via}`;
      }
    }
    if (e.action === "item.undone") return "You undid your answer";
    return null;
  }
  switch (e.action) {
    case "task.created":
      return e.actorType === "agent" ? `${who} proposed it` : "You made the task";
    case "task.doing":
      if (d.from === "todo") return `${who} started`;
      if (d.from === "review") return null; // the send-back's answer says it
      return `${who} went on`;
    case "task.plan_submitted":
      return typeof d.revision === "number" && d.revision > 1 ? `${who} sent plan version ${d.revision}` : `${who} sent the plan`;
    case "task.handed_in":
      return typeof d.commit === "string" ? `${who} handed it in (commit ${d.commit.slice(0, 7)})` : `${who} handed it in, with nothing to push`;
    case "task.review":
      return null; // the hand-in says it
    case "task.done":
      return "Done";
    case "task.dropped":
      return e.actorType === "owner" ? "You dropped it" : "Dropped";
    case "task.github":
      // The log's words, without its ref prefix and its code ("(reconnect)"): the record says why above.
      return cap(e.summary.replace(/the owner's/g, "your").replace(/^[A-Z][A-Z0-9]{1,5}-\d+: /, "").replace(/ \([a-z_]+\)$/, "").replace(/: [a-z_]+$/, ""));
    default:
      return null;
  }
}

/** The task's lines, oldest first, each moment once. */
export function taskTrail(events: readonly TrailEvent[], items: readonly TrailItemRow[], who: string): { at: string; summary: string }[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: { at: string; summary: string }[] = [];
  for (const e of events) {
    const summary = trailLine(e, byId, who);
    if (!summary) continue;
    // The same words twice in a row are one moment (a retried push, a second Allow ask joined).
    if (out.at(-1)?.summary === summary) continue;
    out.push({ at: e.at, summary });
  }
  return out;
}
