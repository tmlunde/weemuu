// What the "Needs you" screen says, kept apart from the DOM so it can be tested.
// Shapes match crew-server's GET /api/queue, GET /api/queue/<id> and POST /api/queue/<id>/decision.
import { whenText } from "./work-view.ts";

export type Decision = "approve" | "send_back" | "drop";
export type QueueStatus = "waiting" | "approved" | "sent_back" | "dropped";

/** The fields of crew-server's inbox item this screen uses. */
export interface QueueItem {
  id: string;
  kind: string;
  agentId: string | null;
  taskId: string | null;
  title: string;
  why: string;
  status: QueueStatus;
  createdAt: string;
  /** Set once the item is decided (GET /api/queue/<id> returns decided items too). */
  decidedAt?: string | null;
  note?: string | null;
  /** Where the item came from, e.g. "propose_task:<task>" or "watchdog:<event>". */
  sourceId?: string | null;
  /** ask_owner's own answers, when the agent gave them, and the one it recommends (0-based). */
  options?: string[] | null;
  recommended?: number | null;
  /** The task (work item) it belongs to; old plans' items and other kinds have none. */
  workItemId?: string | null;
  /** The name of the work it is about (PHO-12, PHO-12.2), when it has one. */
  name?: string;
  /** The project that work is in. */
  project?: { id: string; name: string };
  /** The chat the item came from (step 12), as the server says it; older servers leave it out. */
  chat?: NeedsChat;
  /** A task's item in stage words (step 13; crew-server process/item-words.ts); others have none and keep today's words. */
  words?: ItemWords;
}

/** "Design and plan" · "PHO-24", its title, and the line under it: "Export a site's clips as CSV · 2 changes and the plan". */
export type ItemWords = { stage: string; name: string; title: string; line: string };

/** What the item is: its stage when it is a task's ("Ship"), else its kind ("Proposal"). */
export const kindWord = (item: Pick<QueueItem, "kind" | "words">): string => item.words?.stage ?? kindLabel(item.kind);
/** Its title: the task's title when it is a task's, else the item's own without its kind. */
export const titleText = (item: Pick<QueueItem, "kind" | "title" | "words">): string => item.words?.title ?? shortTitle(item);
/** A row's line under "Ship · PHO-22": "Typo on the upload page · Verify · short, 3 of 3"; else the title. */
export const rowLine = (item: Pick<QueueItem, "kind" | "title" | "words">): string => item.words?.line ?? shortTitle(item);

/** Where an item came from (crew-server spaces/needs-chat.ts): a project's chat, a Weemuu's own chat, or Setup. */
export type NeedsChat = { kind: "project"; id: string; name: string } | { kind: "agent"; id: string; name: string } | { kind: "setup" };

/** A group's name on Needs you: "Photon Scan chat", "Duuni's chat", "Setup". */
export function chatName(c: NeedsChat | undefined): string {
  if (!c || c.kind === "setup") return "Setup";
  return c.kind === "project" ? `${c.name} chat` : `${c.name}'s chat`;
}
const chatKey = (c: NeedsChat | undefined) => (!c || c.kind === "setup" ? "setup" : `${c.kind}:${c.id}`);

export type ChatGroup<T> = { key: string; name: string; items: T[] };

/**
 * Needs you grouped by the chat each item came from (choice 14, board section 11): the groups in
 * the order of their first item, Setup last; inside a group the items keep their order.
 */
export function chatGroups<T extends { chat?: NeedsChat | undefined }>(items: T[]): ChatGroup<T>[] {
  const groups = new Map<string, ChatGroup<T>>();
  for (const i of items) {
    const key = chatKey(i.chat);
    const g = groups.get(key) ?? { key, name: chatName(i.chat), items: [] };
    g.items.push(i);
    groups.set(key, g);
  }
  const all = [...groups.values()];
  return [...all.filter((g) => g.key !== "setup"), ...all.filter((g) => g.key === "setup")];
}

/**
 * The item picked after `id` is answered: the next one still waiting in the same group (from its
 * top), else the next waiting anywhere; null when nothing else waits. `items` in the order shown.
 */
