// A Weemuu's question in one place (plan "Questions", 28 Nov): the pure parts of its card. The
// card is in the project chat; Needs you, the record and the asker's own chat only point to it.
// What it shows comes from crew-server's GET /api/questions/<item> (questions/questions.ts).
import { shortAge } from "./queue-view.ts";

export type QuestionAction = "connect_read" | "make_free" | "go_without" | "answer_text";
export interface QuestionOption {
  label: string;
  detail?: string;
  action?: QuestionAction;
  target?: string;
  suggested?: true;
}
export interface QuestionTouch {
  kind: "repo" | "project" | "server" | "design" | "task";
  ref: string;
  state: "reads" | "cant_read" | null;
  projectId: string | null;
  title?: string;
  /** A repo Weemuu's GitHub connection sees that is no Weemuu project yet. */
  connected?: true;
}
export type QuestionChat = { kind: "project"; id: string; name: string } | { kind: "lead"; agentId: string; name: string };
export interface QuestionView {
  itemId: string;
  status: "waiting" | "answered" | "closed";
  asker: { id: string; name: string } | null;
  name: string | null;
  work: string | null;
  taskTitle: string | null;
  taskId: string | null;
  project: { id: string; name: string } | null;
  /** Where its card is: the project chat, or the owner's chat with the Tech Lead when its task has no project. */
  chat?: QuestionChat | null;
  askedAt: string;
  question: string;
  why: string;
  structured: boolean;
  options: QuestionOption[];
  suggestedBy: string | null;
  touches: QuestionTouch[];
  answer: { option: number | null; label: string; action: string; text: string; at: string; undoUntil: string; undoable: boolean } | null;
  confirm: string | null;
  lead: { id: string; name: string } | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown) => typeof v === "string";

export function isQuestionView(v: unknown): v is QuestionView {
  if (!isObj(v)) return false;
  return (
    str(v.itemId) &&
    (v.status === "waiting" || v.status === "answered" || v.status === "closed") &&
    str(v.question) &&
    str(v.why) &&
    str(v.askedAt) &&
    typeof v.structured === "boolean" &&
    Array.isArray(v.options) &&
    v.options.every((o) => isObj(o) && str(o.label)) &&
    Array.isArray(v.touches) &&
    v.touches.every((t) => isObj(t) && str(t.kind) && str(t.ref)) &&
    (v.answer === null || (isObj(v.answer) && str(v.answer.label) && str(v.answer.at)))
  );
}

/** The body of GET/POST /api/questions/<item>, or null. */
export const questionOf = (body: unknown): QuestionView | null => {
  const q = isObj(body) ? body.question : null;
  return isQuestionView(q) ? q : null;
};

/** An agent's question (ask_owner): these get the new card. */
export const isQuestionItem = (i: { kind: string; sourceId?: string | null }) => i.kind === "always_ask" && !!i.sourceId?.startsWith("ask_owner:");

/** "waiting 15 h", or "asked 15 h ago" once answered. */
export function waitWords(q: Pick<QuestionView, "askedAt" | "status">, now: number): string {
  const age = shortAge(q.askedAt, now);
  if (q.status !== "waiting") return age === "now" ? "asked just now" : `asked ${age} ago`;
  return age === "now" ? "waiting since just now" : `waiting ${age}`;
}

/** Needs you's line under the question: "WEE-16.1 · Design library · waiting 15 h". */
export function metaParts(q: QuestionView, now: number): { name: string | null; rest: string } {
  return { name: q.name, rest: [q.project?.name ?? null, waitWords(q, now)].filter(Boolean).join(" · ") };
}

/** The card's head: "Feeni asks · WEE-16.1 · waiting 15 h" (name in mono, as a part). */
export function askedParts(q: QuestionView, now: number): { who: string; name: string | null; rest: string } {
  return { who: `${q.asker?.name ?? "A Weemuu"} asks`, name: q.name, rest: waitWords(q, now) };
}

/** HH:MM in the viewer's time. */
export function clockOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** The folded card: "You chose: give Feeni read access · 09:35", or the owner's own words. */
export function chosenText(q: QuestionView): string {
  const a = q.answer;
  if (!a) return "";
  const what = a.option === null ? `You answered: “${a.label.length > 60 ? `${a.label.slice(0, 59)}…` : a.label}”` : `You chose: ${a.label.charAt(0).toLowerCase()}${a.label.slice(1)}`;
  const at = clockOf(a.at);
  return at ? `${what} · ${at}` : what;
}

/**
 * The chat with the question's card in view and the reply bar about it: the project chat, or, when
 * its task has no project, the owner's chat with the Tech Lead. `chat` is the card's (GET
 * /api/questions) or the item's from Needs you (/api/queue: { kind: "agent", id } is the lead's chat).
 */
export function questionChatHref(q: Pick<QuestionView, "itemId" | "project" | "name"> & { chat?: QuestionChat | { kind: string; id?: string; name?: string } | null | undefined }): string {
  const c = q.chat;
  // The project the question's work is in now (a move after the question changes its chat), else the name's.
  const project = c?.kind === "project" && "id" in c && c.id ? { id: c.id } : q.project;
  if (project) return `/chat.html?project=${encodeURIComponent(project.id)}&q=${encodeURIComponent(q.itemId)}`;
  const lead = c?.kind === "lead" && "agentId" in c ? c.agentId : c?.kind === "agent" && "id" in c ? c.id : null;
  if (lead) return `/chat.html?agent=${encodeURIComponent(lead)}&q=${encodeURIComponent(q.itemId)}`;
  return q.name ? `/n.html?${encodeURIComponent(q.name)}` : `/queue.html#${encodeURIComponent(q.itemId)}`;
}

/**
 * Where a chip goes: a task to its record; a repo or project Weemuu knows to the chat where read
 * access is given. A connected repo that is no project yet has nowhere to go: the Tech Lead makes it one.
 */
export function touchHref(t: QuestionTouch): string | null {
  if (t.kind === "task") return `/n.html?${encodeURIComponent(t.ref.toUpperCase())}`;
  if ((t.kind === "repo" || t.kind === "project") && t.projectId) return `/chat.html?project=${encodeURIComponent(t.projectId)}#give`;
  if (t.connected) return null;
  if (t.kind === "repo" || t.kind === "project") return "/connections.html";
  return null;
}

/** A chip's state in words, with its mark. */
export function touchState(t: QuestionTouch): { mark: string; words: string } | null {
  if (t.state === "cant_read" && t.connected) return { mark: "✕", words: "connected, not a Weemuu project yet" };
  if (t.state === "cant_read") return { mark: "✕", words: "can't read" };
  if (t.state === "reads") return { mark: "✓", words: "reads" };
  return null;
}

/** The line beside an option: "Duuni suggests · read only, this repo" on the suggested one. */
export function optionNote(q: QuestionView, o: QuestionOption): string {
  const who = o.suggested && q.suggestedBy ? `${q.suggestedBy} suggests` : "";
  return [who, o.detail ?? ""].filter(Boolean).join(" · ");
}

/** A refusal from the questions routes, in the server's words when it sent some. */
export function questionError(status: number, body: unknown): string {
  const m = isObj(body) && str(body.message) ? (body.message as string) : null;
  if (m) return m;
  if (status === 0) return "Weemuu can't be reached. Try again in a moment.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (status === 409) return "This question has changed. Reload to see it.";
  return "Weemuu couldn't take that. Try again in a moment.";
}
