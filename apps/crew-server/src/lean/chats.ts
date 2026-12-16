// Part 5, Chat (chat.html; lean spec §2, §4.2) over lean.chat, chat_member and message: the one
// thread service. Every thread is the same kind of row: a Weemuu's own, a project's or a
// task's, with one or more Weemuus, and Weemuu↔Weemuu threads (ask_agent) too. Rules:
//   - Posting starts runClaude for one member (the one named first, else the first) in the
//     thread's mode (null: the agent's own), with its own claude session per thread. Its first
//     turn reads the context: the project, the task, the other threads on the task and what
//     was said before it joined (chat-reply.ts promptFor).
//   - The reply streams through chat/live.ts (GET /api/chats/:id/live, SSE, as before), and is
//     stored when the run ends, with its tool calls folded. A run with no reply leaves one stop
//     line (signed out, the usage limit, paused, failed): chat-reply.ts stopOf, for every thread.
//   - One reply at a time per thread. A closed thread (its task is done) and a Weemuu↔Weemuu
//     thread are read-only for the owner.
//   - The thread's asks (lean/items.ts) come with it as cards: an Allow for this task, a plan
//     OK, a question. resume(): after the owner answers one, the Weemuu that asked goes on in
//     its own session (--resume), told the answer, once the thread's reply in flight is done.
//   - ask(): a running Weemuu asks a teammate. A child thread (parent_chat_id, peer_agent_id)
//     holds the question and the answer; the asking thread gets an ask card. Two levels deep at
//     most, never back to a Weemuu already in the chain, and within a time limit.
//   - A coffee thread (chat.kind 'coffee'; docs/plans/coffee.md C3) is the same thread, set apart in
//     a few places: its runs are kind coffee on the coffee model with only propose_task (no
//     built-ins), its replies are cut at 280 characters, the one named answers else the one who has
//     spoken least, a listener's face is a turn (a reaction, no run), a second voice may chime in or
//     pass once a chat, and after four exchanges it rests. Unkept, it fades a day after its last
//     word and is deleted after 7 (sweepCoffee). It never has a task, so no work run reads it.
import { spokenSentences, type SpokenSentence } from "@workforce/shared/spoken";
import { bobSays, isBob } from "./bob.ts";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import type { Live } from "../chat/live.ts";
import { roleById } from "../roles.ts";
import { isAgentMode, type AgentMode } from "../runs/mode.ts";
import type { RunProfile } from "../runs/args.ts";
import { ATTACHMENTS_TOKEN, type RunResult, type RunSpec } from "../runs/runner.ts";
import { RunError, type RunStore } from "../runs/store.ts";
import { TrailBuilder } from "./trail.ts";
import { scopeWords, type ItemView, type LeanItems } from "./items.ts";
import { commandAskOf } from "./command-asks.ts";
import { OWNER, projectWhere, threadWhere, type Who as Viewer } from "./who-may.ts";
import { cutLine } from "./coffee.ts";
import { attachmentsNote, ChatFileError, type Attachment, type ChatFiles } from "./chat-files.ts";
import { chatSystem, doingOf, promptFor, replyOf, STOP_WORDS, stopOf, stopWords, titleFrom, type ClaudeUsers, type StopKind, type ToolFold, addressee, namedIn, TURNS_EACH, yourTurn } from "./chat-reply.ts";

export const MAX_MESSAGE = 8000;
export const MAX_TITLE = 120;
export const MAX_MEMBERS = 6;
/** Weemuu↔Weemuu threads: an owner thread is level 0, an ask from it 1, an ask from that 2. */
export const MAX_ASK_DEPTH = 2;
export const ASK_TIMEOUT_MS = 5 * 60_000;
const LIST_LIMIT = 300;
const TASK_REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Tools a thread's run reads with, when its project is readable and cloned. */
const READ_TOOLS = ["Read", "Glob", "Grep"];
/** Turns that may fail to start for one answer before Weemuu gives it up (resume). */
export const MAX_RESUME_TRIES = 6;
/** How many times in a row a cut-off task run goes on by itself before the owner is asked (goOnByItself). */
export const AUTO_GO_ON = 2;
/** The words in the thread's note that mark a go on by itself; counted to keep to AUTO_GO_ON. */
export const GO_ON_MARK = "sent it on by itself";
/** Why a run was cut off where going on helps: its time limit or the output cap (runs/runner.ts); else null. */
export function cutOff(exitReason: string): string | null {
  if (exitReason.startsWith("stopped: it ran past its time limit")) return "ran past its time limit";
  if (exitReason.startsWith("stopped: its output passed the cap")) return "passed the output cap";
  return null;
}
/** An error for the server's log: its name and message, never only "Error". */
export const errorLine = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 300) : String(e).slice(0, 300));

export class ChatError extends Error {
  readonly code: "not_found" | "bad_input" | "replying" | "read_only" | "no_member" | "no_thread" | "too_deep" | "loop" | "no_answer" | "off" | "owner_only" | "too_large" | "too_many";
  readonly field: string | null;
  constructor(code: ChatError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "ChatError";
    this.code = code;
    this.field = field;
  }
}

export type Face = { colour: string; ears: string } | null;
/** A person in a thread (lean.member): the owner, or a member or admin. id null: the owner from before members. */
export interface Person {
  id: string | null;
  name: string;
  you: boolean;
}
export interface Who {
  id: string;
  name: string;
  role: string;
  face: Face;
}
export interface ThreadRow {
  id: string;
  title: string;
  /** "coffee": a coffee chat (C3); "work": every other thread. */
  kind: "work" | "coffee";
  /** A coffee chat the owner kept (it doesn't fade). */
  kept: boolean;
  /** A coffee chat that rested after its four exchanges. */
  rested: boolean;
  project: { id: string; name: string } | null;
  task: string | null;
  members: Who[];
  /** A Weemuu↔Weemuu thread: who asked whom. */
  peer: { from: Who; to: Who } | null;
  /** Pinned by whoever asks (each person's own pin). */
  pinned: boolean;
  closed: boolean;
  /** What waits for the owner in this thread (an item's title), or null; null for anyone else (Needs you is the owner's). */
  needsYou: string | null;
  /** Someone else wrote since whoever asks last read it (each person's own marker). */
  unread: boolean;
  working: { id: string; name: string; doing: string | null } | null;
  last: { who: string; text: string; at: string } | null;
  at: string;
}
export interface ThreadMessage {
  id: string;
  /** "owner": the owner's line (and every person's line from before 110); "member": a member's or admin's. */
  author: "owner" | "member" | "agent" | "weemuu";
  agent: Who | null;
  /** The person who wrote an owner or member line: their name, and whether it is whoever asks ("You"). */
  person: Person | null;
  /** "note": Weemuu's own quiet line ("Olli started fresh (sandbox switched)"). */
  /** "reaction": a face as a turn (happy, surprised or nod; coffee); "pass": a Weemuu let the moment go. */
  kind: "text" | "ask" | "stop" | "note" | "board" | "reaction" | "pass";
  text: string;
  /** The files a person sent with it (lean/chat-files.ts); none for most. */
  attachments?: Attachment[];
  /** A stop line's kind. */
  stop: StopKind | null;
  at: string;
  tools: ToolFold | null;
  /** How a Weemuu's reply is said (139): its sentences' moods and weighted words, for sound in chat. */
  voice?: SpokenSentence[];
  ask: { chatId: string; from: Who; to: Who; status: "working" | "answered" | "no_answer"; messages: number } | null;
  /** A board's card (kind "board"; lean/boards.ts): enough for its miniatures, the board as it is now. */
  board?: BoardCard | null;
}
/** What a board's card in the thread draws (docs/plans/boards.md §6). */
export interface BoardCard {
  ref: string;
  /** "EAR-1 · design" under its task, else null (lean/boards.ts). */
  label: string | null;
  kind: string;
  title: string;
  version: number;
  /** Up to 6 colours (a library's first colours section). */
  colours: { name: string; value: string }[];
  /** Up to 8 of its files, with how each is shown (screens, images, a pdf, a file). */
  files: { name: string; show: string; size: number }[];
  screens: number;
  asks: number;
  answered: number;
}
export interface Thread {
  thread: ThreadRow & { mode: AgentMode | null; agentMode: AgentMode; readOnly: boolean; parent: { id: string; title: string } | null };
  messages: ThreadMessage[];
  replying: { id: string; name: string } | null;
  /** The run open in this thread now, from the run table only (a task's record goes by it, as its state does). */
  running: { id: string; name: string } | null;
  /** Waiting items in this thread. */
  waiting: { id: string; kind: string; title: string }[];
  /** Its asks, open and answered, drawn as cards where they were asked (lean/items.ts). */
  items: ItemView[];
  /** The other threads about the same task. */
  siblings: ThreadRow[];
}

/**
 * A turn that is a task's work, not talk (part 7, lean/gate.ts): the task's Weemuu, in its task
 * thread, while the task is doing. It runs in the task's copy with the task's tools and profile.
 */
export interface TurnRun {
  taskId: string;
  cwd: string;
  tools: readonly string[];
  profile: RunProfile;
  /** Said after the thread's own system prompt. */
  system: string;
  /** The task's own mode; null: the thread's, else the Weemuu's. */
  mode: AgentMode | null;
  timeoutMs?: number;
}

export interface ChatDeps {
  pool: pg.Pool;
  schema: string;
  /** The runner (runs/runner.ts); null keeps threads readable and refuses a post. */
  runner: { start(spec: RunSpec): Promise<{ runId: string; done: Promise<RunResult> }> } | null;
  runs: Pick<RunStore, "log"> | null;
  live: Live;
  /** The tasks a turn's words name, as they are now (lean/task-status.ts notesFor); null: none. */
  taskNotes?: (text: string, viewer: { projectId: string | null; taskRef: string | null }) => Promise<string | null>;
  timeoutMs: number;
  askTimeoutMs?: number;
  /** Weemuu's agent tools a thread's run gets (agent-tools names.ts LEAN_CHAT_TOOLS). */
  tools: readonly string[];
  /**
   * A project's code to read: each repo, with its plain copy when its access allows (null: not
   * readable, and why). The first copy is the run's folder, the rest are added read-only folders.
   */
  cwdFor?: (projectId: string) => Promise<ProjectFiles | null>;
  /**
   * The thread's own work folder and its run's profile (docs/plans/acts.md 1): a folder kept
   * across turns, a shell in it like a task run's, the project's read copies beside it. Missing,
   * or when it fails: the read-only turn (cwdFor). Never for a coffee thread or a task's work.
   */
  chatWork?: (chat: { id: string; projectId: string | null }, agentId: string) => Promise<ChatWork>;
  /** Needs you (lean/items.ts): a thread's cards, and a done task's Allows ending. */
  items?: Pick<LeanItems, "ofChat" | "endScope" | "raise"> & Partial<Pick<LeanItems, "get">> | null;
  /** Whether this Weemuu's turn in this thread is its task's work (lean/gate.ts runFor). */
  runFor?: (chatId: string, agentId: string) => Promise<TurnRun | null>;
  /** How long resume() waits for a reply in flight before it gives up (ms). */
  resumeWaitMs?: number;
  log?: (line: string) => void;
  /** Whose Claude Code runs use, for the stop line "Claude Code isn't installed for <user>". */
  claudeUsers?: ClaudeUsers | null;
  /**
   * Coffee threads (C3): the coffee model, their agent tools (agent-tools LEAN_COFFEE_TOOLS),
   * what happens when one rests (the note step, lean/notes.ts), and the dice for a second voice.
   */
  coffee?: { model: string; tools: readonly string[]; rested?: (chatId: string) => void; random?: () => number } | null;
  /** Attachments (lean/chat-files.ts, docs/plans/attachments.md); without it a post's files are refused. */
  files?: ChatFiles | null;
  /**
   * The owner's words in a shipped task's closed thread: a fix (work.ts reopenForFix, started by the
   * gate). Returns the new part's ref, or null when the thread's task can't be fixed that way.
   */
  fix?: ((taskRef: string, words: string) => Promise<{ part: string } | null>) | null;
  /** A task turn refused on an empty repo: true when Weemuu put it right and the turn comes again (wire/lean.ts healEmpty). */
  heal?: ((taskRef: string) => Promise<boolean>) | null;
}

