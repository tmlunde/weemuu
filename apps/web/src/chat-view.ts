// Chat (part 5): one page, chat.html, for every thread. Pure: the
// shapes crew-server's lean/chats.ts answers (types mirror it, not imported), the Chats pane's
// sections and filters, the words on rows, folds and ask cards, the ⌘K switcher's results, the
// collapsed rail's faces and where ?thread= / ?agent= / ?project= / ?task= opens. Tested in
// chat-view.test.ts; chat.ts and chat-pane.ts put it on the page.
import type { BoardCard } from "./board-view.ts";
import type { AgentMode } from "./team-view.ts";
import { isItem, type Item } from "./item-card-view.ts";

export type Face = { colour: string; ears: string } | null;
export interface Who {
  id: string;
  name: string;
  role: string;
  face: Face;
}
export interface ThreadRow {
  id: string;
  title: string;
  project: { id: string; name: string } | null;
  task: string | null;
  members: Who[];
  peer: { from: Who; to: Who } | null;
  pinned: boolean;
  closed: boolean;
  needsYou: string | null;
  unread: boolean;
  working: { id: string; name: string; doing: string | null } | null;
  last: { who: string; text: string; at: string } | null;
  at: string;
  /** A coffee chat (coffee C3), kept or not, rested or not; absent from an older server. */
  kind?: "work" | "coffee";
  kept?: boolean;
  rested?: boolean;
}
export interface Pane {
  threads: ThreadRow[];
  agents: (Who & { mode: AgentMode; paused: boolean })[];
  projects: { id: string; name: string; leadId: string | null }[];
  tasks: { ref: string; projectId: string | null; threads: number; done: boolean }[];
  leadId: string | null;
}
export type StopKind = "signed_out" | "team_signed_out" | "not_installed" | "team_not_installed" | "usage_limit" | "paused" | "stuck" | "looping" | "failed";
export interface ToolFold {
  calls: number;
  seconds: number;
  what: string;
  /** The run's trail (run-trail-view.ts); checked item by item where it is drawn. */
  items: unknown[];
}
export interface Ask {
  chatId: string;
  from: Who;
  to: Who;
  status: "working" | "answered" | "no_answer";
  messages: number;
}
/** A person in a thread (the owner, a member or an admin); `you`: it is whoever reads. */
export interface Person {
  id: string | null;
  name: string;
  you: boolean;
}
export interface Message {
  id: string;
  /** "owner": the owner's line (and every person's from before 110); "member": a member's or admin's. */
  author: "owner" | "member" | "agent" | "weemuu";
  agent: Who | null;
  /** Who wrote an owner or member line (crew-server lean/chats.ts); absent from an older server. */
  person?: Person | null;
  /** "note": Weemuu's own quiet line ("Olli started fresh (sandbox switched)"). */
  /** "reaction": a face as a turn, no words (coffee C3); "pass": a Weemuu let the moment go. */
  kind: "text" | "ask" | "stop" | "note" | "board" | "reaction" | "pass";
  text: string;
  stop: StopKind | null;
  at: string;
  tools: ToolFold | null;
  ask: Ask | null;
  /** A board's card (kind "board"; board-view.ts); absent from an older server. */
  board?: BoardCard | null;
  /** The files a person sent with it (attach-view.ts attachmentsOf checks them); absent from most. */
  attachments?: unknown;
  /** How a Weemuu's reply is said (crew-server 139): chat-sound-view.ts checks it. Absent from most. */
  voice?: unknown;
}
export interface Thread {
  thread: ThreadRow & { mode: AgentMode | null; agentMode: AgentMode; readOnly: boolean; parent: { id: string; title: string } | null };
  messages: Message[];
  replying: { id: string; name: string } | null;
  /** The run open in the thread now, from the run table (lean); a task's record follows it. */
  running?: { id: string; name: string } | null;
  waiting: { id: string; kind: string; title: string }[];
  /** Its asks as cards (part 6, lean/items.ts ItemView). */
  items: Item[];
  siblings: ThreadRow[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";
const isWho = (v: unknown): v is Who => isObj(v) && isStr(v.id) && isStr(v.name) && isStr(v.role);
export const isRow = (v: unknown): v is ThreadRow =>
  isObj(v) && isStr(v.id) && isStr(v.title) && Array.isArray(v.members) && v.members.every(isWho) && typeof v.pinned === "boolean" && typeof v.closed === "boolean" && isStr(v.at) && (v.peer === null || (isObj(v.peer) && isWho(v.peer.from) && isWho(v.peer.to)));
export const isPane = (v: unknown): v is Pane => isObj(v) && Array.isArray(v.threads) && v.threads.every(isRow) && Array.isArray(v.agents) && v.agents.every(isWho) && Array.isArray(v.projects) && Array.isArray(v.tasks);
const isPerson = (v: unknown): v is Person => isObj(v) && (v.id === null || isStr(v.id)) && isStr(v.name) && typeof v.you === "boolean";
const isMessage = (v: unknown): v is Message =>
  isObj(v) && isStr(v.id) && isStr(v.text) && isStr(v.at) && (v.author === "owner" || v.author === "member" || v.author === "agent" || v.author === "weemuu") && (v.agent === null || isWho(v.agent)) && (v.person === undefined || v.person === null || isPerson(v.person));

/** A person's line: whose it is, as whoever reads sees it. "You" for their own; else the name. */
export function personLine(m: Message): { mine: boolean; name: string; initials: string; owner: boolean } | null {
  if (m.author !== "owner" && m.author !== "member") return null;
  const p = m.person ?? null;
  // An older server sends no person: an owner line is the reader's (only the owner read threads then).
  const mine = p ? p.you : m.author === "owner";
  const name = p?.name ?? "You";
  return { mine, name: mine ? "You" : name, initials: initialsOf(name), owner: m.author === "owner" };
}

/** The two-letter mark for a person without a face: "Ada Owner" → "TL" (as members-view.ts). */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const two = parts.length > 1 ? parts[0]![0]! + parts.at(-1)![0]! : (parts[0] ?? "?").slice(0, 2);
  return two.toUpperCase();
}

/**
 * The thread's controls for whoever reads: whoever sees a thread renames it, pins
 * it for themself and adds a Weemuu; its mode and the Weemuu's Now panel are the owner's.
 */
export function threadControls(role: "owner" | "admin" | "member"): { rename: boolean; pin: boolean; add: boolean; mode: boolean; now: boolean } {
  const owner = role === "owner";
  return { rename: true, pin: true, add: true, mode: owner, now: owner };
}
export const isThread = (v: unknown): v is Thread => isObj(v) && isRow(v.thread) && Array.isArray(v.messages) && v.messages.every(isMessage) && Array.isArray(v.siblings) && Array.isArray(v.waiting) && Array.isArray(v.items) && v.items.every(isItem);
export const isPosted = (v: unknown): v is { message: Message } => isObj(v) && isMessage(v.message);
export const isCreated = (v: unknown): v is { thread: ThreadRow; message: Message | null } => isObj(v) && isRow(v.thread);

// The pane ------------------------------------------------------------------------------------

export type Filter = "all" | "weemuus" | "projects" | "tasks" | "between";
export const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "weemuus", label: "Weemuus" },
  { id: "projects", label: "Projects" },
  { id: "tasks", label: "Tasks" },
  { id: "between", label: "Between Weemuus" },
];

