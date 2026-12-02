// What Chats shows, kept apart from the DOM so it can be tested. The shapes are the chat
// service's contract (owner only):
//   GET  /api/chats            → {chats:[{agentId,name,role,lastMessage|null,waiting}]}
//   GET  /api/chats/<agentId>  → {agent:{id,name,role},messages:[…oldest first],replying,replyError}
//   POST /api/chats/<agentId>/messages {text ≤ 4000} → 202 {message}; the reply comes later
// A chat message never starts work: an item in it (a proposal) is answered on its own
// page in "Needs you".

export const MAX_MESSAGE = 4000;

/** weemuu: a line Weemuu wrote itself, such as the pointer after Connect. */
export type From = "owner" | "agent" | "weemuu";
export type LastMessage = { from: From; text: string; at: string };
export type ChatSummary = { agentId: string; name: string; role: string; lastMessage: LastMessage | null; waiting: number };
export type ChatItem = { id: string; kind: string; title: string; status: string };
/** `about`: the task the message is about (PHO-24), as the server keeps it (the reply bar, its card, the brief it asked for). */
/** A name the server checked on send (names/check.ts), as stored with the message. Read as data, drawn with textContent. */
export type SentName = { said: string; start: number; end: number; kind: string | null; id: string | null; name?: string; state: string };
export type ChatMessage = {
  id: string; from: From; text: string; at: string; item: ChatItem | null; about?: string | null; names?: unknown; quotedFrom?: string;
  /** A guest's answer (plan "@ mentions" step 7): who wrote it, by Weemuu's record, never the text. */
  speaker?: { id: string; name: string; role: string };
  addressedTo?: string;
  /** The button under it: "Ask Duuni to make it a task" / "instead" (ask_host), "Make it a step for Formi" (make_step). */
  offer?: "ask_host" | "make_step";
  ask?: { kind: "guest"; from: string };
};
export type ReplyError = "reply_failed" | "reply_timeout" | "claude_signed_out";
export type ChatThread = {
  agent: { id: string; name: string; role: string };
  messages: ChatMessage[];
  replying: boolean;
  /** Set when the last reply failed or timed out; cleared by the next message. */
  replyError?: ReplyError | string | null;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";
const isFrom = (v: unknown): v is From => v === "owner" || v === "agent" || v === "weemuu";

function isLast(v: unknown): v is LastMessage | null {
  return v === null || (isObj(v) && isFrom(v.from) && isStr(v.text) && isStr(v.at));
}

function isSummary(v: unknown): v is ChatSummary {
  return isObj(v) && isStr(v.agentId) && isStr(v.name) && isStr(v.role) && isLast(v.lastMessage) && typeof v.waiting === "number";
}

export function isChatList(v: unknown): v is { chats: ChatSummary[] } {
  return isObj(v) && Array.isArray(v.chats) && v.chats.every(isSummary);
}

function isItem(v: unknown): v is ChatItem | null {
  return v === null || (isObj(v) && isStr(v.id) && isStr(v.kind) && isStr(v.title) && isStr(v.status));
}

export function isMessage(v: unknown): v is ChatMessage {
  return isObj(v) && isStr(v.id) && isFrom(v.from) && isStr(v.text) && isStr(v.at) && isItem(v.item ?? null) && (v.about === undefined || v.about === null || isStr(v.about));
}

export function isChatThread(v: unknown): v is ChatThread {
  if (!isObj(v) || !isObj(v.agent) || !Array.isArray(v.messages) || typeof v.replying !== "boolean") return false;
  const a = v.agent;
  if (v.replyError !== undefined && v.replyError !== null && !isStr(v.replyError)) return false;
  return isStr(a.id) && isStr(a.name) && isStr(a.role) && v.messages.every(isMessage);
}

/** Chats with something waiting for the owner go on top, as in the designs. */
export function splitChats(chats: ChatSummary[]): { waiting: ChatSummary[]; rest: ChatSummary[] } {
  return { waiting: chats.filter((c) => c.waiting > 0), rest: chats.filter((c) => c.waiting <= 0) };
}

export function previewText(c: ChatSummary): string {
  if (c.waiting > 0) return c.waiting === 1 ? "1 thing waits for you" : `${c.waiting} things wait for you`;
  if (!c.lastMessage) return "No messages yet";
  return c.lastMessage.from === "owner" ? `You: ${c.lastMessage.text}` : c.lastMessage.text;
}

export const chatHref = (agentId: string) => `/chat.html?agent=${encodeURIComponent(agentId)}`;
export const agentIdFrom = (search: string) => new URLSearchParams(search).get("agent") ?? "";

/** "09:21" today, "Sat" within the last week, "2 Nov" before that. */
export function timeText(iso: string, now: number, timeZone?: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const tz = timeZone ? { timeZone } : {};
  const day = (t: number) => new Intl.DateTimeFormat("en-CA", { ...tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
  if (day(at) === day(now)) return new Intl.DateTimeFormat("en-GB", { ...tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  if (now - at < 6 * 24 * 3600_000 && at <= now) return new Intl.DateTimeFormat("en-GB", { ...tz, weekday: "short" }).format(at);
  return new Intl.DateTimeFormat("en-GB", { ...tz, day: "numeric", month: "short" }).format(at);
}

/**
 * A message's time in the chat: "14:05" today, "Yesterday, 14:05", "12 Nov, 14:05" this
 * year, "12 Nov 2025, 14:05" before. In the reader's own time zone.
 */
export function stampText(iso: string, now: number, timeZone?: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const tz = timeZone ? { timeZone } : {};
  const day = (t: number) => new Intl.DateTimeFormat("en-CA", { ...tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
  const time = new Intl.DateTimeFormat("en-GB", { ...tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  if (day(at) === day(now)) return time;
  // Noon today less a day is yesterday, whatever the clock change.
  if (day(at) === day(now - 24 * 3600_000)) return `Yesterday, ${time}`;
  const year = (t: number) => new Intl.DateTimeFormat("en-GB", { ...tz, year: "numeric" }).format(t);
  const date = new Intl.DateTimeFormat("en-GB", { ...tz, day: "numeric", month: "short", ...(year(at) === year(now) ? {} : { year: "numeric" }) }).format(at);
  return `${date}, ${time}`;
}

export const whoText = (from: From, name: string) => (from === "owner" ? "You" : from === "weemuu" ? "Weemuu" : name);
export const writingText = (name: string) => `${name} is writing…`;

/** When the last reply failed or timed out (and none is on its way): say so. */
export function replyErrorText(t: { agent: { name: string }; replying: boolean; replyError?: string | null }): string | null {
  if (!t.replyError || t.replying) return null;
  if (t.replyError === "claude_signed_out") return `${t.agent.name} couldn't reply: Claude isn't signed in on this server. Your message is kept; send it again once Claude is connected.`;
  return `${t.agent.name}'s reply didn't come. Try again.`;
}

const CONNECT_CLAUDE = { label: "Connect Claude", href: "/setup.html#claude" };

/** The one thing to do about a failed reply, when there is one. */
export function replyAction(t: { replying: boolean; replyError?: string | null }): { label: string; href: string } | null {
  return t.replyError === "claude_signed_out" && !t.replying ? CONNECT_CLAUDE : null;
}

const ITEM_STATE: Record<string, string> = { approved: "Approved", sent_back: "Sent back", dropped: "Dropped" };

/** An item in the chat: still waiting (the card links to its page), or what was decided. */
export function itemState(status: string): { waiting: boolean; text: string } {
  if (status === "waiting") return { waiting: true, text: "Waiting for you" };
  return { waiting: false, text: ITEM_STATE[status] ?? "Answered" };
}

export function checkDraft(draft: string): { ok: true; text: string } | { ok: false; message: string } {
  const text = draft.trim();
  if (!text) return { ok: false, message: "Write a message first." };
  if (text.length > MAX_MESSAGE) return { ok: false, message: `Keep it under ${MAX_MESSAGE} characters.` };
  return { ok: true, text };
}

const codeOf = (body: unknown): unknown => (isObj(body) ? body.error : undefined);
const CHATS_OFF = "Chats are off until setup is finished. Finish it in Set up.";
const UNREACHABLE = "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";
const BOARD_DOWN = "Weemuu couldn't answer just now. Try again in a moment.";

const OFF_ACTIONS: Record<string, { label: string; href: string }> = {
  claude_too_old: { label: "Update Claude", href: "/setup.html#claude" },
  claude_missing: { label: "Set up Claude", href: "/setup.html#claude" },
  claude_unknown: { label: "Check Claude", href: "/setup.html#claude" },
  no_company: { label: "Finish setup", href: "/setup.html" },
};

/** Why chats are off, in crew-server's own sentence when it sends one, and the one thing to do. */
function chatsOff(body: unknown): { text: string; signIn: false; action?: { label: string; href: string } } {
  const b = isObj(body) ? body : {};
  const text = typeof b.message === "string" && b.message.trim() ? b.message.trim() : CHATS_OFF;
  const action = typeof b.reason === "string" ? OFF_ACTIONS[b.reason] : undefined;
  return action ? { text, signIn: false, action } : { text, signIn: false };
}

/** Why the list or a chat couldn't load, and one thing to do about it when there is one. */
export function chatsError(status: number, body: unknown): { text: string; signIn: boolean; action?: { label: string; href: string } } {
  if (status === 401) return { text: "You're signed out.", signIn: true };
  if (status === 503 || codeOf(body) === "chats_off") return chatsOff(body);
  // A wrong link: trying again won't help, so the way on is Chat.
  // A thread that isn't there, or isn't theirs to see (the same 404, part 8b), is said the same way.
  if (status === 404) return { text: "This conversation isn't here. The link may be wrong.", signIn: false, action: { label: "Open Chat", href: "/chat.html" } };
  if (status === 502) return { text: BOARD_DOWN, signIn: false };
  if (status === 0) return { text: UNREACHABLE, signIn: false };
  return { text: "Something went wrong. Try again.", signIn: false };
}

/** The one thing to do about a send that didn't go, when there is one in Weemuu. */
export function sendAction(body: unknown): { label: string; href: string } | null {
  const code = codeOf(body);
  if (code === "claude_signed_out") return CONNECT_CLAUDE;
  return code === "agent_paused" ? { label: "Needs you", href: "/queue.html" } : null;
}

/** Why a message didn't go. The draft is kept, so it can be sent again. */

export function sendError(status: number, body: unknown, name: string): string {
  const code = codeOf(body);
  if (status === 0) return UNREACHABLE;
  if (code === "agent_paused") return `${name} is paused, so ${name} can't chat right now. Open Now to see why, and to resume.`;
  if (code === "agent_setting_up") return `${name} is still being set up. Send it again in a moment.`;
  if (code === "claude_signed_out") return `Claude isn't signed in on this server, so ${name} can't reply. Your message is still here: connect Claude, then send it.`;
  if (code === "replying" || status === 409) return `${name} is still writing. Send yours when the reply is in.`;
  if (code === "paperclip_unreachable" || status === 502) return `${BOARD_DOWN} Your message is still here.`;
  if (code === "budget_stopped") return "Chat is stopped: this month's limit is reached. It opens again when the month resets, or raise the monthly limit in Set up, under Your company and goals.";
  if (code === "chat_limit" || status === 429) return "You've reached today's chat limit. Chats open again tomorrow.";
  if (status === 401) return "You're signed out. Sign in and send it again.";
  if (code === "not_found" || status === 404) return `${name} isn't on your team any more.`;
  if (code === "chats_off" || status === 503) return chatsOff(body).text;
  if (code === "origin_not_allowed") return "Weemuu refused this page's request. Open Weemuu from its usual address and try again.";
  return "Your message didn't go. Try again.";
}