export function nextPick<T extends { id: string; chat?: NeedsChat | undefined }>(items: T[], id: string, done: ReadonlySet<string> = new Set()): T | null {
  const me = items.find((i) => i.id === id);
  const open = items.filter((i) => i.id !== id && !done.has(i.id));
  if (!me) return open[0] ?? null;
  return open.find((i) => chatKey(i.chat) === chatKey(me.chat)) ?? open[0] ?? null;
}

/** The side panel's last line: which item is picked after this answer. */
export function nextLine(next: Pick<QueueItem, "kind" | "title" | "name" | "words"> | null): string {
  if (!next) return "This is the last one.";
  const name = next.words?.name ?? next.name;
  return `After your answer, the next one is picked: ${name ? `${kindWord(next)} · ${name}` : shortTitle(next)}.`;
}

/** Needs you's line under its title (board section 11). No approve-all, ever. */
export const needsSummary = (waiting: number) => `${waiting} waiting · each answered on its own · no “approve all”`;

/** Needs you's tabs, as in the prototype. */
export type NeedsTab = "all" | "plans" | "results" | "perms" | "stuck";
export const NEEDS_TABS: { id: NeedsTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "plans", label: "Plans" },
  { id: "results", label: "Results" },
  { id: "perms", label: "Permissions" },
  { id: "stuck", label: "Stuck" },
];

const TAB_OF: Record<string, NeedsTab> = { design_plan: "plans", change: "plans", plan: "plans", proposal: "plans", hire: "plans", result_to_review: "results", view: "results", access: "perms", always_ask: "perms", stuck: "stuck", budget_warning: "stuck" };

/** The tab an item sits under, besides All. */
/** Needs you's place in its address (change 10): #plans/<ask id>, kept by replaceState. */
export const needsHash = (tab: NeedsTab, id: string | null) => `#${tab}${id ? `/${encodeURIComponent(id)}` : ""}`;
export function parseNeedsHash(hash: string): { tab: NeedsTab; id: string | null } | null {
  const m = /^#(all|plans|results|perms|stuck)(?:\/([A-Za-z0-9-]{1,64}))?$/.exec(hash);
  return m ? { tab: m[1] as NeedsTab, id: m[2] ?? null } : null;
}

export const tabOf = (kind: string): NeedsTab => TAB_OF[kind] ?? "perms";

/** The items a tab shows. */
export const inTab = <T extends Pick<QueueItem, "kind">>(items: T[], tab: NeedsTab): T[] => (tab === "all" ? items : items.filter((i) => tabOf(i.kind) === tab));

/** The word on an item's one yellow pill: what answering it does. */
const PILL: Record<string, string> = { design_plan: "Open the card", change: "Open the card", plan: "Approve", proposal: "Approve", hire: "Approve", result_to_review: "Review", view: "Review", access: "Allow", always_ask: "Answer", stuck: "Look", budget_warning: "Look" };
export const pillWord = (kind: string): string => PILL[kind] ?? "Answer";
/** A task's brief is said in stage words (step 13, board section 11): its yes is to the result. */
export const isBriefItem = (item: Pick<QueueItem, "words">): boolean => item.words?.stage === "Brief";
/** The pill's word for this item: a brief's "Yes, that's the result" (S7), else its kind's. */
export const itemPill = (item: Pick<QueueItem, "kind" | "words"> & { sourceId?: string | null; why?: string }): string =>
  isBriefItem(item) ? "Yes, that's the result" : isRoundsStuck(item) ? ANOTHER_ROUND : pillWord(item.kind);

/** The yes on a task its send-backs stopped (plan "@ mentions" 9g): one more round, past the limit. */
export const ANOTHER_ROUND = "Give it another round";
/**
 * A Stuck item for a task the owner's send-backs stopped (crew-server flow.ts): its source id
 * ends ":rounds". One raised before 9g is known by its words ("Sent back 2 times.").
 */
export const isRoundsStuck = (item: { kind: string; sourceId?: string | null; why?: string }): boolean =>
  item.kind === "stuck" && (/^task_stuck:[^:]+:\d+:rounds$/.test(item.sourceId ?? "") || (/^task_stuck:[^:]+:\d+$/.test(item.sourceId ?? "") && /^Sent back \d+ times\./.test(item.why ?? "")));
/**
 * The owner's last send-back note, as the Stuck item carries it (its last part), to start the
 * answer from; null when it has none or the item's words were cut short.
 */
