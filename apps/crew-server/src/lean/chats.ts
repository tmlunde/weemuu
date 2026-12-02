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
// Nothing here reaches Paperclip (tests/repo.test.ts).
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import type { Live } from "../chat/live.ts";
import { roleById } from "../roles.ts";
import { isAgentMode, type AgentMode } from "../runs/mode.ts";
import type { RunProfile } from "../runs/args.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import type { RunStore } from "../runs/store.ts";
import { TrailBuilder } from "./trail.ts";
import { scopeWords, type ItemView, type LeanItems } from "./items.ts";
import { OWNER, projectWhere, threadWhere, type Who as Viewer } from "./who-may.ts";
import { chatSystem, doingOf, promptFor, replyOf, STOP_WORDS, stopOf, stopWords, titleFrom, type ClaudeUsers, type StopKind, type ToolFold, addressee } from "./chat-reply.ts";

export const MAX_MESSAGE = 8000;
export const MAX_TITLE = 120;
export const MAX_MEMBERS = 6;
/** Weemuu↔Weemuu threads: an owner thread is level 0, an ask from it 1, an ask from that 2. */
export const MAX_ASK_DEPTH = 2;
export const ASK_TIMEOUT_MS = 5 * 60_000;
const LIST_LIMIT = 300;
const TASK_REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Tools a thread's run reads with, when its project is readable and cloned. */
const READ_TOOLS = ["Read", "Glob", "Grep"];

export class ChatError extends Error {
  readonly code: "not_found" | "bad_input" | "replying" | "read_only" | "no_member" | "no_thread" | "too_deep" | "loop" | "no_answer" | "off" | "owner_only";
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
  kind: "text" | "ask" | "stop" | "note";
  text: string;
  /** A stop line's kind. */
  stop: StopKind | null;
  at: string;
  tools: ToolFold | null;
  ask: { chatId: string; from: Who; to: Who; status: "working" | "answered" | "no_answer"; messages: number } | null;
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
  timeoutMs: number;
  askTimeoutMs?: number;
  /** Weemuu's agent tools a thread's run gets (agent-tools names.ts LEAN_CHAT_TOOLS). */
  tools: readonly string[];
  /** A project's clone to read in, when its access allows; null: an empty folder. */
  cwdFor?: (projectId: string) => Promise<string | null>;
  /** Needs you (lean/items.ts): a thread's cards, and a done task's Allows ending. */
  items?: Pick<LeanItems, "ofChat" | "endScope"> | null;
  /** Whether this Weemuu's turn in this thread is its task's work (lean/gate.ts runFor). */
  runFor?: (chatId: string, agentId: string) => Promise<TurnRun | null>;
  /** How long resume() waits for a reply in flight before it gives up (ms). */
  resumeWaitMs?: number;
  log?: (line: string) => void;
  /** Whose Claude Code runs use, for the stop line "Claude Code isn't installed for <user>". */
  claudeUsers?: ClaudeUsers | null;
}

type AgentRow = { id: string; name: string; role: string; face: Face; mode: AgentMode; model: string | null; personality: string; values: string; skills: string[]; stage: string; paused: boolean };
type ChatRow = { id: string; title: string; titled: boolean; project_id: string | null; task_ref: string | null; mode: AgentMode | null; closed_at: Date | null; parent_chat_id: string | null; peer_agent_id: string | null; started_by: string | null };

const roleText = (role: string) => roleById(role)?.label ?? role;
const who = (a: { id: string; name: string; role: string; face?: Face }): Who => ({ id: a.id, name: a.name, role: roleText(a.role), face: a.face ?? null });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const str = (v: unknown, field: string, max: number, min = 1): string => {
  if (typeof v !== "string" || v.trim().length < min || v.length > max) throw new ChatError("bad_input", field);
  return v.trim();
};