export function passes(t: ThreadRow, f: Filter): boolean {
  if (f === "between") return !!t.peer;
  if (f === "tasks") return !!t.task && !t.peer;
  if (f === "projects") return !!t.project && !t.task && !t.peer;
  if (f === "weemuus") return !t.project && !t.task && !t.peer;
  return true;
}

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
/** Search: the title, the last line, who is in it, its project and task. Done threads too. */
export function matches(t: ThreadRow, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  const hay = fold([t.title, t.last?.text ?? "", t.task ?? "", t.project?.name ?? "", ...t.members.map((m) => m.name)].join(" "));
  return q.split(/\s+/).every((w) => hay.includes(w));
}

export interface Sections {
  needs: ThreadRow[];
  pinned: ThreadRow[];
  recent: ThreadRow[];
  /** Only while searching: threads of done tasks that match. */
  done: ThreadRow[];
}

/** Needs you first, then Pinned, then Recent. A done task's threads leave Recent; search finds them. */
export function sections(threads: ThreadRow[], f: Filter, query = ""): Sections {
  const shown = threads.filter((t) => passes(t, f) && matches(t, query));
  const open = shown.filter((t) => !t.closed);
  const needs = open.filter((t) => t.needsYou);
  const pinned = open.filter((t) => !t.needsYou && t.pinned);
  const recent = open.filter((t) => !t.needsYou && !t.pinned);
  return { needs, pinned, recent, done: query.trim() ? shown.filter((t) => t.closed) : [] };
}