type AgentRow = { id: string; name: string; role: string; face: Face; mode: AgentMode; model: string | null; personality: string; values: string; skills: string[]; stage: string; paused: boolean };
type ChatRow = { id: string; title: string; titled: boolean; project_id: string | null; task_ref: string | null; mode: AgentMode | null; closed_at: Date | null; parent_chat_id: string | null; peer_agent_id: string | null; started_by: string | null; kind: "work" | "coffee"; kept: boolean; rested_at: Date | null; second_used: boolean };
const CHAT_COLS = "id, title, titled, project_id, task_ref, mode, closed_at, parent_chat_id, peer_agent_id, started_by, kind, kept, rested_at, second_used";
/**
 * Coffee threads (C3) are the owner's alone (small talk; a member on its project never sees it),
 * and an unkept one fades a day after its last word: hidden, as if it weren't there.
 */
const coffeeWhere = (viewer: Viewer) => (viewer.role === "owner" ? "(c.kind = 'work' OR c.kept OR c.last_activity_at > now() - interval '24 hours')" : "c.kind = 'work'");
/** A coffee chat rests after this many of the owner's lines. */
export const COFFEE_EXCHANGES = 4;
/** Once a chat, a second Weemuu may chime in after a reply, this often. */
export const SECOND_VOICE = 0.4;

/** The coffee chat's answerer: the one named, else the one who has spoken least (then the first). */
export function coffeeAddressee<T extends { id: string; name: string }>(text: string, members: readonly T[], spoken: ReadonlyMap<string, number>): T | null {
  const t = text.trim().toLowerCase();
  const named = members.find((m) => {
    const n = m.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}])@?${n}([^\\p{L}]|$)`, "u").test(t);
  });
  if (named) return named;
  return [...members].sort((a, b) => (spoken.get(a.id) ?? 0) - (spoken.get(b.id) ?? 0))[0] ?? null;
}

/** A listener's face for the owner's line: surprised at a "!", a nod at a question, else happy. */
export const reactionTo = (text: string): "happy" | "surprised" | "nod" => (/!/.test(text) ? "surprised" : /\?\s*$/.test(text) ? "nod" : "happy");

const roleText = (role: string) => roleById(role)?.label ?? role;
const who = (a: { id: string; name: string; role: string; face?: Face }): Who => ({ id: a.id, name: a.name, role: roleText(a.role), face: a.face ?? null });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const str = (v: unknown, field: string, max: number, min = 1): string => {
  if (typeof v !== "string" || v.trim().length < min || v.length > max) throw new ChatError("bad_input", field);
  return v.trim();
};

/**
 * What a resumed Weemuu is told: the owner's answer to its ask, and what to do now. `taskRef`:
 * the task a proposal's yes made, so the Weemuu can name it (the thread links names).
 */
export function resumeText(item: ItemView, outcome: "yes" | "no", taskRef: string | null = null): string {
  const a = item.answer ?? {};
  const said = a.note ? ` They said: "${clip(oneLine(a.note), 600)}"` : "";
  // Answered by the lead in the owner's place (lean/lead-answers.ts).
  const lead = typeof (a as { lead?: unknown }).lead === "string" ? (a as { lead: string }).lead : null;
  const by = lead ? `${lead}, your lead,` : "The owner";
  const server = String(item.payload.server ?? "the server");
  const scope = scopeWords(String(item.payload.scope ?? ""));
  switch (item.kind) {
    case "access":
      return outcome === "yes"
        ? `${by} allowed your changes on ${server} for ${scope}.${said} Go on now: run them with the ssh tool, then tell the owner in a line or two what you changed and how it went. Further changes on ${server} for ${scope} don't ask again.`
        : `${by} said no to changes on ${server}.${said} Don't run them or try another way in. Tell the owner in one line what you'll do instead.`;
    case "for_you":
      // The owner's part (process.md §For you): Done goes on through the gate; this is "I can't".
      return outcome === "yes"
        ? `The owner did ${item.taskRef ?? "their part"}: "${clip(item.title, 200)}". The parts that waited for it go on.`
        : `The owner can't do ${item.taskRef ?? "their part"}: "${clip(item.title, 200)}".${said} Find another way: change the plan's steps, or ask the owner with ask_owner what they can do. End your turn after.`;
    case "git": {
      const done = item.payload.result as { ok?: boolean; words?: string } | undefined;
      return outcome === "yes"
        ? `${by} allowed it: "${clip(item.title, 200)}".${said} ${done?.words ?? "Weemuu didn't say what happened."} ${done?.ok ? "Go on, and tell the owner in a line what you did." : "Tell the owner in one line what you'll do now."}`
        : `${by} said no to "${clip(item.title, 200)}".${said} Don't push it another way. Tell the owner in one line what you'll do instead.`;
    }
    case "question": {
      // A command card (lean/command-asks.ts): an Allow lets the same command run from now on.
      const cmd = commandAskOf(item.payload);
      if (cmd) {
        const allowed = !!a.choice && cmd.rules.some((r) => ((item.payload.options ?? []) as unknown[]).indexOf(a.choice) === r.option);
        return allowed
          ? `${by} allowed it (${clip(a.choice!, 80)}): ${clip(cmd.command, 300)}.${said} Run it again now, and go on.`
          : `${by} didn't allow it: ${clip(cmd.command, 300)}.${a.text ? ` They said: "${clip(oneLine(a.text), 600)}"` : ""}${said} Don't run it or another way to do the same. Go on without it, or tell the owner in one line what you need.`;
      }
      return `The owner answered your question "${clip(item.title, 200)}": ${clip(oneLine(a.choice ?? a.text ?? ""), 2000)}.${said} Go on with that.`;
    }
    case "tool": {
      // A kit's Install (lean/kits.ts): its turn comes once the install ends, never at the answer.
      const label = String(item.payload.label ?? item.payload.kit ?? "the kit");
      const programs = Array.isArray(item.payload.programs) ? (item.payload.programs as unknown[]).map(String).join(", ") : "";
      const failed = typeof item.payload.failed === "string" ? item.payload.failed : null;
      return failed
        ? `The owner gave you ${label}, but installing it failed: ${clip(oneLine(failed), 300)} Go on without it, and say in one line what you couldn't check.`
        : `The owner gave you ${label}, and it is installed: ${programs ? `${programs} ${programs.includes(",") ? "are" : "is"}` : "it is"} on your PATH in this turn.${said} Go on with what you were waiting for.`;
    }
    case "plan":
      return outcome === "yes" ? `The owner OK'd your plan "${clip(item.title, 200)}".${said} Go on with it.` : `The owner said no to your plan "${clip(item.title, 200)}".${said} Don't start it. Ask what they want instead, in one line.`;
    case "result_to_review":
    case "ship":
      return outcome === "yes" ? `The owner took your hand-in "${clip(item.title, 200)}".${said}` : `The owner sent your hand-in back: "${clip(item.title, 200)}".${said} Work on what they said, commit, and hand in again.`;
    case "proposal":
      if (outcome === "yes" && taskRef) return `The owner said yes to your proposal "${clip(item.title, 200)}": it is task ${taskRef} now.${said} When you speak of it, call it ${taskRef}, so the owner can open it. Go on with what you were doing.`;
      return outcome === "yes" ? `The owner said yes to your proposal "${clip(item.title, 200)}": it is a task now.${said} Go on with what you were doing.` : `The owner said no to your proposal "${clip(item.title, 200)}".${said} Go on with what you were doing.`;
    case "lesson":
      return outcome === "yes" ? `The owner took your lesson "${clip(String(item.payload.text ?? item.title), 300)}": every run reads it from now on.${said}` : `The owner sent your lesson back: "${clip(String(item.payload.text ?? item.title), 300)}".${said} If it still holds, propose it again in better words; otherwise go on with your work.`;
    case "design_pick":
      return `The owner picked "${clip(String(((item.payload.options ?? []) as { id?: unknown; title?: unknown }[]).find((o) => o?.id === a.choice)?.title ?? a.choice ?? ""), 200)}" for "${clip(item.title, 200)}".${said} Go on with that one.`;
    default:
      return `The owner answered "${clip(item.title, 200)}": ${outcome}.${said}`;
  }
}

/** Why a task turn was refused, in the owner's words: an empty repo says so plainly. */
/**
 * The question a reply leaves the owner with (9 Dec: Duuni asked where the logo goes in its reply,
 * and nothing in Needs you said the team waited): the sentences ending in "?" in its last two
 * paragraphs, outside code and quotes, or null. Earlier questions in a long reply are its working.
 */
export function askedIn(text: string): string | null {
  const plain = text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, (m) => m.replace(/\?/g, ""));
  const paras = plain.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !p.startsWith(">"));
  const qs: string[] = [];
  for (const p of paras.slice(-2)) {
    for (const m of p.replace(/\s+/g, " ").matchAll(/[^.!?]*\?(?=\s|$)/g)) {
      const one = m[0].replace(/^[\s*_\-:)]+/, "").replace(/\*\*/g, "").trim();
      if (one.length > 3) qs.push(one);
    }
  }
  if (!qs.length) return null;
  const all = qs.join(" ");
  return all.length > 300 ? `${all.slice(0, 299)}…` : all;
}

export const isEmptyRepo = (why: string) => /Needed a single revision|does not have any commits|empty repository/i.test(why);