export function lastNoteOf(item: { why?: string }): string | null {
  const why = item.why ?? "";
  if (why.length >= 2000) return null;
  const now = why.lastIndexOf("\n\nYour last note: ");
  if (now >= 0) return why.slice(now + "\n\nYour last note: ".length).trim() || null;
  const old = /^Sent back \d+ times\. Last reason: ([\s\S]*)\n\nApprove to let the agent try once more\. Drop to stop the task\.$/.exec(why);
  return old?.[1]?.trim() || null;
}

/** "PHO-12.2" when the item names its work, else its kind. */
export const idText = (item: Pick<QueueItem, "name" | "kind">): string => item.name ?? "";

/** How long ago, short: "now", "8 min", "11 h", "2 d". */
export function shortAge(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `${m} min`;
  const hrs = Math.floor(m / 60);
  return hrs < 24 ? `${hrs} h` : `${Math.floor(hrs / 24)} d`;
}

/**
 * From how many asks Needs you shows the list beside the selected one, with its filter chips,
 * instead of one hero card (review 2: the chips only when more than three asks wait).
 */
export const MANY = 4;

/** The hero of a short Needs you (fewer than MANY): the picked ask, else the first. draw() and A both use it. */
export function heroOf<T extends { id: string }>(all: T[], selected: string | null, later: ReadonlySet<string> = new Set()): T | null {
  // Put off with Not now: no longer the hero, unless picked again. With every ask put off, none is.
  return all.find((i) => i.id === selected) ?? all.find((i) => !later.has(i.id)) ?? null;
}