/** The context chip: "Photon Scan › PHO-41", "Photon Scan", "PHO-41", or null for a Weemuu's own. */
export function contextParts(t: { project: { name: string } | null; task: string | null }): { project: string | null; task: string | null } | null {
  if (!t.project && !t.task) return null;
  return { project: t.project?.name ?? null, task: t.task };
}
export const contextText = (t: { project: { name: string } | null; task: string | null }) => {
  const c = contextParts(t);
  return c ? [c.project, c.task].filter(Boolean).join(" › ") : "";
};

/** "Olli", "Duuni, Kooti", or for a Weemuu↔Weemuu thread "Olli → Duuni". */
export const withText = (t: Pick<ThreadRow, "members" | "peer">) => (t.peer ? `${t.peer.from.name} → ${t.peer.to.name}` : t.members.map((m) => m.name).join(", "));

/** The row's last line: what waits for you, what someone does now, or the last thing said. */
export function previewOf(t: ThreadRow): { text: string; tone: "needs" | "working" | "plain" } {
  if (t.needsYou && !t.closed) return { text: t.needsYou, tone: "needs" };
  if (t.working) return { text: `${t.working.name} is ${t.working.doing ?? "writing"}`, tone: "working" };
  if (!t.last) return { text: "No messages yet", tone: "plain" };
  return { text: t.last.who === "You" ? `You: ${t.last.text}` : t.members.length > 1 || t.peer ? `${t.last.who}: ${t.last.text}` : t.last.text, tone: "plain" };
}

/** The collapsed rail: the 4 most recent open threads, with a working or needs-you dot. */
export function railFaces(threads: ThreadRow[], n = 4): { id: string; title: string; who: Who[]; dot: "needs" | "working" | null; line: string }[] {
  return threads
    .filter((t) => !t.closed)
    .slice(0, n)
    .map((t) => ({ id: t.id, title: t.title, who: t.peer ? [t.peer.from, t.peer.to] : t.members.slice(0, 2), dot: t.needsYou ? "needs" : t.working ? "working" : null, line: [contextText(t), withText(t), t.working ? "working" : t.needsYou ? "needs you" : ""].filter(Boolean).join(" · ") }));
}

// The thread ----------------------------------------------------------------------------------

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** "41 s", "1 min 12 s". */
export function secondsText(s: number): string {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}
/** The fold's line, like Claude Code's: "Looked at photon02 · 5 tool calls · 41 s". */
export const foldText = (t: ToolFold) => `${t.what} · ${plural(t.calls, "tool call")} · ${secondsText(t.seconds)}`;

/** An ask card's words: "Olli asked Duuni", and "Answered · 2 messages", "Duuni is working", "No answer". */
export function askWords(a: Ask): { title: string; state: string } {
  return {
    title: `${a.from.name} asked ${a.to.name}`,
    state: a.status === "answered" ? `Answered · ${plural(a.messages, "message")}` : a.status === "working" ? `${a.to.name} is working` : "No answer",
  };
}

/** "2 more on PHO-41". */
export const moreText = (n: number, task: string) => `${n} more on ${task}`;

/** The thread's mode, or each Weemuu's own when it has none. */
export const modeOf = (t: Thread["thread"]): AgentMode => t.mode ?? t.agentMode;

// Where the page opens ------------------------------------------------------------------------

export interface Draft {
  members: string[];
  projectId: string | null;
  task: string | null;
}
export type Start = { thread: string } | { draft: Draft } | { none: true };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TASK = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$/;

/**
 * ?thread= opens it. ?agent=, ?project=, ?task= open the newest open thread in exactly that
 * context, else start one there (with the project's lead, or the team's). &new=1 always starts
 * one. Nothing: the newest open thread, or none.
 */