export function refusedWords(why: string): string {
  if (isEmptyRepo(why)) return "its repo has no commits yet, so there is nothing to copy into its folder. Add a first commit (such as a README) on GitHub.";
  const line = why.replace(/^Weemuu couldn't get \S+ folder ready: /, "").split("\n")[0]!.trim();
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

export function createLeanChats(d: ChatDeps) {
  const s = d.schema;
  const q = <R extends pg.QueryResultRow>(sql: string, args: unknown[] = [], c: Pick<pg.Pool, "query"> = d.pool) => c.query<R>(sql, args).then((r) => r.rows);
  const replying = new Map<string, { id: string; name: string }>();
  const key = (chatId: string) => `chat:${chatId}`;
  const askTimeout = d.askTimeoutMs ?? ASK_TIMEOUT_MS;
  let runFor = d.runFor ?? null;

  async function agentsBy(ids: string[] | null): Promise<AgentRow[]> {
    return q<AgentRow>(
      `SELECT id, name, role, face, mode, model, personality, "values", skills, stage, paused_at IS NOT NULL AS paused FROM ${s}.agent
        WHERE ${ids ? "id = ANY($1::uuid[])" : "stage = 'live'"} ORDER BY created_at, id`,
      ids ? [ids] : [],
    );
  }

  /** One thread, if `viewer` may see it (who-may.ts threadWhere); else not_found, as if it weren't there. */
  async function chatRow(id: string, viewer: Viewer = OWNER): Promise<ChatRow> {
    if (!UUID.test(id)) throw new ChatError("not_found");
    const args: unknown[] = [id];
    const r = (await q<ChatRow>(`SELECT ${CHAT_COLS} FROM ${s}.chat c WHERE c.id = $1 AND ${coffeeWhere(viewer)} AND ${threadWhere(viewer, args, { schema: s })}`, args))[0];
    if (!r) throw new ChatError("not_found");
    return r;
  }

  async function members(chatId: string): Promise<(AgentRow & { session_id: string | null })[]> {
    return q(
      `SELECT a.id, a.name, a.role, a.face, a.mode, a.model, a.personality, a."values", a.skills, a.stage, a.paused_at IS NOT NULL AS paused, m.session_id
         FROM ${s}.chat_member m JOIN ${s}.agent a ON a.id = m.agent_id WHERE m.chat_id = $1 ORDER BY m.position`,
      [chatId],
    );
  }

  /** Thread rows for the pane, newest activity first; `where` narrows them, and `viewer` sees only theirs. */
  /**
   * Whoever asks' own marker on a thread (110): the owner's is chat.seen_at and chat.pinned, a
   * member's or admin's their chat_seen row. `mine`: the last line is their own (never unread).
   */
  function markOf(viewer: Viewer, args: unknown[]): { join: string; seen: string; pinned: string; mine: string } {
    if (viewer.role === "owner") return { join: "", seen: "c.seen_at", pinned: "c.pinned", mine: "l.author = 'owner'" };
    args.push(viewer.memberId);
    const me = `$${args.length}::uuid`;
    return { join: `LEFT JOIN ${s}.chat_seen cs ON cs.chat_id = c.id AND cs.member_id = ${me}`, seen: "cs.seen_at", pinned: "coalesce(cs.pinned, false)", mine: `(l.author = 'member' AND l.member_id = ${me})` };
  }

  /** Marks a thread read by whoever asks, on their own marker. */
  async function markSeen(id: string, viewer: Viewer): Promise<void> {
    if (viewer.role === "owner") await q(`UPDATE ${s}.chat SET seen_at = now() WHERE id = $1`, [id]);
    else if (viewer.memberId) await q(`INSERT INTO ${s}.chat_seen (chat_id, member_id, seen_at) VALUES ($1, $2, now()) ON CONFLICT (chat_id, member_id) DO UPDATE SET seen_at = now()`, [id, viewer.memberId]);
  }

  /** The owner's name, for their lines as anyone else sees them. */
  async function ownerName(): Promise<string> {
    return (await q<{ name: string }>(`SELECT name FROM ${s}.member WHERE role = 'owner' LIMIT 1`))[0]?.name ?? "The owner";
  }

  /** Who wrote a person's line, as `viewer` sees it: "You" for their own, else the name. */
  function personOf(author: string, memberId: string | null, name: string | null, owner: string, viewer: Viewer): Person | null {
    if (author === "owner") return { id: null, name: owner, you: viewer.role === "owner" };
    if (author === "member") return { id: memberId, name: name ?? "", you: !!memberId && memberId === viewer.memberId };
    return null;
  }

  const lastWho = (author: string, memberId: string | null, person: string | null, agent: string | null, owner: string, viewer: Viewer): string => {
    const p = personOf(author, memberId, person, owner, viewer);
    if (p) return p.you ? "You" : p.name;
    return author === "weemuu" ? "Weemuu" : (agent ?? "");
  };

  async function rows(where: string, given: unknown[], viewer: Viewer): Promise<ThreadRow[]> {
    const args = [...given];
    const mark = markOf(viewer, args);
    const seen = threadWhere(viewer, args, { schema: s });
    const owner = await ownerName();
    const r = await q<{
      id: string; title: string; kind: "work" | "coffee"; kept: boolean; rested: boolean; project_id: string | null; project_name: string | null; task_ref: string | null; pinned: boolean; closed: boolean; peer_agent_id: string | null;
      members: { id: string; name: string; role: string; face: Face }[] | null; last_author: string | null; last_name: string | null; last_member: string | null; last_person: string | null; last_kind: string | null; last_body: string | null; last_at: Date | null;
      waiting_title: string | null; unread: boolean; working_id: string | null; working_name: string | null; at: Date;
    }>(
      `SELECT c.id, c.title, c.kind, c.kept, c.rested_at IS NOT NULL AS rested, c.project_id, p.name AS project_name, c.task_ref, ${mark.pinned} AS pinned, c.closed_at IS NOT NULL AS closed, c.peer_agent_id, c.last_activity_at AS at,
              (SELECT json_agg(json_build_object('id', a.id, 'name', a.name, 'role', a.role, 'face', a.face) ORDER BY m.position)
                 FROM ${s}.chat_member m JOIN ${s}.agent a ON a.id = m.agent_id WHERE m.chat_id = c.id) AS members,
              l.author AS last_author, la.name AS last_name, l.member_id AS last_member, lp.name AS last_person, l.kind AS last_kind, l.body AS last_body, l.created_at AS last_at,
              (SELECT i.title FROM ${s}.item i WHERE i.chat_id = c.id AND i.state IN ('open', 'undone') ORDER BY i.created_at LIMIT 1) AS waiting_title,
              (l.author IS NOT NULL AND NOT ${mark.mine} AND c.peer_agent_id IS NULL AND (${mark.seen} IS NULL OR ${mark.seen} < l.created_at)) AS unread,
              wr.agent_id AS working_id, wa.name AS working_name
         FROM ${s}.chat c
         ${mark.join}
         LEFT JOIN ${s}.project p ON p.id = c.project_id
         LEFT JOIN LATERAL (SELECT * FROM ${s}.message WHERE chat_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) l ON true
         LEFT JOIN ${s}.agent la ON la.id = l.agent_id
         LEFT JOIN ${s}.member lp ON lp.id = l.member_id
         LEFT JOIN LATERAL (SELECT agent_id FROM ${s}.run WHERE chat_id = c.id AND status = 'running' ORDER BY started_at DESC LIMIT 1) wr ON true
         LEFT JOIN ${s}.agent wa ON wa.id = wr.agent_id
        WHERE (${where}) AND ${coffeeWhere(viewer)} AND ${seen}
        ORDER BY c.last_activity_at DESC, c.id LIMIT ${LIST_LIMIT}`,
      args,
    );
    return r.map((x) => {
      const ms = (x.members ?? []).map(who);
      const to = x.peer_agent_id ? ms.find((m) => m.id === x.peer_agent_id) : undefined;
      const from = x.peer_agent_id ? ms.find((m) => m.id !== x.peer_agent_id) : undefined;
      const lastText = x.last_kind === "stop" ? (x.last_body && x.last_body in STOP_WORDS ? stopWords(x.last_body as StopKind, d.claudeUsers) : "") : x.last_body ?? "";
      const live = d.live.get(key(x.id));
      const working = x.working_id ? { id: x.working_id, name: x.working_name ?? "", doing: live?.doing ?? null } : replying.has(x.id) ? { ...replying.get(x.id)!, doing: live?.doing ?? null } : null;
      return {
        id: x.id,
        title: x.title,
        kind: x.kind,
        kept: x.kept,
        rested: x.rested,
        project: x.project_id ? { id: x.project_id, name: x.project_name ?? "" } : null,
        task: x.task_ref,
        members: ms,
        peer: to && from ? { from, to } : null,
        pinned: x.pinned,
        closed: x.closed,
        needsYou: viewer.role === "owner" ? x.waiting_title : null,
        unread: x.unread,
        working,
        last: x.last_at ? { who: lastWho(x.last_author ?? "", x.last_member, x.last_person, x.last_name, owner, viewer), text: clip(oneLine(lastText), 200), at: x.last_at.toISOString() } : null,
        at: x.at.toISOString(),
      };
    });
  }

  /** The pane in one answer: every thread (closed ones too, for search), the team, projects and tasks. */
  async function list(viewer: Viewer = OWNER) {
    const threads = await rows("true", [], viewer);
    const agents = (await agentsBy(null)).map((a) => ({ ...who(a), mode: a.mode, paused: a.paused }));
    // New conversation offers the projects whoever asks is on (who-may.ts projectWhere).
    const projectArgs: unknown[] = [];
    const projects = await q<{ id: string; name: string; lead_id: string | null }>(
      `SELECT p.id, p.name, (SELECT pm.agent_id FROM ${s}.project_member pm JOIN ${s}.agent a ON a.id = pm.agent_id AND a.stage = 'live' WHERE pm.project_id = p.id AND pm.role = 'lead' ORDER BY pm.added_at LIMIT 1) AS lead_id
         FROM ${s}.project p WHERE p.hidden_at IS NULL AND ${projectWhere(viewer, projectArgs, { schema: s, id: "p.id" })} ORDER BY p.name, p.id`,
      projectArgs,
    );
    const taskArgs: unknown[] = [];
    const tasks = await q<{ ref: string; project_id: string | null; threads: number; open: number }>(
      `SELECT task_ref AS ref, (array_agg(project_id ORDER BY created_at) FILTER (WHERE project_id IS NOT NULL))[1] AS project_id, count(*)::int AS threads, count(*) FILTER (WHERE closed_at IS NULL)::int AS open
         FROM ${s}.chat c WHERE task_ref IS NOT NULL AND ${threadWhere(viewer, taskArgs, { schema: s })} GROUP BY task_ref ORDER BY max(last_activity_at) DESC LIMIT 100`,
      taskArgs,
    );
    const leadId = agents.find((a) => /^tech lead$/i.test(a.role))?.id ?? agents[0]?.id ?? null;
    return { threads, agents, projects: projects.map((p) => ({ id: p.id, name: p.name, leadId: p.lead_id ?? leadId })), tasks: tasks.map((t) => ({ ref: t.ref, projectId: t.project_id, threads: t.threads, done: t.open === 0 })), leadId };
  }

  async function messagesOf(chatId: string, viewer: Viewer): Promise<ThreadMessage[]> {
    const owner = await ownerName();
    const r = await q<{ id: string; author: ThreadMessage["author"]; agent_id: string | null; name: string | null; role: string | null; face: Face; member_id: string | null; person: string | null; kind: ThreadMessage["kind"]; body: string; tools: ToolFold | null; voice: unknown; ask_chat_id: string | null; created_at: Date; attachments: Attachment[] | null; ask_members: { id: string; name: string; role: string; face: Face }[] | null; ask_peer: string | null; ask_count: number | null; ask_answered: boolean | null; ask_running: boolean | null; b_ref: string | null; b_label: string | null; b_kind: string | null; b_title: string | null; b_version: number | null; b_asks: number | null; b_answered: number | null; bv_files: { name: string; show: string; size: number }[] | null; bv_frames: { sections?: { kind: string; items?: { name?: string; value?: string }[] }[] } | null; bv_flow: { screens?: unknown[] } | null }>(
      `SELECT m.id, m.author, m.agent_id, a.name, a.role, a.face, m.member_id, pm.name AS person, m.kind, m.body, m.tools, m.voice, m.ask_chat_id, m.created_at, m.attachments,
              b.ref AS b_ref, b.label AS b_label, b.kind AS b_kind, b.title AS b_title, b.version AS b_version, jsonb_array_length(b.asks) AS b_asks,
              (SELECT count(*)::int FROM ${s}.board_answer ba WHERE ba.board_id = b.id) AS b_answered, bv.files AS bv_files, bv.frames AS bv_frames, bv.flow AS bv_flow,
              (SELECT json_agg(json_build_object('id', x.id, 'name', x.name, 'role', x.role, 'face', x.face) ORDER BY cm.position) FROM ${s}.chat_member cm JOIN ${s}.agent x ON x.id = cm.agent_id WHERE cm.chat_id = m.ask_chat_id) AS ask_members,
              ac.peer_agent_id AS ask_peer,
              (SELECT count(*)::int FROM ${s}.message WHERE chat_id = m.ask_chat_id) AS ask_count,
              EXISTS (SELECT 1 FROM ${s}.message WHERE chat_id = m.ask_chat_id AND author = 'agent' AND agent_id = ac.peer_agent_id) AS ask_answered,
              EXISTS (SELECT 1 FROM ${s}.run WHERE chat_id = m.ask_chat_id AND status = 'running') AS ask_running
         FROM ${s}.message m LEFT JOIN ${s}.agent a ON a.id = m.agent_id LEFT JOIN ${s}.member pm ON pm.id = m.member_id LEFT JOIN ${s}.chat ac ON ac.id = m.ask_chat_id
              LEFT JOIN ${s}.board b ON b.id = m.board_id LEFT JOIN ${s}.board_version bv ON bv.board_id = b.id AND bv.v = b.version
        WHERE m.chat_id = $1 ORDER BY m.created_at, m.id LIMIT 1000`,
      [chatId],
    );
    return r.map((m) => {
      let ask: ThreadMessage["ask"] = null;
      if (m.kind === "ask" && m.ask_chat_id && m.ask_members) {
        const ms = m.ask_members.map(who);
        const to = ms.find((x) => x.id === m.ask_peer);
        const from = ms.find((x) => x.id !== m.ask_peer);
        if (to && from) ask = { chatId: m.ask_chat_id, from, to, status: m.ask_answered ? "answered" : m.ask_running || replying.has(m.ask_chat_id) ? "working" : "no_answer", messages: m.ask_count ?? 0 };
      }
      const stop = m.kind === "stop" ? (m.body as StopKind) : null;
      return {
        id: m.id,
        author: m.author,
        agent: m.agent_id ? who({ id: m.agent_id, name: m.name ?? "", role: m.role ?? "", face: m.face }) : null,
        person: personOf(m.author, m.member_id, m.person, owner, viewer),
        kind: m.kind,
        text: stop ? stopWords(stop, d.claudeUsers) : m.body,
        ...(m.attachments?.length ? { attachments: m.attachments } : {}),
        stop,
        at: m.created_at.toISOString(),
        tools: m.tools,
        ...(m.voice ? { voice: spokenSentences(m.voice) } : {}),
        ask,
        board:
          m.kind === "board" && m.b_ref
            ? {
                ref: m.b_ref,
                label: m.b_label,
                kind: m.b_kind ?? "file",
                title: m.b_title ?? "",
                version: m.b_version ?? 1,
                colours: (m.bv_frames?.sections?.find((x) => x.kind === "colours")?.items ?? []).slice(0, 6).map((x) => ({ name: x.name ?? "", value: x.value ?? "" })),
                files: (m.bv_files ?? []).slice(0, 8).map((f) => ({ name: f.name, show: f.show, size: f.size })),
                screens: m.bv_flow?.screens?.length ?? 0,
                asks: m.b_asks ?? 0,
                answered: m.b_answered ?? 0,
              }
            : null,
      };
    });
  }

  /** One thread, as chat.html draws it. Reading it marks it read. */
  async function thread(id: string, viewer: Viewer = OWNER): Promise<Thread> {
    const c = await chatRow(id, viewer);
    const row = (await rows("c.id = $1", [id], viewer))[0]!;
    const ms = await members(id);
    await markSeen(id, viewer);
    const parentArgs: unknown[] = [c.parent_chat_id];
    const parent = c.parent_chat_id ? (await q<{ id: string; title: string }>(`SELECT id, title FROM ${s}.chat c WHERE id = $1 AND ${threadWhere(viewer, parentArgs, { schema: s })}`, parentArgs))[0] ?? null : null;
    const waiting = await q<{ id: string; kind: string; title: string }>(`SELECT id, kind, title FROM ${s}.item WHERE chat_id = $1 AND state IN ('open', 'undone') ORDER BY created_at`, [id]);
    const siblings = c.task_ref ? await rows("c.task_ref = $1 AND c.id <> $2 AND c.parent_chat_id IS NULL", [c.task_ref, id], viewer) : [];
    const running = (await q<{ id: string; name: string }>(`SELECT a.id, a.name FROM ${s}.run r JOIN ${s}.agent a ON a.id = r.agent_id WHERE r.chat_id = $1 AND r.status = 'running' ORDER BY r.started_at DESC LIMIT 1`, [id]))[0] ?? null;
    // A shipped task's thread stays open to the owner: what they say there is a fix (fixFrom).
    const fixable = !!c.closed_at && !!c.task_ref && !c.peer_agent_id && viewer.role === "owner" && !!d.fix && (await q(`SELECT 1 FROM ${s}.task t WHERE t.ref = $1 AND (t.state = 'done' OR EXISTS (SELECT 1 FROM ${s}.task p WHERE p.id = t.parent_id AND p.state = 'done'))`, [c.task_ref])).length > 0;
    return {
      thread: { ...row, unread: false, mode: c.mode, agentMode: ms[0]?.mode ?? "manual", readOnly: (!!c.closed_at && !fixable) || !!c.peer_agent_id, parent },
      messages: await messagesOf(id, viewer),
      replying: replying.get(id) ?? null,
      running,
      waiting,
      items: d.items ? await d.items.ofChat(id) : [],
      siblings,
    };
  }

  async function checkAgents(raw: unknown): Promise<AgentRow[]> {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_MEMBERS || !raw.every((x) => typeof x === "string" && UUID.test(x)) || new Set(raw).size !== raw.length) throw new ChatError("bad_input", "members");
    const found = await agentsBy(raw as string[]);
    if (found.length !== raw.length || found.some((a) => a.stage !== "live")) throw new ChatError("no_member", "members", "Only Weemuus on the team can be in a conversation.");
    return (raw as string[]).map((id) => found.find((a) => a.id === id)!);
  }

  /** A new thread with its context and Weemuus, started by `viewer`; with `text`, its first message too. */
  async function create(body: Record<string, unknown>, viewer: Viewer = OWNER) {
    const agents = await checkAgents(body.members);
    const projectId = body.projectId ?? null;
    if (projectId !== null && (typeof projectId !== "string" || !UUID.test(projectId) || !(await q(`SELECT 1 FROM ${s}.project WHERE id = $1`, [projectId])).length)) throw new ChatError("bad_input", "projectId");
    const task = body.task ?? null;
    if (task !== null && (typeof task !== "string" || !TASK_REF.test(task))) throw new ChatError("bad_input", "task");
    // Someone other than the owner starts a thread on a project they are on, or a task in one, or with no context.
    if (viewer.role !== "owner") {
      const pArgs: unknown[] = [projectId];
      if (projectId !== null && !(await q(`SELECT 1 FROM ${s}.project p WHERE p.id = $1 AND ${projectWhere(viewer, pArgs, { schema: s, id: "p.id" })}`, pArgs)).length) throw new ChatError("bad_input", "projectId");
      const tArgs: unknown[] = [task];
      if (task !== null && !(await q(`SELECT 1 FROM ${s}.task t WHERE t.ref = $1 AND ${projectWhere(viewer, tArgs, { schema: s, id: "t.project_id" })}`, tArgs)).length) throw new ChatError("bad_input", "task");
    }
    const title = body.title === undefined ? null : str(body.title, "title", MAX_TITLE);
    const mode = body.mode ?? null;
    if (mode !== null && !isAgentMode(mode)) throw new ChatError("bad_input", "mode");
    const text = body.text === undefined ? null : str(body.text, "text", MAX_MESSAGE);
    const c = await d.pool.connect();
    let id: string;
    try {
      await c.query("BEGIN");
      // A task's thread takes the project of the task's other threads when none is given.
      const project = projectId ?? (task ? ((await q<{ project_id: string | null }>(`SELECT project_id FROM ${s}.chat WHERE task_ref = $1 AND project_id IS NOT NULL ORDER BY created_at LIMIT 1`, [task], c))[0]?.project_id ?? null) : null);
      id = (await q<{ id: string }>(`INSERT INTO ${s}.chat (title, titled, project_id, task_ref, mode, started_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [title ?? "New conversation", title !== null, project, task, mode, viewer.memberId], c))[0]!.id;
      for (const [i, a] of agents.entries()) await c.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, $3)`, [id, a.id, i]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
    const message = text ? (await post(id, { text }, viewer)).message : null;
    return { thread: (await rows("c.id = $1", [id], viewer))[0]!, message };
  }

  /**
   * Changes a thread: its title, pin, mode (null: each Weemuu's own) or members (in order).
   * Whoever sees it may rename it and change its Weemuus; a pin is whoever asks' own (the
   * owner's on chat, anyone else's on chat_seen); the mode is the owner's (owner_only).
   */
  async function patch(id: string, body: Record<string, unknown>, viewer: Viewer = OWNER) {
    const c = await chatRow(id, viewer);
    const owner = viewer.role === "owner";
    const sets: string[] = [];
    const args: unknown[] = [id];
    let ownPin: boolean | null = null;
    if (body.title !== undefined) {
      args.push(str(body.title, "title", MAX_TITLE));
      sets.push(`title = $${args.length}, titled = true`);
    }
    if (body.pinned !== undefined) {
      if (typeof body.pinned !== "boolean") throw new ChatError("bad_input", "pinned");
      if (owner) {
        args.push(body.pinned);
        sets.push(`pinned = $${args.length}`);
      } else ownPin = body.pinned;
    }
    if (body.mode !== undefined) {
      if (!owner) throw new ChatError("owner_only", "mode");
      if (body.mode !== null && !isAgentMode(body.mode)) throw new ChatError("bad_input", "mode");
      args.push(body.mode);
      sets.push(`mode = $${args.length}`);
    }
    // The owner puts a thread under a project. Not a task's thread (its project is the task's), nor an ask.
    if (body.projectId !== undefined) {
      if (!owner) throw new ChatError("owner_only", "projectId");
      if (c.task_ref || c.peer_agent_id || c.parent_chat_id) throw new ChatError("read_only", "projectId");
      const pid = body.projectId;
      if (pid !== null && (typeof pid !== "string" || !UUID.test(pid) || !(await q(`SELECT 1 FROM ${s}.project WHERE id = $1`, [pid])).length)) throw new ChatError("bad_input", "projectId");
      args.push(pid);
      sets.push(`project_id = $${args.length}`);
    }
    const next = body.members !== undefined ? await checkAgents(body.members) : null;
    if (next && (c.closed_at || c.peer_agent_id)) throw new ChatError("read_only");
    if (!sets.length && !next && ownPin === null) throw new ChatError("bad_input");
    const t = await d.pool.connect();
    try {
      await t.query("BEGIN");
      if (sets.length) await t.query(`UPDATE ${s}.chat SET ${sets.join(", ")} WHERE id = $1`, args);
      if (ownPin !== null) await t.query(`INSERT INTO ${s}.chat_seen (chat_id, member_id, pinned) VALUES ($1, $2, $3) ON CONFLICT (chat_id, member_id) DO UPDATE SET pinned = EXCLUDED.pinned`, [id, viewer.memberId, ownPin]);
      if (next) {
        await t.query(`DELETE FROM ${s}.chat_member WHERE chat_id = $1 AND NOT (agent_id = ANY($2::uuid[]))`, [id, next.map((a) => a.id)]);
        for (const [i, a] of next.entries())
          await t.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, $3) ON CONFLICT (chat_id, agent_id) DO UPDATE SET position = EXCLUDED.position`, [id, a.id, i]);
      }
      await t.query("COMMIT");
    } catch (e) {
      await t.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      t.release();
    }
    return { thread: (await rows("c.id = $1", [id], viewer))[0]! };
  }

  async function addMessage(m: { chatId: string; author: ThreadMessage["author"]; agentId?: string | null; memberId?: string | null; kind?: "text" | "ask" | "stop" | "note" | "reaction" | "pass"; body: string; runId?: string | null; tools?: ToolFold | null; askChatId?: string | null; voice?: SpokenSentence[] }) {
    const r = (await q<{ id: string; created_at: Date }>(
      `INSERT INTO ${s}.message (chat_id, author, agent_id, member_id, kind, body, run_id, tools, ask_chat_id, voice) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, created_at`,
      [m.chatId, m.author, m.agentId ?? null, m.memberId ?? null, m.kind ?? "text", clip(m.body, 20_000), m.runId ?? null, m.tools ? JSON.stringify(m.tools) : null, m.askChatId ?? null, m.voice?.length ? JSON.stringify(m.voice) : null],
    ))[0]!;
    await q(`UPDATE ${s}.chat SET last_activity_at = now() WHERE id = $1`, [m.chatId]);
    return r;
  }

  /** A person's message with files, in one transaction: the message, then its files marked as sent; any file not theirs or not there sends nothing. */
  async function postWithFiles(chatId: string, owner: boolean, by: string | null, text: string, ids: unknown[]): Promise<{ m: { id: string; created_at: Date }; attachments: Attachment[] }> {
    const client = await d.pool.connect();
    try {
      await client.query("BEGIN");
      const m = (await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO ${s}.message (chat_id, author, member_id, kind, body, attachments) VALUES ($1, $2, $3, 'text', $4, $5) RETURNING id, created_at`,
        [chatId, owner ? "owner" : "member", by, clip(text, 20_000), JSON.stringify(ids.map((x) => ({ id: x })))],
      )).rows[0]!;
      const attachments = await d.files!.claim(client, chatId, ids, by, m.id);
      await client.query(`UPDATE ${s}.message SET attachments = $2 WHERE id = $1`, [m.id, JSON.stringify(attachments)]);
      await client.query(`UPDATE ${s}.chat SET last_activity_at = now() WHERE id = $1`, [chatId]);
      await client.query("COMMIT");
      return { m, attachments };
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (e instanceof ChatFileError) throw new ChatError("bad_input", "files", e.message);
      throw e;
    } finally {
      client.release();
    }
  }

  /** A file for a thread, before it is sent: whoever may see the thread and post in it (POST /api/chats/:id/files). */
  async function upload(id: string, raw: { bytes: Buffer; name: unknown; type: unknown }, viewer: Viewer = OWNER) {
    const c = await chatRow(id, viewer);
    if (c.closed_at || c.peer_agent_id) throw new ChatError("read_only");
    if (!d.files) throw new ChatError("off");
    try {
      return { file: await d.files.upload(id, raw, viewer.role === "owner" ? null : (viewer.memberId ?? null)) };
    } catch (e) {
      if (e instanceof ChatFileError) throw new ChatError(e.code === "too_many" ? "too_many" : e.code === "too_large" ? "too_large" : "bad_input", "file", e.message);
      throw e;
    }
  }

  /** One of a thread's files, for whoever may see the thread (GET /api/chats/:id/files/:file/:name). */
  async function fileOf(id: string, fileId: string, name: string, viewer: Viewer = OWNER) {
    await chatRow(id, viewer);
    const f = d.files ? await d.files.file(id, fileId, name) : null;
    if (!f) throw new ChatError("not_found");
    return f;
  }

  /**
   * The owner writes in a shipped task's thread: their words stay in it, and they become a fix part
   * (ChatDeps.fix). No one answers here: the part's own thread does the work.
   */
  async function fixFrom(c: ChatRow, text: string) {
    const fix = await d.fix!(c.task_ref!, text);
    if (!fix) throw new ChatError("read_only");
    const m = await addMessage({ chatId: c.id, author: "owner", memberId: null, body: text });
    await addMessage({ chatId: c.id, author: "weemuu", kind: "note", body: `${fix.part} is a fix from what you said. It goes through build, verify and Ship like any part.` });
    await markSeen(c.id, OWNER);
    return { message: { id: m.id, author: "owner" as const, agent: null, person: { id: null, name: await ownerName(), you: true } as Person, kind: "text" as const, text, stop: null, at: m.created_at.toISOString(), tools: null, ask: null } };
  }

  /** A person's message (the owner's, or a member's or admin's under their own id); the Weemuu it is for answers in the background. */
  async function post(id: string, body: Record<string, unknown>, viewer: Viewer = OWNER) {
    const c = await chatRow(id, viewer);
    if (c.closed_at && c.task_ref && !c.peer_agent_id && viewer.role === "owner" && d.fix && typeof body.text === "string" && body.text.trim() && !(Array.isArray(body.files) && body.files.length)) return fixFrom(c, str(body.text, "text", MAX_MESSAGE));
    if (c.closed_at || c.peer_agent_id) throw new ChatError("read_only");
    // A message may be only files (attachments, 134).
    const fileIds = Array.isArray(body.files) && body.files.length ? body.files : null;
    if (fileIds && !d.files) throw new ChatError("bad_input", "files");
    const text = fileIds && (body.text === undefined || body.text === null || body.text === "") ? "" : str(body.text, "text", MAX_MESSAGE);
    if (!d.runner || !d.runs) throw new ChatError("off");
    if (replying.has(id)) {
      // Someone wrote while a Weemuu is answering: a discussion among them ends after this answer.
      turnGen.set(id, (turnGen.get(id) ?? 0) + 1);
      throw new ChatError("replying");
    }
    const ms = await members(id);
    const holderId = c.task_ref ? ((await q<{ agent_id: string | null }>(`SELECT agent_id FROM ${s}.task WHERE ref = $1 AND state IN ('todo', 'doing', 'review')`, [c.task_ref]))[0]?.agent_id ?? null) : null;
    // to "host": the owner took "Duuni answers this one" away in the composer, so the thread's first Weemuu answers.
    // A coffee chat: the one named, else the one who has spoken least (C3).
    const coffee = c.kind === "coffee";
    const spoken = coffee ? new Map((await q<{ agent_id: string; n: number }>(`SELECT agent_id, count(*)::int AS n FROM ${s}.message WHERE chat_id = $1 AND author = 'agent' AND kind = 'text' GROUP BY agent_id`, [id])).map((r) => [r.agent_id, r.n])) : null;
    // A task's thread: no one named, the Weemuu that holds the task now answers (9 Dec: the owner's
    // word on EAR-1 at Ship went to its designer, the thread's first member, who couldn't hand in).
    const holder = c.task_ref && !coffee && body.to !== "host" && !namedIn(text, ms).length ? ms.find((m) => m.id === holderId) : undefined;
    const to = holder ?? (body.to === "host" ? (ms[0] ?? null) : coffee ? coffeeAddressee(text, ms, spoken!) : addressee(text, ms));
    if (!to) throw new ChatError("no_member");
    replying.set(id, { id: to.id, name: to.name });
    // A new message from a person ends any discussion among the Weemuus still going on here.
    const gen = (turnGen.get(id) ?? 0) + 1;
    turnGen.set(id, gen);
    try {
      const firstPerson = !(await q(`SELECT 1 FROM ${s}.message WHERE chat_id = $1 AND author IN ('owner', 'member') LIMIT 1`, [id])).length;
      const owner = viewer.role === "owner";
      const by = owner ? null : (viewer.memberId ?? null);
      const sent = fileIds ? await postWithFiles(id, owner, by, text, fileIds) : { m: await addMessage({ chatId: id, author: owner ? "owner" : "member", memberId: by, body: text }), attachments: [] as Attachment[] };
      const m = sent.m;
      await closeAsked(id, "answered in the conversation").catch((e: unknown) => d.log?.(`chat question close failed: ${errorLine(e)}`));
      if (!c.titled && firstPerson) await q(`UPDATE ${s}.chat SET title = $2 WHERE id = $1`, [id, titleFrom(text || sent.attachments.map((a) => a.name).join(", "))]);
      // A thread with no project joins the first project @-mentioned in it.
      if (!c.project_id && !c.task_ref) {
        const p = await mentionedProject(text, viewer);
        if (p) {
          await q(`UPDATE ${s}.chat SET project_id = $2 WHERE id = $1 AND project_id IS NULL`, [id, p.id]);
          await addMessage({ chatId: id, author: "weemuu", kind: "note", body: `This conversation is now in ${p.name}, so ${to.name} can read its files and propose tasks there.` });
        }
      }
      await markSeen(id, viewer);
      const name = owner ? null : ((await q<{ name: string }>(`SELECT name FROM ${s}.member WHERE id = $1`, [viewer.memberId]))[0]?.name ?? "");
      // A coffee chat: one listener's face is a turn too, no run (C3).
      const others = ms.filter((m) => m.id !== to.id);
      if (coffee && !c.rested_at && others.length) await addMessage({ chatId: id, author: "agent", agentId: others[Math.floor(dice() * others.length)]!.id, kind: "reaction", body: reactionTo(text) });
      // The Weemuu hears the owner as "You", and anyone else by their name.
      // A plain conversation: everyone named answers, and they may hand the word on (discuss).
      const turns = coffee ? reply(c, to, text, name ?? "You").then((r) => afterCoffee(id, to.id, r.text)) : c.task_ref ? reply(c, to, text, name ?? "You") : discuss(c, ms, body.to === "host" ? [to] : [to, ...namedIn(text, ms).filter((m) => m.id !== to.id)], text, name ?? "You", m.created_at, gen);
      void turns.catch((e: unknown) => d.log?.(`chat reply failed: ${(e as Error).name}`));
      const person: Person = owner ? { id: null, name: await ownerName(), you: true } : { id: viewer.memberId, name: name ?? "", you: true };
      return { message: { id: m.id, author: owner ? ("owner" as const) : ("member" as const), agent: null, person, kind: "text" as const, text, ...(sent.attachments.length ? { attachments: sent.attachments } : {}), stop: null, at: m.created_at.toISOString(), tools: null, ask: null } };
    } catch (e) {
      replying.delete(id);
      throw e;
    }
  }

  const dice = () => (d.coffee?.random ?? Math.random)();

  /** Per thread, which person's message the turns answer: a newer one ends a discussion (discuss). */
  const turnGen = new Map<string, number>();

  /**
   * Weemuus discussing a person's message among themselves: each in `first` answers in turn, and
   * a Weemuu whose answer names another member (@Kiko) hands the word on. At most TURNS_EACH
   * answers each; it ends when an answer names no one new, a turn stops, or a person writes again.
   */
  async function discuss(c: ChatRow, ms: AgentRow[], first: AgentRow[], text: string, from: string, since: Date, gen: number): Promise<void> {
    const queue = [...first];
    const spoke = new Map<string, number>();
    const order: string[] = [];
    try {
      for (let n = 0; queue.length; ) {
        if (turnGen.get(c.id) !== gen) return;
        const next = queue.shift()!;
        if ((spoke.get(next.id) ?? 0) >= TURNS_EACH) continue;
        replying.set(c.id, { id: next.id, name: next.name });
        // The first hears the message; anyone after hears what was said since they last spoke.
        const heard = n === 0 ? { text, from } : { text: await saidSince(c.id, next.id, since), from: "Since you last spoke" };
        const r = await reply(c, next, heard.text, heard.from, { hold: true });
        n++;
        spoke.set(next.id, (spoke.get(next.id) ?? 0) + 1);
        if (!order.includes(next.name)) order.push(next.name);
        if (!r.text || r.stop) return;
        // Bob hands nothing on (lean/bob.ts).
        if (!isBob(next.name)) for (const m of namedIn(r.text, ms)) if (m.id !== next.id && !queue.some((x) => x.id === m.id)) queue.push(m);
      }
      if (order.length > 1 && turnGen.get(c.id) === gen) await addMessage({ chatId: c.id, author: "weemuu", kind: "note", body: yourTurn(order) });
    } finally {
      replying.delete(c.id);
    }
  }

  /** What was said in a thread since `agentId` last spoke there (and not before `since`), as "Who: words" lines. */
  async function saidSince(chatId: string, agentId: string, since: Date): Promise<string> {
    const lines = await q<{ author: string; name: string | null; person: string | null; body: string }>(
      `SELECT m.author, a.name, p.name AS person, m.body FROM ${s}.message m LEFT JOIN ${s}.agent a ON a.id = m.agent_id LEFT JOIN ${s}.member p ON p.id = m.member_id
        WHERE m.chat_id = $1 AND m.kind = 'text' AND m.created_at >= $3 AND (m.agent_id IS NULL OR m.agent_id <> $2)
          AND m.created_at > COALESCE((SELECT max(created_at) FROM ${s}.message WHERE chat_id = $1 AND agent_id = $2 AND author = 'agent'), '-infinity')
        ORDER BY m.created_at, m.id LIMIT 20`,
      [chatId, agentId, since],
    );
    return "\n" + lines.map((l) => `${l.author === "owner" ? "You" : l.author === "member" ? (l.person ?? "A member") : (l.name ?? "Weemuu")}: ${l.body}`).join("\n\n");
  }

  /**
   * A Weemuu the watchdog stopped, or whose run failed, waits for the owner: a question in Needs you
   *, whose answer resumes it in its thread. One open
   * at a time per thread.
   */
  // A Weemuu's reply that ends on a question for the owner (askedIn): one card in Needs you while
  // it waits, so the owner sees the team waits for them. Not in a coffee chat or a thread between
  // Weemuus. A newer question in the thread, or the owner's own line in it, closes the card as
  // covered (their touches count the line, not the card). Its answer is the owner's line in the
  // thread (resume), so it reads as if they had written there.
  const closeAsked = (chatId: string, why: string) =>
    q(`UPDATE ${s}.item SET state = 'yes', answer = $2, answered_at = now(), answered_by = 'owner' WHERE chat_id = $1 AND kind = 'question' AND state IN ('open', 'undone') AND payload ? 'chatQuestion'`, [chatId, JSON.stringify({ covered: why })]);
  async function chatQuestion(c: ChatRow, me: AgentRow, text: string, runId: string): Promise<void> {
    if (!d.items || c.kind !== "work" || c.parent_chat_id || c.peer_agent_id) return;
    const asked = askedIn(text);
    await closeAsked(c.id, asked ? "asked again" : "went on");
    if (!asked) return;
    const where = c.task_ref ?? `"${c.title}"`;
    await d.items.raise({
      kind: "question",
      title: `${me.name} asks in ${where}: ${asked}`.slice(0, 200),
      why: `${me.name} waits for you in ${where}'s conversation. Answer here, or write in the conversation: either reaches ${me.name}.`,
      agentId: me.id,
      runId,
      chatId: c.id,
      projectId: c.project_id,
      taskRef: c.task_ref,
      payload: { options: [], chatQuestion: true, question: asked },
    });
  }

  /**
   * A task run cut off by its time limit or the output cap goes on by itself (docs/plans/stuck-work.md
   * §4): the owner answered "Go on as you were" to 78 of 86 such cards. Weemuu notes it in the
   * thread and owes the holder its turn (task.turn_due: the gate's tick gives it once the Weemuu is
   * free, after a restart too). At most AUTO_GO_ON times in a row, counted since the Weemuu last
   * replied or the owner last wrote; then, and for any other stop, the card asks as before.
   */
  async function goOnByItself(c: ChatRow, me: AgentRow, exitReason: string, runId: string): Promise<boolean> {
    const why = cutOff(exitReason);
    if (!why || !c.task_ref) return false;
    const before = (await q<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${s}.message WHERE chat_id = $1 AND kind = 'note' AND author = 'weemuu' AND body LIKE $2
          AND created_at > coalesce((SELECT max(created_at) FROM ${s}.message WHERE chat_id = $1 AND author IN ('agent', 'owner')), '-infinity')`,
      [c.id, `%${GO_ON_MARK}%`],
    ))[0]?.n ?? AUTO_GO_ON;
    if (before >= AUTO_GO_ON) return false;
    const owed = await q(`UPDATE ${s}.task SET turn_due = true WHERE ref = $1 AND state = 'doing' AND agent_id = $2 RETURNING id`, [c.task_ref, me.id]);
    if (!owed.length) return false;
    await addMessage({ chatId: c.id, author: "weemuu", kind: "note", body: `${me.name} ${why}, so Weemuu ${GO_ON_MARK} (${before + 1} of ${AUTO_GO_ON}).`, runId });
    return true;
  }

  async function stoppedAsk(c: ChatRow, me: AgentRow, stop: StopKind, runId: string): Promise<void> {
    if (!d.items || (stop !== "stuck" && stop !== "looping" && stop !== "failed")) return;
    const open = await q(`SELECT 1 FROM ${s}.item WHERE chat_id = $1 AND kind = 'question' AND state IN ('open', 'undone') AND payload ? 'stopped' LIMIT 1`, [c.id]);
    if (open.length) return;
    const where = c.task_ref ?? `"${c.title}"`;
    const why = stop === "looping" ? "the watchdog saw the same step over and over" : stop === "stuck" ? "the watchdog saw no progress for 45 minutes" : "its run failed";
    await d.items.raise({
      kind: "question",
      title: `${me.name} stopped on ${where}: ${why}. What should ${me.name} try?`,
      why: `${STOP_WORDS[stop]} Answer here and ${me.name} goes on in ${where}'s conversation with your words.`,
      agentId: me.id,
      runId,
      chatId: c.id,
      projectId: c.project_id,
      taskRef: c.task_ref,
      payload: { options: ["Go on as you were", "Stop and tell me where you are"], recommended: 0, stopped: stop },
    });
  }

  /**
   * A task turn Weemuu couldn't give: one line in the thread, and one card for the owner (once per
   * thread while open) whose answer brings the Weemuu back to try again.
   */
  async function turnRefused(c: ChatRow, me: AgentRow, why: string): Promise<void> {
    if (c.task_ref && d.heal && isEmptyRepo(why) && (await d.heal(c.task_ref).catch(() => false))) return;
    const plain = refusedWords(why);
    await addMessage({ chatId: c.id, author: "weemuu", kind: "note", body: `${me.name} can't work on ${c.task_ref ?? "this task"} yet: ${plain}` });
    if (!d.items) return;
    const open = await q(`SELECT 1 FROM ${s}.item WHERE chat_id = $1 AND state IN ('open', 'undone') AND payload ? 'refused' LIMIT 1`, [c.id]);
    if (open.length) return;
    await d.items.raise({
      kind: "question",
      title: `${me.name} can't work on ${c.task_ref ?? `"${c.title}"`}: ${plain}`.slice(0, 200),
      why: `Weemuu couldn't give ${me.name} the task's folder, so ${me.name} didn't start. When it's put right, answer here and ${me.name} tries again.`,
      agentId: me.id,
      chatId: c.id,
      projectId: c.project_id,
      taskRef: c.task_ref,
      payload: { options: ["Try again", "Leave it for now"], recommended: 0, refused: true },
    });
  }

  /**
   * One coffee turn (C3): a run of kind coffee on the coffee model, no built-in tools, only the
   * coffee tools (propose_task), its own session per thread; the reply cut at 280 characters. A
   * second voice may answer PASS: then it passes, and sips.
   */
  async function coffeeReply(c: ChatRow, me: AgentRow & { session_id: string | null }, ms: (AgentRow & { session_id: string | null })[], text: string, from: string, second: boolean): Promise<{ text: string | null; stop: StopKind | null }> {
    if (!d.runner || !d.runs || !d.coffee) throw new Error("no coffee runner");
    const dir = await mkdtemp(join(tmpdir(), "weemuu-coffee-"));
    try {
      const settings = join(dir, "settings.json");
      await writeFile(settings, JSON.stringify({ permissions: { allow: d.coffee.tools.map((t) => `mcp__crew__${t}`) } }), { mode: 0o600 });
      const session = { id: me.session_id ?? randomUUID(), resume: !!me.session_id };
      const context = await contextOf(c, ms, !me.session_id);
      const ask = second ? `${from} just said that, in this coffee chat. Chime in only if you have something short to add; if not, answer exactly PASS.` : text;
      const coffeeFiles = d.files ? await d.files.forTurn(c.id, me.id).catch(() => []) : [];
      const coffeeSaid = coffeeFiles.length ? `${attachmentsNote(coffeeFiles, ATTACHMENTS_TOKEN, false)}\n\n${text || "(No words: only the files.)"}` : text;
      const { runId, done } = await d.runner.start({
        // Manual, not plan: Claude Code's plan mode refuses every tool call, propose_task too. Safe:
        // no built-in tools (--tools ""), the allow list names propose_task only, and a proposal
        // waits for the owner's yes in Needs you.
        agent: { id: me.id, mode: "manual", model: d.coffee.model, personality: me.personality, values: me.values, skills: [] },
        kind: "coffee",
        prompt: promptFor({ first: !me.session_id, context, from, text: second ? `${coffeeSaid}\n\n(${ask})` : coffeeSaid }),
        // A picture in a coffee chat (attachments, 134): Read for that folder only, nothing else.
        ...(coffeeFiles.length ? { attachments: coffeeFiles.map((f) => ({ from: f.path, name: f.name })) } : {}),
        system: chatSystem({ name: me.name, role: roleText(me.role), team: ms.map((m) => m.name), peer: false, coffee: true }),
        cwd: dir,
        session,
        tools: d.coffee.tools,
        profile: { args: ["--restricted", "--tools", "", "--setting-sources", "", "--settings", settings] },
        limits: { timeoutMs: Math.min(d.timeoutMs, 120_000) },
        mode: "manual",
        chatId: c.id,
        projectId: c.project_id,
      });
      const r = await done;
      let out = "";
      for (let after = -1; ; ) {
        const chunks = await d.runs.log(runId, after, 5000);
        if (!chunks.length) break;
        out += chunks.map((x) => x.chunk).join("");
        after = chunks.at(-1)!.seq;
      }
      const got = replyOf(out, 0);
      if (!me.session_id) await q(`UPDATE ${s}.chat_member SET session_id = $3 WHERE chat_id = $1 AND agent_id = $2`, [c.id, me.id, session.id]);
      const said = got.text ? cutLine(got.text) : "";
      if (second && (!said || /^pass\.?$/i.test(said))) {
        await addMessage({ chatId: c.id, author: "agent", agentId: me.id, kind: "pass", body: "passes, and sips", runId });
        return { text: null, stop: null };
      }
      const stop = stopOf(r, got);
      if (stop) {
        await addMessage({ chatId: c.id, author: "weemuu", kind: "stop", body: stop, runId });
        return { text: null, stop };
      }
      await addMessage({ chatId: c.id, author: "agent", agentId: me.id, body: said, runId, tools: got.tools, voice: got.voice });
      return { text: said, stop: null };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * After a coffee reply (C3): once a chat, a second Weemuu may chime in, or pass; after the
   * owner's fourth line the chat rests (a quiet note, no more second voices or faces) and its note
   * step runs (lean/notes.ts).
   */
  async function afterCoffee(chatId: string, answered: string, said: string | null): Promise<void> {
    const c = (await q<ChatRow>(`SELECT ${CHAT_COLS} FROM ${s}.chat WHERE id = $1`, [chatId]))[0];
    if (!c || c.rested_at) return;
    const ms = await members(chatId);
    const second = ms.filter((m) => m.id !== answered);
    if (said && !c.second_used && second.length && dice() < SECOND_VOICE) {
      await q(`UPDATE ${s}.chat SET second_used = true WHERE id = $1`, [chatId]);
      const by = second[Math.floor(dice() * second.length)]!;
      await reply(c, by, said, ms.find((m) => m.id === answered)?.name ?? "A teammate", { second: true });
    }
    const n = (await q<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.message WHERE chat_id = $1 AND author IN ('owner', 'member') AND kind = 'text'`, [chatId]))[0]?.n ?? 0;
    if (n >= COFFEE_EXCHANGES) {
      await q(`UPDATE ${s}.chat SET rested_at = now() WHERE id = $1 AND rested_at IS NULL`, [chatId]);
      await addMessage({ chatId, author: "weemuu", kind: "note", body: "That's the coffee for now. This chat fades tomorrow unless you keep it." });
      d.coffee?.rested?.(chatId);
    }
  }

  /**
   * Keep it? (C3) "note": the owner keeps the chat, and its note step runs now; "chat": just
   * chatting, nothing to keep. A task goes through the thread itself ("make this a task in @…").
   */
  async function keep(id: string, choice: unknown, viewer: Viewer = OWNER): Promise<{ thread: ThreadRow }> {
    const c = await chatRow(id, viewer);
    if (c.kind !== "coffee") throw new ChatError("bad_input", "kind");
    if (choice !== "note" && choice !== "chat") throw new ChatError("bad_input", "choice");
    if (choice === "note") {
      await q(`UPDATE ${s}.chat SET kept = true WHERE id = $1`, [id]);
      d.coffee?.rested?.(id);
    } else await addMessage({ chatId: id, author: "weemuu", kind: "note", body: "Just chatting. It fades tomorrow." });
    return { thread: (await rows("c.id = $1", [id], viewer))[0]! };
  }

  /**
   * A coffee chat (C3), the owner's: with `members`, and its first line from Weemuu's side (a
   * coffee line replied to, the day's starter question), then, with `answer`, the owner's line.
   */
  async function startCoffee(o: { members: string[]; seed: { agentId: string; text: string } | null; answer?: string | null }) {
    const agents = await checkAgents(o.members);
    const title = agents.length === 1 ? `Coffee with ${agents[0]!.name}` : `Coffee · ${agents.map((a) => a.name).join(", ")}`;
    const id = (await q<{ id: string }>(`INSERT INTO ${s}.chat (title, titled, kind) VALUES ($1, true, 'coffee') RETURNING id`, [clip(title, MAX_TITLE)]))[0]!.id;
    for (const [i, a] of agents.entries()) await q(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, $3)`, [id, a.id, i]);
    if (o.seed && agents.some((a) => a.id === o.seed!.agentId)) await addMessage({ chatId: id, author: "agent", agentId: o.seed.agentId, body: clip(o.seed.text, 600) });
    if (o.answer) await post(id, { text: o.answer });
    return { thread: (await rows("c.id = $1", [id], OWNER))[0]! };
  }

  /** Unkept coffee chats a week after their last word, with nothing waiting in them: gone. */
  async function sweepCoffee(): Promise<number> {
    const r = await d.pool.query(`DELETE FROM ${s}.chat c WHERE c.kind = 'coffee' AND NOT c.kept AND c.last_activity_at < now() - interval '7 days' AND NOT EXISTS (SELECT 1 FROM ${s}.item i WHERE i.chat_id = c.id)`);
    return r.rowCount ?? 0;
  }

  /** The first project `@<name>` in the text that `viewer` may see, by where it is said; null when none. */
  async function mentionedProject(text: string, viewer: Viewer): Promise<{ id: string; name: string } | null> {
    if (!text.includes("@")) return null;
    const args: unknown[] = [];
    const where = viewer.role === "owner" ? "true" : projectWhere(viewer, args, { schema: s, id: "p.id" });
    const all = await q<{ id: string; name: string }>(`SELECT p.id, p.name FROM ${s}.project p WHERE p.hidden_at IS NULL AND ${where}`, args);
    const lower = text.toLowerCase();
    let best: { id: string; name: string; at: number } | null = null;
    // Longest names first, so "@earnest.io API 2" isn't read as "@earnest.io API".
    for (const p of [...all].sort((a, b) => b.name.length - a.name.length)) {
      const needle = `@${p.name.toLowerCase()}`;
      let at = lower.indexOf(needle);
      while (at >= 0) {
        // A whole name: "@earnest.io APIs" isn't "@earnest.io API".
        // …and an e-mail address (a@b) isn't a mention.
        if (!/[\p{L}\p{N}_]/u.test(lower.charAt(at + needle.length)) && (at === 0 || !/[\p{L}\p{N}_.]/u.test(lower.charAt(at - 1)))) break;
        at = lower.indexOf(needle, at + 1);
      }
      // The earliest; at the same place the longer name, which came first, stays.
      if (at >= 0 && (!best || at < best.at)) best = { ...p, at };
    }
    return best ? { id: best.id, name: best.name } : null;
  }

  /** Who started a thread, as a viewer: what its Weemuu may read of the other threads is what they may see. */
  async function starterOf(c: ChatRow): Promise<Viewer> {
    if (!c.started_by) return OWNER;
    const role = (await q<{ role: Viewer["role"] }>(`SELECT role FROM ${s}.member WHERE id = $1`, [c.started_by]))[0]?.role ?? "member";
    return { role, memberId: c.started_by };
  }

  /** What a member's first turn reads: the project, the task, its other threads (those its starter sees), what was said. */
  async function contextOf(c: ChatRow, ms: { name: string }[], earlier: boolean) {
    const project = c.project_id ? ((await q<{ name: string; about: string | null; access: string }>(`SELECT name, about, access FROM ${s}.project WHERE id = $1`, [c.project_id]))[0] ?? null) : null;
    const others = c.task_ref
      ? (await rows("c.task_ref = $1 AND c.id <> $2 AND c.parent_chat_id IS NULL", [c.task_ref, c.id], await starterOf(c))).slice(0, 8).map((r) => ({ title: r.title, last: r.last ? `${r.last.who}: ${r.last.text}` : null }))
      : [];
    const said = earlier
      ? (await q<{ author: string; name: string | null; person: string | null; body: string }>(
          `SELECT m.author, a.name, p.name AS person, m.body FROM ${s}.message m LEFT JOIN ${s}.agent a ON a.id = m.agent_id LEFT JOIN ${s}.member p ON p.id = m.member_id WHERE m.chat_id = $1 AND m.kind NOT IN ('stop', 'note') ORDER BY m.created_at DESC, m.id DESC LIMIT 21`,
          [c.id],
        )).slice(1).reverse().map((m) => ({ who: m.author === "owner" ? "You" : m.author === "member" ? (m.person ?? "A member") : (m.name ?? "Weemuu"), text: m.body }))
      : [];
    return { title: c.title, project, task: c.task_ref, others, members: ms.map((m) => m.name), earlier: said };
  }

  /**
   * One member's turn: a run in the thread's mode, streamed live, stored as a reply or a stop
   * line. `from` is who said `text` ("You", or the asking Weemuu in a peer thread).
   */
  /**
   * One Weemuu's turn in a thread. `started` is false when no run began (the Weemuu was in another
   * task run, the runner refused it): a resume (below) keeps its answer due and tries again.
   * `quiet`: such a turn writes no "failed" line, since it is tried again.
   */
  async function reply(c: ChatRow, to: AgentRow, text: string, from: string, o: { timeoutMs?: number; second?: boolean; hold?: boolean; quiet?: boolean; onBusy?: () => Promise<void> } = {}): Promise<{ text: string | null; stop: StopKind | null; started: boolean }> {
    replying.set(c.id, { id: to.id, name: to.name });
    d.live.begin(key(c.id));
    let dir: string | null = null;
    let ran = false;
    try {
      const ms = await members(c.id);
      const me = ms.find((m) => m.id === to.id);
      // Bob, the easter egg (lean/bob.ts): one excuse, no run, no cost.
      if (me && isBob(me.name)) {
        const excuse = bobSays(`${c.id}:${text}`);
        await addMessage({ chatId: c.id, author: "agent", agentId: me.id, body: excuse });
        return { text: excuse, stop: null, started: true };
      }
      if (!me || !d.runner || !d.runs) throw new Error("no member or runner");
      const fresh = (await q<ChatRow>(`SELECT ${CHAT_COLS} FROM ${s}.chat WHERE id = $1`, [c.id]))[0] ?? c;
      // A coffee chat (C3): its own run, short and small; nothing of the work turn below.
      if (fresh.kind === "coffee") return { ...(await coffeeReply(fresh, me, ms, text, from, !!o.second)), started: true };
      const first = !me.session_id;
      const context = await contextOf(fresh, ms, first);
      dir = await mkdtemp(join(tmpdir(), "weemuu-chat-"));
      // The task's work, when this is its Weemuu in its thread while it is doing (part 7). A task
      // turn Weemuu can't give (its folder, its repo) is never a plain chat turn instead: without
      // its tools the Weemuu can't move the task and says confusing things (EAR-1.2, 8 Dec). The
      // thread says why, and the owner gets one card.
      let refused: string | null = null;
      const work = runFor && !fresh.peer_agent_id ? await runFor(c.id, me.id).catch((e: unknown) => ((refused = (e as Error).message), d.log?.(`task turn refused: ${refused}`), null)) : null;
      if (refused !== null) {
        await turnRefused(fresh, me, refused);
        return { text: null, stop: "failed", started: false };
      }
      const own = work || !d.chatWork ? null : await d.chatWork({ id: c.id, projectId: fresh.project_id }, me.id).catch((e: unknown) => (d.log?.(`chat folder refused: ${(e as Error).message}`), null));
      const files = work ? null : own ? own.files : fresh.project_id && d.cwdFor ? await d.cwdFor(fresh.project_id).catch(() => null) : null;
      const copies = own ? [] : (files?.repos ?? []).filter((r): r is { repo: string; dir: string } => !!r.dir);
      const clone = copies[0]?.dir ?? null;
      const cwd = work?.cwd ?? own?.cwd ?? clone ?? dir;
      const team = (await agentsBy(null)).map((a) => a.name);
      // The run's own allow list: its agent tools, and reading the project's clone when it has one.
      const settings = join(dir, "settings.json");
      await writeFile(settings, JSON.stringify({ permissions: { allow: [...d.tools.map((t) => `mcp__crew__${t}`), ...(clone ? READ_TOOLS : [])] } }), { mode: 0o600 });
      const session = { id: me.session_id ?? randomUUID(), resume: !!me.session_id };
      // The files people sent since this Weemuu last answered (attachments, 134): in its run's folder, said before the words.
      const sentFiles = d.files ? await d.files.forTurn(c.id, me.id).catch(() => []) : [];
      // Tasks the words name (EAR-3.3): their state now, before the words (docs/plans/stuck-work.md §5).
      const noted = d.taskNotes && text ? await d.taskNotes(text, { projectId: fresh.project_id, taskRef: fresh.task_ref }).catch(() => null) : null;
      const words = noted ? `${noted}\n\n${text}` : text;
      const said = sentFiles.length ? `${attachmentsNote(sentFiles, ATTACHMENTS_TOKEN, !!work)}\n\n${words || "(No words: only the files.)"}` : words;
      // A session made under the other sandbox setting starts fresh in the runner: then it reads the whole context.
      const freshPrompt = me.session_id ? promptFor({ first: true, context: await contextOf(fresh, ms, true), from, text: said }) : undefined;
      const started = Date.now();
      let rest = "";
      const trail = new TrailBuilder();
      const system = chatSystem({ name: me.name, role: roleText(me.role), team, peer: !!fresh.peer_agent_id, shell: !!own, ...(fresh.task_ref ? {} : { inChat: ms.map((m) => m.name) }) });
      const mode = work?.mode ?? fresh.mode;
      const { runId, done } = await d.runner.start({
        agent: { id: me.id, mode: me.mode, model: me.model, personality: me.personality, values: me.values, skills: me.skills },
        kind: work ? "task" : fresh.peer_agent_id ? "ask_agent" : "chat",
        prompt: promptFor({ first, context, from, text: files ? `${filesLine(files, !!own)}\n\n${said}` : said }),
        ...(sentFiles.length ? { attachments: sentFiles.map((f) => ({ from: f.path, name: f.name })) } : {}),
        ...(freshPrompt ? { freshPrompt } : {}),
        system: work ? `${system}\n\n${work.system}` : system,
        cwd,
        session,
        tools: work?.tools ?? d.tools,
        profile: work?.profile ?? own?.profile ?? { args: ["--restricted", "--tools", clone ? READ_TOOLS.join(",") : "", ...copies.slice(1).flatMap((c) => ["--add-dir", c.dir]), "--setting-sources", "", "--settings", settings, "--include-partial-messages"] },
        limits: { timeoutMs: o.timeoutMs ?? work?.timeoutMs ?? d.timeoutMs },
        ...(mode ? { mode } : {}),
        ...(work ? { taskId: work.taskId } : {}),
        chatId: c.id,
        // Its project's lessons join every project's in the system prompt (part 8).
        projectId: fresh.project_id,
        onOutput: (chunk) => {
          if (trail.push(chunk)) d.live.trail(key(c.id), trail.items);
          const lines = (rest + chunk).split("\n");
          rest = lines.pop() ?? "";
          for (const l of lines) {
            d.live.line(key(c.id), l);
            const doing = doingOf(l);
            if (doing) d.live.doing(key(c.id), doing);
          }
        },
      });
      ran = true;
      const r = await done;
      let out = "";
      for (let after = -1; ; ) {
        const chunks = await d.runs.log(runId, after, 5000);
        if (!chunks.length) break;
        out += chunks.map((x) => x.chunk).join("");
        after = chunks.at(-1)!.seq;
      }
      const got = replyOf(out, Date.now() - started);
      const stop = stopOf(r, got);
      if (stop === "failed" && (await goOnByItself(fresh, me, r.exitReason, runId).catch((e: unknown) => (d.log?.(`go on by itself failed: ${errorLine(e)}`), false)))) return { text: null, stop, started: ran };
      if (stop) {
        await addMessage({ chatId: c.id, author: "weemuu", kind: "stop", body: stop, runId });
        await stoppedAsk(fresh, me, stop, runId).catch((e: unknown) => d.log?.(`stop ask failed: ${errorLine(e)}`));
        return { text: null, stop, started: ran };
      }
      // Claude keeps sessions per OS user: the sandbox switch made this one start fresh, and the thread says so, quietly.
      if (r.freshSession) await addMessage({ chatId: c.id, author: "weemuu", kind: "note", body: `${me.name} started fresh (sandbox switched)`, runId });
      await addMessage({ chatId: c.id, author: "agent", agentId: me.id, body: got.text!, runId, tools: got.tools, voice: got.voice });
      await chatQuestion(fresh, me, got.text!, runId).catch((e: unknown) => d.log?.(`chat question card failed: ${errorLine(e)}`));
      if (r.freshSession) await q(`UPDATE ${s}.chat_member SET session_id = $3 WHERE chat_id = $1 AND agent_id = $2`, [c.id, me.id, r.freshSession]);
      else if (!me.session_id) await q(`UPDATE ${s}.chat_member SET session_id = $3 WHERE chat_id = $1 AND agent_id = $2`, [c.id, me.id, session.id]);
      return { text: got.text, stop: null, started: ran };
    } catch (e) {
      // The Weemuu's other task run took it first (the gate's check and the run's start race): the
      // turn waits for it (onBusy), and the thread says nothing, since nothing failed.
      const busy = !ran && e instanceof RunError && e.code === "busy" && !!o.onBusy;
      d.log?.(`chat turn ${busy ? "waits, its Weemuu is busy" : `failed${ran ? "" : " to start"}`}: ${errorLine(e)}`);
      if (busy) await o.onBusy!().catch((x: unknown) => d.log?.(`chat turn's wait failed: ${errorLine(x)}`));
      else if (ran || !o.quiet) await addMessage({ chatId: c.id, author: "weemuu", kind: "stop", body: "failed" }).catch(() => undefined);
      return { text: null, stop: "failed", started: ran };
    } finally {
      // A discussion keeps the thread busy between its turns (discuss), so the page keeps reading it.
      if (!o.hold) replying.delete(c.id);
      // The run is over and the thread has its one word on it, the reply or the stop line: the
      // live view goes, so the page shows neither its pencil nor its ink copy, nor the stop twice.
      d.live.end(key(c.id));
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * ask_agent(name, question) from a running Weemuu: a child thread with the teammate, run now,
   * and its answer back as the tool's result. The asking thread gets the ask card.
   */
  async function ask(caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<{ answer: string; chatId: string }> {
    const name = str(body.name, "name", 100);
    const question = str(body.question, "question", 4000);
    const run = (await q<{ chat_id: string | null }>(`SELECT chat_id FROM ${s}.run WHERE id = $1`, [caller.runId]))[0];
    if (!run?.chat_id) throw new ChatError("no_thread", null, "ask_agent works from a conversation only.");
    const parent = await chatRow(run.chat_id);
    // The chain of threads above, and everyone in it: no ask goes back up to one of them.
    const chain = await q<{ id: string; depth: number }>(
      `WITH RECURSIVE up(id, parent, depth) AS (SELECT id, parent_chat_id, 0 FROM ${s}.chat WHERE id = $1
         UNION ALL SELECT c.id, c.parent_chat_id, up.depth + 1 FROM ${s}.chat c JOIN up ON c.id = up.parent WHERE up.depth < 10)
       SELECT id, depth FROM up`,
      [parent.id],
    );
    const level = Math.max(...chain.map((x) => x.depth));
    if (level + 1 > MAX_ASK_DEPTH) throw new ChatError("too_deep", null, `Asks go ${MAX_ASK_DEPTH} levels deep at most. Answer with what you have, or ask the owner.`);
    const target = (await q<AgentRow>(`SELECT id, name, role, face, mode, model, personality, "values", skills, stage, paused_at IS NOT NULL AS paused FROM ${s}.agent WHERE lower(name) = lower($1) AND stage = 'live'`, [name]))[0];
    if (!target) throw new ChatError("not_found", "name", `No one called ${clip(name, 40)} is on the team.`);
    if (target.paused) throw new ChatError("no_answer", "name", `${target.name} is paused and can't answer now.`);
    const inChain = new Set([caller.agentId, ...(await q<{ agent_id: string }>(`SELECT agent_id FROM ${s}.chat_member WHERE chat_id = ANY($1::uuid[])`, [chain.map((x) => x.id)])).map((x) => x.agent_id)]);
    if (target.id === caller.agentId) throw new ChatError("loop", "name", "You can't ask yourself.");
    if (inChain.has(target.id)) throw new ChatError("loop", "name", `${target.name} is already in this conversation or asked you; answer with what you have.`);
    const asker = (await agentsBy([caller.agentId]))[0];
    if (!asker) throw new ChatError("not_found");
    const child = (await q<{ id: string }>(
      // An ask is seen by whoever sees the thread it was asked from: it takes its started_by.
      `INSERT INTO ${s}.chat (title, titled, project_id, task_ref, parent_chat_id, peer_agent_id, started_by) VALUES ($1, true, $2, $3, $4, $5, $6) RETURNING id`,
      [clip(oneLine(question), MAX_TITLE), parent.project_id, parent.task_ref, parent.id, target.id, parent.started_by],
    ))[0]!.id;
    await q(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0), ($1, $3, 1)`, [child, asker.id, target.id]);
    await addMessage({ chatId: child, author: "agent", agentId: asker.id, body: question });
    await addMessage({ chatId: parent.id, author: "agent", agentId: asker.id, kind: "ask", body: question, askChatId: child });
    const childRow = await chatRow(child);
    const got = await reply(childRow, target, question, asker.name, { timeoutMs: askTimeout });
    if (!got.text) throw new ChatError("no_answer", null, `${target.name} gave no answer (${got.stop === "failed" ? "it didn't finish in time or failed" : stopWords(got.stop!, d.claudeUsers)}). Go on without it.`);
    return { answer: got.text, chatId: child };
  }

  /** Part 7 calls this when a task is done: its threads become read-only and leave Recent, and its Allows end. */
  async function closeTask(ref: string): Promise<number> {
    if (!TASK_REF.test(ref)) throw new ChatError("bad_input", "task");
    const n = (await d.pool.query(`UPDATE ${s}.chat SET closed_at = now() WHERE task_ref = $1 AND closed_at IS NULL`, [ref])).rowCount ?? 0;
    await d.items?.endScope(ref);
    return n;
  }

  /**
   * The owner answered an ask from this thread: the Weemuu that asked goes on in its own
   * session, told the answer in Weemuu's words (docs/plans/stuck-work.md §1). The answer is kept
   * due on the item (item.resume_due) until that turn really starts: when the Weemuu is in another
   * run, or the thread is mid-reply, or the run doesn't start, it stays due and sweepResumes (the
   * gate's tick) tries again. `retry`: a sweep's try, which says nothing new in the thread first.
   */
  async function resume(item: ItemView, outcome: "yes" | "no", o: { retry?: boolean } = {}): Promise<"delivered" | "waiting" | "none"> {
    const settle = async (r: "delivered" | "none") => (await q(`UPDATE ${s}.item SET resume_due = false WHERE id = $1`, [item.id]), r);
    if (!item.chatId) return settle("none");
    const c = await chatRow(item.chatId).catch(() => null);
    if (!c || c.closed_at) return settle("none");
    // A proposal's yes made a task (gate.ts onAnswer, which runs first): the thread names it, so
    // the owner can open it from here (WEEM-1), whatever the Weemuu says next.
    const task = item.kind === "proposal" && outcome === "yes" ? ((await q<{ ref: string; title: string }>(`SELECT ref, title FROM ${s}.task WHERE came_from->>'itemId' = $1 ORDER BY created_at LIMIT 1`, [item.id]))[0] ?? null) : null;
    const made = task?.ref ?? null;
    if (task && !o.retry) await addMessage({ chatId: c.id, author: "weemuu", kind: "note", body: `${task.ref} is set up: ${clip(oneLine(task.title), 200)}.` });
    if (!item.agent || !d.runner || !d.runs) return settle("none");
    const me = (await members(c.id)).find((m) => m.id === item.agent!.id);
    if (!me) return settle("none");
    // The answer's first try marks it due; a sweep's try only takes one that is still due.
    if (!o.retry) await q(`UPDATE ${s}.item SET resume_due = true WHERE id = $1`, [item.id]);
    const deadline = Date.now() + (d.resumeWaitMs ?? 30_000);
    while (replying.has(c.id) || (await inRun(me.id))) {
      if (Date.now() > deadline) return "waiting";
      await new Promise((r) => setTimeout(r, 250));
    }
    // Taken once: two tries at the same time (the answer's and a sweep's) give one turn.
    if (!(await q(`UPDATE ${s}.item SET resume_due = false WHERE id = $1 AND resume_due RETURNING id`, [item.id])).length) return "none";
    // A question from a reply: the answer is the owner's own line in the thread, answered as one.
    const said = item.payload.chatQuestion ? oneLine(String(item.answer?.choice ?? item.answer?.text ?? "")).slice(0, MAX_MESSAGE) : "";
    if (said && !o.retry) await addMessage({ chatId: c.id, author: "owner", memberId: null, body: said });
    const r = said ? await reply(c, me, said, "You", { quiet: true }) : await reply(c, me, resumeText(item, outcome, made), "Weemuu", { quiet: true });
    if (r.started) return "delivered";
    const tries = (await q<{ n: number }>(`UPDATE ${s}.item SET resume_due = true, resume_tries = resume_tries + 1 WHERE id = $1 RETURNING resume_tries AS n`, [item.id]))[0]?.n ?? MAX_RESUME_TRIES;
    if (tries < MAX_RESUME_TRIES) return "waiting";
    d.log?.(`chat resume gave up on item ${item.id} after ${tries} tries`);
    await addMessage({ chatId: c.id, author: "weemuu", kind: "stop", body: "failed" }).catch(() => undefined);
    return settle("none");
  }

  /** A Weemuu has a run open now (any kind): a resume waits for it. */
  async function inRun(agentId: string): Promise<boolean> {
    return (await q(`SELECT 1 FROM ${s}.run WHERE agent_id = $1 AND status = 'running' LIMIT 1`, [agentId])).length > 0;
  }

  /**
   * The answers still due (resume above): each goes to its Weemuu once it is free, oldest first,
   * one per Weemuu per sweep. Run by the gate's tick (wire/lean.ts), and once at start, so a
   * restart between an answer and its turn loses nothing.
   */
  async function sweepResumes(): Promise<number> {
    if (!d.items?.get) return 0;
    const due = await q<{ id: string; agent_id: string | null }>(`SELECT id, agent_id FROM ${s}.item WHERE resume_due AND state IN ('yes', 'no') ORDER BY answered_at, id LIMIT 50`);
    const taken = new Set<string>();
    let n = 0;
    for (const row of due) {
      if (row.agent_id && (taken.has(row.agent_id) || (await inRun(row.agent_id)))) continue;
      if (row.agent_id) taken.add(row.agent_id);
      try {
        const item = await d.items.get(row.id);
        if ((await resume(item, item.state === "no" ? "no" : "yes", { retry: true })) === "delivered") n++;
      } catch (e) {
        d.log?.(`chat resume sweep: ${errorLine(e)}`);
      }
    }
    return n;
  }

  /**
   * Weemuu's own word to a member (part 7: the gate starting a task, or going on after a
   * restart): that member's turn, in the background, once the thread's reply in flight is done.
   * `onBusy`: the Weemuu turned out to be in another task run, so the turn didn't start; the
   * caller keeps it owed (the gate: task.turn_due), instead of a "failed" line and a lost turn.
   */
  async function turn(chatId: string, agentId: string, text: string, o: { onBusy?: () => Promise<void> } = {}): Promise<void> {
    const c = await chatRow(chatId);
    if (c.closed_at) throw new ChatError("read_only");
    if (!d.runner || !d.runs) throw new ChatError("off");
    if (replying.has(chatId)) throw new ChatError("replying");
    const me = (await members(chatId)).find((m) => m.id === agentId);
    if (!me) throw new ChatError("no_member");
    replying.set(chatId, { id: me.id, name: me.name });
    void reply(c, me, clip(text, MAX_MESSAGE * 2), "Weemuu", o.onBusy ? { onBusy: o.onBusy } : {}).catch((e: unknown) => d.log?.(`task turn failed: ${errorLine(e)}`));
  }

  /**
   * A thread Weemuu itself starts for a Weemuu (docs/plans/servers.md §3: a check found something):
   * the owner's thread, in manual mode so a change on a server always waits for the owner's Allow,
   * with Weemuu's note and then the Weemuu's turn on the brief.
   */
  async function startForWeemuu(o: { agentId: string; projectId: string | null; title: string; note: string; text: string }): Promise<string> {
    const { thread } = await create({ members: [o.agentId], projectId: o.projectId, mode: "manual", title: o.title });
    await addMessage({ chatId: thread.id, author: "weemuu", kind: "note", body: o.note });
    await turn(thread.id, o.agentId, o.text);
    return thread.id;
  }

  /** The gate is built after the threads (it starts its turns here): it says which turns are task work. */
  const setRunFor = (f: NonNullable<ChatDeps["runFor"]>) => void (runFor = f);

  /** The live route's check: the thread's live key, if `viewer` may see it (else not_found). */
  const liveOf = async (id: string, viewer: Viewer = OWNER) => key((await chatRow(id, viewer)).id);

  return { list, thread, create, patch, post, upload, fileOf, ask, closeTask, resume, sweepResumes, turn, startForWeemuu, setRunFor, liveKey: key, liveOf, startCoffee, keep, sweepCoffee };
}

export type LeanChats = ReturnType<typeof createLeanChats>;

/** A project's repos for a thread's run: each one's read-only plain copy, or null and why (wire/lean.ts). */
export interface ProjectFiles {
  repos: { repo: string; dir: string | null }[];
  why: string | null;
}

/** A thread's own work folder (docs/plans/acts.md 1): where its run works, its profile, its project's read copies. */
export interface ChatWork {
  cwd: string;
  profile: RunProfile;
  files: ProjectFiles | null;
}

/**
 * Said before the owner's words on every turn in a project's thread: which repos it has and where each is, or why it can't be read.
 */
export function filesLine(f: ProjectFiles, own = false): string {
  if (!f.repos.length) return "(Weemuu: this project has no repo yet.)";
  const there = f.repos.filter((r) => r.dir);
  const lines = f.repos.map((r) => `- ${r.repo}: ${r.dir ? r.dir : "not readable here"}`);
  return [
    own ? "(Weemuu: this project's repos, read only, beside your folder:" : `(Weemuu: this project's repos, read only with Read, Glob and Grep${there.length ? ", the first one is your folder" : ""}:`,
    ...lines,
    ...(f.why ? [f.why] : []),
    ")",
  ].join("\n");
}