/** What a resumed Weemuu is told: the owner's answer to its ask, and what to do now. */
export function resumeText(item: ItemView, outcome: "yes" | "no"): string {
  const a = item.answer ?? {};
  const said = a.note ? ` They said: "${clip(oneLine(a.note), 600)}"` : "";
  const server = String(item.payload.server ?? "the server");
  const scope = scopeWords(String(item.payload.scope ?? ""));
  switch (item.kind) {
    case "access":
      return outcome === "yes"
        ? `The owner allowed your changes on ${server} for ${scope}.${said} Go on now: run them with the ssh tool, then tell the owner in a line or two what you changed and how it went. Further changes on ${server} for ${scope} don't ask again.`
        : `The owner said no to changes on ${server}.${said} Don't run them or try another way in. Tell the owner in one line what you'll do instead.`;
    case "question":
      return `The owner answered your question "${clip(item.title, 200)}": ${clip(oneLine(a.choice ?? a.text ?? ""), 2000)}.${said} Go on with that.`;
    case "plan":
      return outcome === "yes" ? `The owner OK'd your plan "${clip(item.title, 200)}".${said} Go on with it.` : `The owner said no to your plan "${clip(item.title, 200)}".${said} Don't start it. Ask what they want instead, in one line.`;
    case "result_to_review":
    case "ship":
      return outcome === "yes" ? `The owner took your hand-in "${clip(item.title, 200)}".${said}` : `The owner sent your hand-in back: "${clip(item.title, 200)}".${said} Work on what they said, commit, and hand in again.`;
    case "proposal":
      return outcome === "yes" ? `The owner said yes to your proposal "${clip(item.title, 200)}": it is a task now.${said} Go on with what you were doing.` : `The owner said no to your proposal "${clip(item.title, 200)}".${said} Go on with what you were doing.`;
    case "lesson":
      return outcome === "yes" ? `The owner took your lesson "${clip(String(item.payload.text ?? item.title), 300)}": every run reads it from now on.${said}` : `The owner sent your lesson back: "${clip(String(item.payload.text ?? item.title), 300)}".${said} If it still holds, propose it again in better words; otherwise go on with your work.`;
    case "design_pick":
      return `The owner picked "${clip(String(((item.payload.options ?? []) as { id?: unknown; title?: unknown }[]).find((o) => o?.id === a.choice)?.title ?? a.choice ?? ""), 200)}" for "${clip(item.title, 200)}".${said} Go on with that one.`;
    default:
      return `The owner answered "${clip(item.title, 200)}": ${outcome}.${said}`;
  }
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
    const r = (await q<ChatRow>(`SELECT id, title, titled, project_id, task_ref, mode, closed_at, parent_chat_id, peer_agent_id, started_by FROM ${s}.chat c WHERE c.id = $1 AND ${threadWhere(viewer, args, { schema: s })}`, args))[0];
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
      id: string; title: string; project_id: string | null; project_name: string | null; task_ref: string | null; pinned: boolean; closed: boolean; peer_agent_id: string | null;
      members: { id: string; name: string; role: string; face: Face }[] | null; last_author: string | null; last_name: string | null; last_member: string | null; last_person: string | null; last_kind: string | null; last_body: string | null; last_at: Date | null;
      waiting_title: string | null; unread: boolean; working_id: string | null; working_name: string | null; at: Date;
    }>(
      `SELECT c.id, c.title, c.project_id, p.name AS project_name, c.task_ref, ${mark.pinned} AS pinned, c.closed_at IS NOT NULL AS closed, c.peer_agent_id, c.last_activity_at AS at,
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
        WHERE (${where}) AND ${seen}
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
         FROM ${s}.project p WHERE ${projectWhere(viewer, projectArgs, { schema: s, id: "p.id" })} ORDER BY p.name, p.id`,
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
    const r = await q<{ id: string; author: ThreadMessage["author"]; agent_id: string | null; name: string | null; role: string | null; face: Face; member_id: string | null; person: string | null; kind: ThreadMessage["kind"]; body: string; tools: ToolFold | null; ask_chat_id: string | null; created_at: Date; ask_members: { id: string; name: string; role: string; face: Face }[] | null; ask_peer: string | null; ask_count: number | null; ask_answered: boolean | null; ask_running: boolean | null }>(
      `SELECT m.id, m.author, m.agent_id, a.name, a.role, a.face, m.member_id, pm.name AS person, m.kind, m.body, m.tools, m.ask_chat_id, m.created_at,
              (SELECT json_agg(json_build_object('id', x.id, 'name', x.name, 'role', x.role, 'face', x.face) ORDER BY cm.position) FROM ${s}.chat_member cm JOIN ${s}.agent x ON x.id = cm.agent_id WHERE cm.chat_id = m.ask_chat_id) AS ask_members,
              ac.peer_agent_id AS ask_peer,
              (SELECT count(*)::int FROM ${s}.message WHERE chat_id = m.ask_chat_id) AS ask_count,
              EXISTS (SELECT 1 FROM ${s}.message WHERE chat_id = m.ask_chat_id AND author = 'agent' AND agent_id = ac.peer_agent_id) AS ask_answered,
              EXISTS (SELECT 1 FROM ${s}.run WHERE chat_id = m.ask_chat_id AND status = 'running') AS ask_running
         FROM ${s}.message m LEFT JOIN ${s}.agent a ON a.id = m.agent_id LEFT JOIN ${s}.member pm ON pm.id = m.member_id LEFT JOIN ${s}.chat ac ON ac.id = m.ask_chat_id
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
        stop,
        at: m.created_at.toISOString(),
        tools: m.tools,
        ask,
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
    return {
      thread: { ...row, unread: false, mode: c.mode, agentMode: ms[0]?.mode ?? "manual", readOnly: !!c.closed_at || !!c.peer_agent_id, parent },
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

  async function addMessage(m: { chatId: string; author: ThreadMessage["author"]; agentId?: string | null; memberId?: string | null; kind?: "text" | "ask" | "stop" | "note"; body: string; runId?: string | null; tools?: ToolFold | null; askChatId?: string | null }) {
    const r = (await q<{ id: string; created_at: Date }>(
      `INSERT INTO ${s}.message (chat_id, author, agent_id, member_id, kind, body, run_id, tools, ask_chat_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, created_at`,
      [m.chatId, m.author, m.agentId ?? null, m.memberId ?? null, m.kind ?? "text", clip(m.body, 20_000), m.runId ?? null, m.tools ? JSON.stringify(m.tools) : null, m.askChatId ?? null],
    ))[0]!;
    await q(`UPDATE ${s}.chat SET last_activity_at = now() WHERE id = $1`, [m.chatId]);
    return r;
  }

  /** A person's message (the owner's, or a member's or admin's under their own id); the Weemuu it is for answers in the background. */
  async function post(id: string, body: Record<string, unknown>, viewer: Viewer = OWNER) {
    const c = await chatRow(id, viewer);
    if (c.closed_at || c.peer_agent_id) throw new ChatError("read_only");
    const text = str(body.text, "text", MAX_MESSAGE);
    if (!d.runner || !d.runs) throw new ChatError("off");
    if (replying.has(id)) throw new ChatError("replying");
    const ms = await members(id);
    // to "host": the owner took "Duuni answers this one" away in the composer, so the thread's first Weemuu answers.
    const to = body.to === "host" ? (ms[0] ?? null) : addressee(text, ms);
    if (!to) throw new ChatError("no_member");
    replying.set(id, { id: to.id, name: to.name });
    try {
      const firstPerson = !(await q(`SELECT 1 FROM ${s}.message WHERE chat_id = $1 AND author IN ('owner', 'member') LIMIT 1`, [id])).length;
      const owner = viewer.role === "owner";
      const m = await addMessage({ chatId: id, author: owner ? "owner" : "member", memberId: owner ? null : viewer.memberId, body: text });
      if (!c.titled && firstPerson) await q(`UPDATE ${s}.chat SET title = $2 WHERE id = $1`, [id, titleFrom(text)]);
      await markSeen(id, viewer);
      const name = owner ? null : ((await q<{ name: string }>(`SELECT name FROM ${s}.member WHERE id = $1`, [viewer.memberId]))[0]?.name ?? "");
      // The Weemuu hears the owner as "You", and anyone else by their name.
      void reply(c, to, text, name ?? "You").catch((e: unknown) => d.log?.(`chat reply failed: ${(e as Error).name}`));
      const person: Person = owner ? { id: null, name: await ownerName(), you: true } : { id: viewer.memberId, name: name ?? "", you: true };
      return { message: { id: m.id, author: owner ? ("owner" as const) : ("member" as const), agent: null, person, kind: "text" as const, text, stop: null, at: m.created_at.toISOString(), tools: null, ask: null } };
    } catch (e) {
      replying.delete(id);
      throw e;
    }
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
  async function reply(c: ChatRow, to: AgentRow, text: string, from: string, o: { timeoutMs?: number } = {}): Promise<{ text: string | null; stop: StopKind | null }> {
    replying.set(c.id, { id: to.id, name: to.name });
    d.live.begin(key(c.id));
    let dir: string | null = null;
    try {
      const ms = await members(c.id);
      const me = ms.find((m) => m.id === to.id);
      if (!me || !d.runner || !d.runs) throw new Error("no member or runner");
      const fresh = (await q<ChatRow>(`SELECT id, title, titled, project_id, task_ref, mode, closed_at, parent_chat_id, peer_agent_id, started_by FROM ${s}.chat WHERE id = $1`, [c.id]))[0] ?? c;
      const first = !me.session_id;
      const context = await contextOf(fresh, ms, first);
      dir = await mkdtemp(join(tmpdir(), "weemuu-chat-"));
      // The task's work, when this is its Weemuu in its thread while it is doing (part 7).
      const work = runFor && !fresh.peer_agent_id ? await runFor(c.id, me.id).catch((e: unknown) => (d.log?.(`task turn refused: ${(e as Error).message}`), null)) : null;
      const clone = work ? null : fresh.project_id && d.cwdFor ? await d.cwdFor(fresh.project_id).catch(() => null) : null;
      const cwd = work?.cwd ?? clone ?? dir;
      const team = (await agentsBy(null)).map((a) => a.name);
      // The run's own allow list: its agent tools, and reading the project's clone when it has one.
      const settings = join(dir, "settings.json");
      await writeFile(settings, JSON.stringify({ permissions: { allow: [...d.tools.map((t) => `mcp__crew__${t}`), ...(clone ? READ_TOOLS : [])] } }), { mode: 0o600 });
      const session = { id: me.session_id ?? randomUUID(), resume: !!me.session_id };
      // A session made under the other sandbox setting starts fresh in the runner: then it reads the whole context.
      const freshPrompt = me.session_id ? promptFor({ first: true, context: await contextOf(fresh, ms, true), from, text }) : undefined;
      const started = Date.now();
      let rest = "";
      const trail = new TrailBuilder();
      const system = chatSystem({ name: me.name, role: roleText(me.role), team, peer: !!fresh.peer_agent_id });
      const mode = work?.mode ?? fresh.mode;
      const { runId, done } = await d.runner.start({
        agent: { id: me.id, mode: me.mode, model: me.model, personality: me.personality, values: me.values, skills: me.skills },
        kind: work ? "task" : fresh.peer_agent_id ? "ask_agent" : "chat",
        prompt: promptFor({ first, context, from, text }),
        ...(freshPrompt ? { freshPrompt } : {}),
        system: work ? `${system}\n\n${work.system}` : system,
        cwd,
        session,
        tools: work?.tools ?? d.tools,
        profile: work?.profile ?? { args: ["--restricted", "--tools", clone ? READ_TOOLS.join(",") : "", "--setting-sources", "", "--settings", settings, "--include-partial-messages"] },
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
      if (stop) {
        await addMessage({ chatId: c.id, author: "weemuu", kind: "stop", body: stop, runId });
        return { text: null, stop };
      }
      // Claude keeps sessions per OS user: the sandbox switch made this one start fresh, and the thread says so, quietly.
      if (r.freshSession) await addMessage({ chatId: c.id, author: "weemuu", kind: "note", body: `${me.name} started fresh (sandbox switched)`, runId });
      await addMessage({ chatId: c.id, author: "agent", agentId: me.id, body: got.text!, runId, tools: got.tools });
      if (r.freshSession) await q(`UPDATE ${s}.chat_member SET session_id = $3 WHERE chat_id = $1 AND agent_id = $2`, [c.id, me.id, r.freshSession]);
      else if (!me.session_id) await q(`UPDATE ${s}.chat_member SET session_id = $3 WHERE chat_id = $1 AND agent_id = $2`, [c.id, me.id, session.id]);
      return { text: got.text, stop: null };
    } catch (e) {
      d.log?.(`chat turn failed: ${(e as Error).name}`);
      await addMessage({ chatId: c.id, author: "weemuu", kind: "stop", body: "failed" }).catch(() => undefined);
      return { text: null, stop: "failed" };
    } finally {
      replying.delete(c.id);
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
   * session, told the answer in Weemuu's words. Waits for a reply in flight to end first.
   */
  async function resume(item: ItemView, outcome: "yes" | "no"): Promise<void> {
    if (!item.chatId || !item.agent || !d.runner || !d.runs) return;
    const c = await chatRow(item.chatId).catch(() => null);
    if (!c || c.closed_at) return;
    const deadline = Date.now() + (d.resumeWaitMs ?? 10 * 60_000);
    while (replying.has(c.id)) {
      if (Date.now() > deadline) return d.log?.("chat resume gave up: a reply stayed in flight");
      await new Promise((r) => setTimeout(r, 250));
    }
    const me = (await members(c.id)).find((m) => m.id === item.agent!.id);
    if (!me) return;
    await reply(c, me, resumeText(item, outcome), "Weemuu");
  }

  /**
   * Weemuu's own word to a member (part 7: the gate starting a task, or going on after a
   * restart): that member's turn, in the background, once the thread's reply in flight is done.
   */
  async function turn(chatId: string, agentId: string, text: string): Promise<void> {
    const c = await chatRow(chatId);
    if (c.closed_at) throw new ChatError("read_only");
    if (!d.runner || !d.runs) throw new ChatError("off");
    if (replying.has(chatId)) throw new ChatError("replying");
    const me = (await members(chatId)).find((m) => m.id === agentId);
    if (!me) throw new ChatError("no_member");
    replying.set(chatId, { id: me.id, name: me.name });
    void reply(c, me, clip(text, MAX_MESSAGE * 2), "Weemuu").catch((e: unknown) => d.log?.(`task turn failed: ${(e as Error).name}`));
  }

  /** The gate is built after the threads (it starts its turns here): it says which turns are task work. */
  const setRunFor = (f: NonNullable<ChatDeps["runFor"]>) => void (runFor = f);

  /** The live route's check: the thread's live key, if `viewer` may see it (else not_found). */
  const liveOf = async (id: string, viewer: Viewer = OWNER) => key((await chatRow(id, viewer)).id);

  return { list, thread, create, patch, post, ask, closeTask, resume, turn, setRunFor, liveKey: key, liveOf };
}

export type LeanChats = ReturnType<typeof createLeanChats>;