export function startOf(search: string, pane: Pane): Start {
  const q = new URLSearchParams(search);
  const id = q.get("thread");
  if (id && UUID.test(id)) return { thread: id };
  const agent = q.get("agent");
  const project = q.get("project");
  const taskRaw = q.get("task");
  const task = taskRaw && TASK.test(taskRaw) ? taskRaw : null;
  const fresh = q.get("new") === "1";
  const open = pane.threads.filter((t) => !t.closed && !t.peer);
  const live = (x: string | null) => (x && pane.agents.some((a) => a.id === x) ? x : null);
  if (agent && live(agent)) {
    const t = open.find((x) => !x.project && !x.task && x.members.length === 1 && x.members[0]!.id === agent);
    return t && !fresh ? { thread: t.id } : { draft: { members: [agent], projectId: null, task: null } };
  }
  if (task) {
    const t = open.find((x) => x.task === task);
    const p = pane.tasks.find((x) => x.ref === task)?.projectId ?? (project && pane.projects.some((x) => x.id === project) ? project : null);
    const lead = live(pane.projects.find((x) => x.id === p)?.leadId ?? null) ?? live(pane.leadId);
    return t && !fresh ? { thread: t.id } : { draft: { members: lead ? [lead] : [], projectId: p, task } };
  }
  if (project && pane.projects.some((x) => x.id === project)) {
    const t = open.find((x) => x.project?.id === project && !x.task);
    const lead = live(pane.projects.find((x) => x.id === project)?.leadId ?? null) ?? live(pane.leadId);
    return t && !fresh ? { thread: t.id } : { draft: { members: lead ? [lead] : [], projectId: project, task: null } };
  }
  if (fresh) return { draft: { members: live(pane.leadId) ? [pane.leadId!] : [], projectId: null, task: null } };
  const newest = open[0];
  return newest ? { thread: newest.id } : { none: true };
}

export const threadHref = (id: string) => `/chat.html?thread=${encodeURIComponent(id)}`;

// ⌘K ------------------------------------------------------------------------------------------

export type Hit =
  | { kind: "thread"; row: ThreadRow; href: string }
  | { kind: "weemuu"; who: Who; href: string; draft: Draft }
  | { kind: "project"; id: string; name: string; href: string; draft: Draft }
  | { kind: "task"; ref: string; project: string | null; threads: number; href: string; draft: Draft };

/** The switcher over threads, Weemuus, projects and tasks; ⌘↵ starts a conversation about a hit. */
export function switcherHits(p: Pane, query: string, max = 6): { label: string; hits: Hit[] }[] {
  const q = fold(query.trim());
  const has = (s: string) => !q || fold(s).includes(q);
  const lead = (projectId: string | null) => p.projects.find((x) => x.id === projectId)?.leadId ?? p.leadId;
  const threads = p.threads.filter((t) => matches(t, query) && (q || !t.closed)).slice(0, max).map((row): Hit => ({ kind: "thread", row, href: threadHref(row.id) }));
  const weemuus = p.agents.filter((a) => has(a.name) || has(a.role)).slice(0, max).map((who): Hit => ({ kind: "weemuu", who, href: `/chat.html?agent=${encodeURIComponent(who.id)}`, draft: { members: [who.id], projectId: null, task: null } }));
  const projects = p.projects.filter((x) => has(x.name)).slice(0, max).map((x): Hit => {
    const l = lead(x.id);
    return { kind: "project", id: x.id, name: x.name, href: `/chat.html?project=${encodeURIComponent(x.id)}`, draft: { members: l ? [l] : [], projectId: x.id, task: null } };
  });
  const tasks = p.tasks.filter((t) => has(t.ref) || has(p.projects.find((x) => x.id === t.projectId)?.name ?? "")).slice(0, max).map((t): Hit => {
    const l = lead(t.projectId);
    return { kind: "task", ref: t.ref, project: p.projects.find((x) => x.id === t.projectId)?.name ?? null, threads: t.threads, href: `/chat.html?task=${encodeURIComponent(t.ref)}`, draft: { members: l ? [l] : [], projectId: t.projectId, task: t.ref } };
  });
  return [
    { label: "Conversations", hits: threads },
    { label: "Weemuus", hits: weemuus },
    { label: "Projects", hits: projects },
    { label: "Tasks", hits: tasks },
  ].filter((g) => g.hits.length);
}