/** A title short enough for one toast line on a phone: "Moved to later: The photon-camera design…". */
export function toastTitle(title: string, max = 48): string {
  const t = title.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** The order Needs you shows asks in: the oldest first, and the ones put off with Not now last. */
export function heroOrder<T extends Pick<QueueItem, "id" | "createdAt">>(items: T[], later: ReadonlySet<string>): T[] {
  const at = (i: T) => Date.parse(i.createdAt) || 0;
  const byAge = [...items].sort((a, b) => at(a) - at(b));
  return [...byAge.filter((i) => !later.has(i.id)), ...byAge.filter((i) => later.has(i.id))];
}

/** "Plan · Duuni · waiting 12 min" */
export function metaLine(item: Pick<QueueItem, "kind" | "createdAt" | "words">, who: string | null, now: number): string {
  const age = shortAge(item.createdAt, now);
  return [kindWord(item), who, age ? (age === "now" ? "waiting since just now" : `waiting ${age}`) : null].filter(Boolean).join(" · ");
}

/** The selected item after a move (J/K), wrapping at the ends; the first when none is selected. */
export function moveSelection(ids: string[], current: string | null, by: number): string | null {
  if (!ids.length) return null;
  const at = current ? ids.indexOf(current) : -1;
  if (at < 0) return ids[0]!;
  return ids[(at + by + ids.length) % ids.length]!;
}

/** crew-server takes at most 8 KB per request; this keeps a reason well inside that. */
export const MAX_NOTE = 4000;

const KINDS: Record<string, string> = { design_plan: "Design and plan", change: "Change",
  proposal: "Proposal",
  result_to_review: "Result to review",
  access: "Permission",
  always_ask: "Asks first",
  stuck: "Stuck",
  budget_warning: "Budget warning",
  hire: "New hire",
  plan: "Plan",
  view: "Design choice",
};

export const kindLabel = (kind: string): string => KINDS[kind] ?? "Needs you";

const APPROVE: Record<string, string> = {
  result_to_review: "Accept as done",
  access: "Grant access",
  stuck: "Let it try once more",
};

/**
 * What the owner can do with an item of this kind. The yes says what it does. A stuck task
 * can only try once more or be dropped: crew-server's task flow has no send-back for it.
 */
export const actionsFor = (kind: string): { approve: string; sendBack: boolean } => ({
  approve: APPROVE[kind] ?? "Approve",
  sendBack: kind !== "stuck",
});

export function countText(n: number): string {
  if (n === 0) return "Nothing needs you.";
  return n === 1 ? "1 thing needs you." : `${n} things need you.`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How long an item has waited, in whole minutes, hours or days. */
export function ageText(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "Waiting since just now";
  if (minutes < 60) return `Waiting for ${plural(minutes, "minute")}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Waiting for ${plural(hours, "hour")}`;
  return `Waiting for ${plural(Math.floor(hours / 24), "day")}`;
}

const NEEDS_REASON = "Write why you're sending it back, so they know what to change.";

export type DecisionBody = { decision: Decision; note?: string };

/** The POST body for a decision, or what's wrong with it. A send-back needs a reason. */
export function decisionBody(decision: Decision, note: string): { ok: true; body: DecisionBody } | { ok: false; message: string } {
  const trimmed = note.trim();
  if (decision === "send_back" && !trimmed) return { ok: false, message: NEEDS_REASON };
  if (trimmed.length > MAX_NOTE) return { ok: false, message: `Keep it under ${MAX_NOTE} characters.` };
  return { ok: true, body: trimmed ? { decision, note: trimmed } : { decision } };
}

const DONE: Record<QueueStatus, string> = { waiting: "Still waiting", approved: "Approved", sent_back: "Sent back", dropped: "Dropped" };

/** What the live region says after a decision went through. */
export const decisionDone = (item: Pick<QueueItem, "status" | "title">): string => `${DONE[item.status]}: ${item.title}.`;

const codeOf = (body: unknown): unknown => (typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined);

const QUEUE_OFF =
  "The queue is off until setup is finished. Finish it in Set up.";
const UNREACHABLE = "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";
const GENERIC = "Something went wrong. Try again.";

/** Why the list couldn't load. */
export function loadError(status: number, body: unknown): { text: string; signIn: boolean } {
  if (status === 401) return { text: "You're signed out.", signIn: true };
  if (status === 503 && codeOf(body) === "queue_off") return { text: QUEUE_OFF, signIn: false };
  if (status === 0) return { text: UNREACHABLE, signIn: false };
  if (status === 502) return { text: "Weemuu couldn't read what needs you just now. Try again in a moment.", signIn: false };
  return { text: GENERIC, signIn: false };
}

/** Why a decision didn't go through. */
export function decisionError(status: number, body: unknown): string {
  const code = codeOf(body);
  if (status === 0) return UNREACHABLE;
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (status === 503 && code === "queue_off") return QUEUE_OFF;
  if (code === "needs_reason") return NEEDS_REASON;
  // A rule refuses the answer for now, in its own words (a brief resting on a source Weemuu can't read).
  if (code === "blocked") return typeof (body as { message?: unknown }).message === "string" ? (body as { message: string }).message : "Weemuu can't take this answer yet. Open it to see why.";
  if (code === "not_found" || status === 404) return "This item isn't in the queue any more.";
  if (code === "already_decided" || status === 409) return "This was already decided.";
  if (status === 502) return "Weemuu didn't take the answer, so the item is still waiting. Try again in a moment.";
  if (code === "origin_not_allowed") return "Weemuu refused this page's request. Open Weemuu from its usual address and try again.";
  return GENERIC;
}

/** True when a failed decision means the item is no longer waiting, so it leaves the list. */
export const gone = (status: number, body: unknown): boolean => {
  const code = codeOf(body);
  if (code === "blocked") return false;
  return code === "not_found" || code === "already_decided" || status === 404 || status === 409;
};

/** Agent names by id, from GET /api/team. Anything else (an error, an odd member) gives none. */
export function teamNames(body: unknown): Map<string, string> {
  const names = new Map<string, string>();
  const members = (body as { members?: unknown } | null)?.members;
  if (!Array.isArray(members)) return names;
  for (const m of members as unknown[]) {
    const { id, name } = (m ?? {}) as { id?: unknown; name?: unknown };
    if (typeof id === "string" && typeof name === "string" && name.trim()) names.set(id, name);
  }
  return names;
}

/** Who raised the item, when Team knows the agent; null shows the card without a name. */
export function asker(item: Pick<QueueItem, "agentId">, names: Map<string, string>): { id: string; name: string } | null {
  const name = item.agentId ? names.get(item.agentId) : undefined;
  return item.agentId && name ? { id: item.agentId, name } : null;
}

// One item's detail (work.html#<id>, Your turn): the overview shows a line per item, and the
// owner answers on the item's own page, as one question with numbered answers.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An ask by its id: the record of the work it is about, which sends an ask about no work on to its own page. */
export const itemHref = (id: string) => `/n.html?item=${encodeURIComponent(id)}`;
/** The page of an ask that isn't about named work (access, a tool, a question from the library). */
export const askPageHref = (id: string) => `/work.html#${encodeURIComponent(id)}`;
/** Where an ask opens (step 14, one page per task): the record of its work, else its own page. */
/**
 * Cards with several answers (S6): the design-and-plan card, and later a change or a lesson. They
 * are answered row by row on the card, never with one press: the pill opens the card, and A does
 * nothing for them.
 */
export const MULTI_ANSWER_KINDS: readonly string[] = ["design_plan", "change", "lesson"];
export const takesOneAnswer = (kind: string) => !MULTI_ANSWER_KINDS.includes(kind);

/**
 * Where an item opens: its record (n.html?PHO-12), else its own page. A design-and-plan card
 * opens in its project's chat, where the card waits; without a project, the design's full view.
 */
export const askHref = (item: Pick<QueueItem, "id" | "name"> & { kind?: string; project?: { id: string } | undefined }) => {
  if (item.kind && !takesOneAnswer(item.kind)) {
    if (item.project) return `/chat.html?project=${encodeURIComponent(item.project.id)}`;
    if (item.name && item.kind === "design_plan") return `/n.html?${encodeURIComponent(item.name.toUpperCase())}#design`;
  }
  return item.name ? `/n.html?${encodeURIComponent(item.name.toUpperCase())}` : askPageHref(item.id);
};

/** The item id in the address, or "" when there is none or it isn't a uuid. */
export function itemIdFrom(search: string): string {
  const id = new URLSearchParams(search).get("id") ?? "";
  return UUID.test(id) ? id : "";
}

/** The title without a leading "Proposal: " (or other kind), since the kind is shown next to it. */
export function shortTitle(item: Pick<QueueItem, "kind" | "title">): string {
  const prefix = `${kindLabel(item.kind)}: `;
  const rest = item.title.startsWith(prefix) ? item.title.slice(prefix.length).trim() : "";
  return rest || item.title;
}

/** The why's first line, for the one-line overview. */
export function summaryLine(why: string): string {
  return why.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
}

/**
 * A proposal's why ends with its goal and done-when lines (crew-server's propose_task).
 * When the page shows the task's contract under it, those are left out of the why.
 */
export function whyText(why: string, contractShown: boolean): string {
  if (!contractShown) return why;
  const at = why.lastIndexOf("\n\nGoal: ");
  return at > 0 ? why.slice(0, at).trim() : why;
}

/** none: the note isn't asked for (it wouldn't reach anyone). required: send back needs one. */
export type NoteNeed = "none" | "optional" | "required";
export interface Answer {
  decision: Decision;
  label: string;
  hint: string;
  note: NoteNeed;
  /** Words this answer sends as the note, before the owner's own (an agent's option). */
  noteText?: string;
  /** What the note starts with when this answer is picked, for the owner to keep or change (9g). */
  prefill?: string;
}

/**
 * The question an item asks the owner, and its answers in order, like Claude Code's options.
 * The hints say only what crew-server really does with each answer (flow.ts, access.ts): a
 * note is asked for only where it reaches the agent, or where a send-back needs a reason.
 */
/** A Stuck item the watchdog raised after 45 minutes without progress (crew-server watchdog/stuck.ts). */
export const isWatchdogStuck = (item: { kind: string; sourceId?: string | null }): boolean => item.kind === "stuck" && (item.sourceId ?? "").startsWith("watchdog:stuck:");

export function questionFor(item: { kind: string; sourceId?: string | null; taskId?: string | null; why?: string }, who: string | null): { question: string; options: Answer[] } {
  const name = who ?? "the agent";
  const Name = who ?? "The agent";
  const recorded = "Only records your answer. Nothing starts or changes.";
  const sendBack = (hint: string, label = "No, send it back with a note"): Answer => ({ decision: "send_back", label, hint, note: "required" });
  const drop = (hint: string, note: NoteNeed = "none"): Answer => ({ decision: "drop", label: "Drop it", hint, note });
  // The watchdog paused a Weemuu after 45 minutes without progress: Resume or Stop.
  if (isWatchdogStuck(item)) {
    return {
      question: `Resume ${name}?`,
      options: [
        { decision: "approve", label: "Resume", hint: `${Name} carries on where it stopped, within this month's limits. It still starts only work you approved.`, note: "none" },
        { decision: "drop", label: "Stop", hint: `This run ends and ${name} stays paused. Nothing it did is lost.`, note: "none" },
      ],
    };
  }
  switch (item.kind) {
    case "proposal":
      // Only proposals made with propose_task have a task that an answer moves. One the
      // watchdog raised (an agent made a task itself) is a record: that task stays cancelled.
      if (!item.sourceId?.startsWith("propose_task:")) {
        return {
          question: `Was it right for ${name} to make this task?`,
          options: [
            { decision: "approve", label: "Yes, approve it", hint: `${recorded} The task stays cancelled and ${name} stays paused.`, note: "none" },
            sendBack(`${recorded} Your reason is kept with the item.`),
            drop("Takes it off your list. The task stays cancelled."),
          ],
        };
      }
      return {
        question: `Should ${name} do this?`,
        options: [
          { decision: "approve", label: "Yes, approve it", hint: "The task starts, within its limits.", note: "none" },
          sendBack(`The proposal closes with your note. ${Name} can propose it again with changes.`),
          drop(`Nobody works on it. Your note, if any, goes to ${name}.`, "optional"),
        ],
      };
    case "result_to_review":
      return {
        question: "Is this done?",
        options: [
          { decision: "approve", label: "Yes, accept as done", hint: "The task is done, if every done-when line is ticked and there is proof.", note: "none" },
          sendBack(`${Name} works on it again with your note. After 2 send-backs the task stops and comes back to you.`, "No, send it back with what's missing"),
          drop("The task stops. Nobody works on it.", "optional"),
        ],
      };
    case "access":
      return {
        question: `Give ${name} this access?`,
        options: [
          { decision: "approve", label: "Yes, grant access", hint: "Only what's asked for, for the time asked.", note: "none" },
          sendBack("No access is given. Your reason is kept with the request."),
          drop("No access is given."),
        ],
      };
    case "always_ask":
      // A value the keeper didn't know for the design library: the answer goes in as written (spaces.ts).
      if (item.sourceId?.startsWith("library_ask:")) {
        return {
          question: "What should it say?",
          options: [
            { decision: "approve", label: "Answer", hint: "It goes into the design library as you write it.", note: "required" },
            { decision: "drop", label: "Leave it out", hint: `The library leaves this value out, and ${name} doesn't ask again.`, note: "none" },
          ],
        };
      }
      // ask_owner on the agent's working task pauses the task until this answer (flow.ts).
      if (item.sourceId?.startsWith("ask_owner:") && item.taskId) {
        const paused = `If ${name}'s task is paused for this question, it goes back to ${name} with your answer`;
        return {
          question: `Answer ${name}'s question?`,
          options: [
            { decision: "approve", label: "Yes", hint: `${paused}: yes, and your note if you add one.`, note: "optional" },
            { decision: "send_back", label: "No", hint: `${paused}: no, and your note if you add one.`, note: "optional" },
            drop(`If ${name}'s task is paused for this question, the task stops. Nobody works on it.`),
          ],
        };
      }
      return {
        question: "Is this OK?",
        options: [
          { decision: "approve", label: actionsFor(item.kind).approve, hint: recorded, note: "none" },
          sendBack(`${recorded} Your reason is kept with the item.`),
          drop("Takes it off your list."),
        ],
      };
    case "stuck":
      // Stopped by the owner's own send-backs (9g): one more round, past the limit, with the note.
      if (isRoundsStuck(item)) {
        return {
          question: `Give ${name} another round?`,
          options: [
            { decision: "approve", label: ANOTHER_ROUND, hint: `${Name} gets your note again, with what any teammate you named said. One more send-back stops it again.`, note: "optional" },
            drop("The task stops. Nobody works on it.", "optional"),
          ],
        };
      }
      return {
        question: `Let ${name} try once more?`,
        options: [
          { decision: "approve", label: "Yes, let it try once more", hint: "One more send-back or failure stops the task again. Your note goes along.", note: "optional" },
          drop("The task stops. Nobody works on it.", "optional"),
        ],
      };
    default:
      return {
        question: "Is this OK?",
        options: [
          { decision: "approve", label: actionsFor(item.kind).approve, hint: recorded, note: "none" },
          sendBack(`${recorded} Your reason is kept with the item.`),
          drop("Takes it off your list."),
        ],
      };
  }
}

const DECIDED: Record<Exclude<QueueStatus, "waiting">, string> = { approved: "Approved", sent_back: "Sent back", dropped: "Dropped" };

/** What was decided on an item that isn't waiting any more; null while it waits. */
export function decidedText(item: Pick<QueueItem, "status" | "decidedAt" | "note">, timeZone?: string): string | null {
  if (item.status === "waiting") return null;
  const when = item.decidedAt ? ` on ${whenText(item.decidedAt, timeZone)}` : "";
  return `${DECIDED[item.status]}${when}.${item.note ? ` Your note: ${item.note}` : ""}`;
}

/** The waiting item to show after this one: the next in the list, then from the top. */
/**
 * What comes after answering `item`: the Stuck item its own send-back just raised ("Give it
 * another round", 9g), else the next ask in the list.
 */
export function nextAfter<T extends { id: string; kind: string; taskId?: string | null; sourceId?: string | null; why?: string }>(items: T[], item: { id: string; taskId?: string | null }): T | null {
  return items.find((i) => i.id !== item.id && !!item.taskId && i.taskId === item.taskId && isRoundsStuck(i)) ?? nextItem(items, item.id);
}

export function nextItem<T extends { id: string }>(items: T[], id: string): T | null {
  const others = items.filter((i) => i.id !== id);
  if (others.length === 0) return null;
  const at = items.findIndex((i) => i.id === id);
  return items.slice(at + 1).find((i) => i.id !== id) ?? others[0]!;
}

/** Why one item couldn't load. */
export function itemError(status: number, body: unknown): { text: string; signIn: boolean } {
  if (status === 404) return { text: "This item isn't in the queue. The link may be wrong.", signIn: false };
  return loadError(status, body);
}

/** The answer Crew recommends, and why; decision null when it is a real call for the owner. */
export interface Advice {
  decision: Decision | null;
  text: string;
}

/**
 * What our process says to answer. Items Crew raised after it already acted (watchdog,
 * approval gate, budgets) are records: no answer changes anything, so dropping clears them.
 * A result can only be accepted with every done-when line ticked and proof (flow.ts).
 * Proposals, access and stuck tasks are the owner's own call.
 */
export function adviceFor(item: { kind: string; sourceId?: string | null; why?: string }, task: { doneWhen: { ticked: boolean }[]; proof: string | null } | null): Advice {
  const source = item.sourceId ?? "";
  if (source.startsWith("budget:") || item.kind === "budget_warning") {
    return { decision: "drop", text: "This is a heads-up about the monthly limits; answering changes nothing. Drop it once you've read it." };
  }
  if (isWatchdogStuck(item)) {
    return { decision: null, text: "Your call. Resume if the work looks on track and just slow; Stop if it looks lost. Look at what it was on first." };
  }
  if (source.startsWith("watchdog:") || source.startsWith("gate:")) {
    return { decision: "drop", text: "Weemuu already stopped this, so there is nothing left to decide. Drop it to clear your list. If you didn't expect it, look at the agent in Team." };
  }
  switch (item.kind) {
    case "result_to_review":
      if (!task) return { decision: null, text: "Your call. Check the result the way its report says." };
      if (task.proof && task.doneWhen.every((l) => l.ticked)) {
        return { decision: "approve", text: "Every done-when line is ticked and there is proof. Check it the way the report says, then accept it." };
      }
      return { decision: "send_back", text: "Not every done-when line is met yet, or there is no proof, so it can't be accepted as done. Send it back saying what's missing." };
    case "proposal":
      return { decision: null, text: "Your call. Approve if the goal and done-when lines are what you want built; if not, send it back saying what to change." };
    case "plan":
      return { decision: null, text: "Your call. Approve if the steps, who does them and the cost limit are right; if not, send it back saying what to change." };
    case "access":
      return { decision: null, text: "Your call. Grant it only if the task needs it, and only for as long as it needs it." };
    case "stuck":
      if (isRoundsStuck(item)) return { decision: null, text: "Your call. You sent it back as many times as the limit allows. Give it another round if your note says what's still missing; drop it if not." };
      return { decision: null, text: "Your call. Let it try once more if the last reason looks fixable; drop it if not." };
    default:
      return { decision: null, text: "Your call." };
  }
}