// Keys and the collapse ------------------------------------------------------------------------

export const COLLAPSE_KEY = "weemuu.chat.collapsed";
/** `[` (not while typing) or ⌘\ / Ctrl+\ (also while typing) folds the Chats pane. */
export function isCollapseKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; typing: boolean }): boolean {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key === "\\") return true;
  return e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.typing;
}
export const parseCollapsed = (v: string | null) => v === "1";

/**
 * The stop line's link: sign in again in Setup when Claude is signed out, sign the team in when its
 * own sign-in ran out, or set Claude up when Claude Code isn't installed (for Weemuu's user or the team's).
 */
export const stopAction = (k: StopKind | null): { label: string; href: string } | null =>
  k === "signed_out"
    ? { label: "Sign in again", href: "/setup.html#claude" }
    : k === "team_signed_out"
      ? { label: "Sign in for the team", href: "/setup.html#claude" }
      : k === "not_installed" || k === "team_not_installed"
        ? { label: "Set up Claude", href: "/setup.html#claude" }
        : null;

// A project's Conversations (the project page's old Chat tab) ----------------------------------

export type ProjectFilter = "all" | "needs" | "between";
/** About the project first, then one group per task (newest first); done tasks' threads last. */
export function projectGroups(threads: ThreadRow[], projectId: string, f: ProjectFilter = "all"): { task: string | null; done: boolean; rows: ThreadRow[] }[] {
  const mine = threads.filter((t) => t.project?.id === projectId && (f === "all" || (f === "needs" ? !!t.needsYou && !t.closed : !!t.peer)));
  const out: { task: string | null; done: boolean; rows: ThreadRow[] }[] = [];
  const about = mine.filter((t) => !t.task);
  if (about.length) out.push({ task: null, done: false, rows: about });
  const tasks: string[] = [];
  for (const t of mine) if (t.task && !tasks.includes(t.task)) tasks.push(t.task);
  const groups = tasks.map((task) => {
    const rows = mine.filter((t) => t.task === task);
    return { task, done: rows.every((t) => t.closed), rows };
  });
  return [...out, ...groups.filter((g) => !g.done), ...groups.filter((g) => g.done)];
}

/**
 * A send that starts with a picked Weemuu who isn't in the conversation (and the owner didn't
 * take "joins and answers" away): that Weemuu's id, to add before the message goes, so they
 * answer it (the server's addressee). Else null: other names in the text are links only.
 */
export function joinerOf(p: { names: { start: number; id: string }[]; to?: "host" }, members: readonly string[]): string | null {
  if (p.to) return null;
  const first = p.names.find((n) => n.start === 0);
  if (!first?.id.startsWith("weemuu:")) return null;
  const id = first.id.slice("weemuu:".length);
  return members.includes(id) ? null : id;
}

/** The "who answers" line for a Weemuu picked at the start: one already in the conversation answers; anyone else joins first. */
export const whoAnswersText = (name: string, inIt: boolean) => (inIt ? `${name} answers this one` : `${name} joins and answers this one`);

/** A coffee chat's face line (C3): "Duuni looks surprised", "Nuvi nods", "Kooti boings: happy", "Nuvi passes, and sips". */
export function faceWords(m: Pick<Message, "kind" | "text" | "agent">): string | null {
  const who = m.agent?.name ?? "Someone";
  if (m.kind === "pass") return `${who} passes, and sips`;
  if (m.kind !== "reaction") return null;
  return m.text === "surprised" ? `${who} looks surprised` : m.text === "nod" ? `${who} nods` : `${who} boings: happy`;
}

/** The face state a coffee face line shows. */
export const faceState = (m: Pick<Message, "kind" | "text">): "surprised" | "happy" | "idle" => (m.kind === "reaction" ? (m.text === "surprised" ? "surprised" : "happy") : "idle");

export const JUST_CHATTING = "Just chatting. It fades tomorrow.";

/**
 * Keep it? on a coffee chat (C3): after its first reply to the owner, until the owner kept it or
 * said just chatting. The words of each choice.
 */
export function keepBox(t: Pick<Thread, "thread" | "messages">): { show: boolean; ask: string; task: string; note: string; chat: string } | null {
  if (t.thread.kind !== "coffee") return null;
  const first = t.thread.members[0]?.name ?? "them";
  const owner = t.messages.findIndex((m) => m.author === "owner" && m.kind === "text");
  const answered = owner >= 0 && t.messages.slice(owner + 1).some((m) => m.author === "agent" && m.kind === "text");
  const done = !!t.thread.kept || t.messages.some((m) => m.kind === "note" && m.text === JUST_CHATTING);
  return { show: answered && !done, ask: "Anything worth keeping here?", task: t.thread.members.length === 1 ? `Make it a task for ${first}` : "Make it a task", note: "Keep as a note", chat: "Just chatting" };
}

/** What a coffee chat's header says under its title. */
export const coffeeSub = (t: Pick<ThreadRow, "kind" | "kept">): string | null => (t.kind !== "coffee" ? null : t.kept ? "Kept" : "Gone tomorrow unless you keep it");

/** What "Make it a task" puts in the composer: the owner names the project with @. */
export const TASK_START = "Make this a task in @";

// ---- A handoff in a task's thread (docs/plans/process.md; board Handoff): Weemuu's note line
// "EAR-1: Brief → Design, Nuvi has it. "…"" drawn as a card, the baton passing from one face to the
// next, with where the new holder is: working now (See their work), done (See what they made).

export interface Handoff {
  ref: string;
  /** The step it left; null when it was given (the first holder, or a holder at the same step). */
  from: string | null;
  to: string;
  holder: string;
  note: string | null;
}

const HANDOFF = /^([A-Z][A-Z0-9]{1,5}-\d{1,6}(?:\.\d{1,2})?): (?:([A-Z][a-z]+) → )?([A-Z][a-z]+), (.{1,100}?) has it(?:\. "([\s\S]*)")?$/;
const STEP_WORDS = ["Brief", "Design", "Plan", "Build", "Verify", "Ship"];

/** A Weemuu note that is a handoff, read back; null for any other note. */
export function handoffOf(m: Pick<Message, "author" | "kind" | "text">): Handoff | null {
  if (m.author !== "weemuu" || m.kind !== "note") return null;
  const x = HANDOFF.exec(m.text.trim());
  if (!x || !STEP_WORDS.includes(x[3]!) || (x[2] && !STEP_WORDS.includes(x[2]))) return null;
  return { ref: x[1]!, from: x[2] ?? null, to: x[3]!, holder: x[4]!, note: x[5] ?? null };
}

const DOING_AT: Record<string, string> = { Brief: "writing the brief", Design: "designing", Plan: "planning", Build: "building", Verify: "trying to break it", Ship: "looking it over" };

/** Who handed it over: the holder of the handoff before it in the thread, for the same task. */
export function giverOf(messages: readonly Message[], i: number): string | null {
  const h = handoffOf(messages[i]!);
  if (!h) return null;
  for (let j = i - 1; j >= 0; j--) {
    const p = handoffOf(messages[j]!);
    if (p && p.ref === h.ref) return p.holder === h.holder ? null : p.holder;
  }
  return null;
}

/**
 * Where the new holder is with it now: working (the live reply is theirs), done (their first word or
 * board after the handoff), about to start (the latest handoff, nothing yet), or nothing to say.
 */
export function handoffStatus(t: Pick<Thread, "messages" | "replying">, i: number): { text: string; link: { label: string; to: "live" | string } | null } | null {
  const h = handoffOf(t.messages[i]!);
  if (!h) return null;
  const later = t.messages.slice(i + 1);
  const next = later.findIndex((m) => handoffOf(m)?.ref === h.ref);
  const mine = (next < 0 ? later : later.slice(0, next)).filter((m) => m.author === "agent" && m.agent?.name === h.holder && (m.kind === "text" || m.kind === "board"));
  const made = mine.find((m) => m.kind === "board") ?? mine.at(-1);
  if (t.replying?.name === h.holder && next < 0) return { text: `${h.holder} is ${DOING_AT[h.to] ?? "on it"} now`, link: { label: `See ${h.holder} work`, to: "live" } };
  if (made) return { text: `${h.holder} ${made.kind === "board" ? "made a board" : "answered"}`, link: { label: `See what ${h.holder} made`, to: made.id } };
  if (next < 0) return { text: `${h.holder} starts in a moment`, link: null };
  return null;
}
