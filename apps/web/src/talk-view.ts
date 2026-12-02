// Asking a Weemuu about something, and the answer coming back where you asked (step 14, the
// owner: "Should report back to the chat I am in"). Pure, so it is tested; talk.ts and the
// record put it on the page.
import type { ChatMessage } from "./chats-view.ts";

/** Where a question goes: a project's chat with its Tech Lead, or a 1:1 chat. */
export type TalkTo = { project: { id: string; name: string } } | { agent: { id: string; name: string } };

/** Where its conversation opens (part 5: chat.html, in that context). */
export const talkHref = (to: TalkTo) => ("project" in to ? `/chat.html?project=${encodeURIComponent(to.project.id)}` : `/chat.html?agent=${encodeURIComponent(to.agent.id)}`);
/** "in a conversation about Photon Scan", or "in a conversation with Duuni". */
export const talkWhere = (to: TalkTo) => ("project" in to ? `in a conversation about ${to.project.name}` : `in a conversation with ${to.agent.name}`);
/** POST /api/chats's body for a word to the lead: a new thread in that context, with the words. */
export const tellBody = (to: TalkTo, leadId: string, text: string) => ({ members: [leadId], ...("project" in to ? { projectId: to.project.id } : {}), text });
/** The thread a tell made, from POST /api/chats's answer, or null. */
export function toldThread(body: unknown): string | null {
  const id = (body as { thread?: { id?: unknown } } | null)?.thread?.id;
  return typeof id === "string" ? id : null;
}

/** A question about PHO-12 says PHO-12, so the thread shows it on the record and in the chat. */
export function aboutText(name: string, text: string): string {
  const t = text.trim();
  return new RegExp(`\\b${name.replace(".", "\\.")}\\b`, "i").test(t) ? t : `${name}: ${t}`;
}

/**
 * The record's own thread: the owner's messages that name it, each with the replies that came
 * after it until the owner wrote again. Read from the chat it lives in, so it is one thread.
 */
export function threadAbout(messages: ChatMessage[], name: string): ChatMessage[] {
  const named = new RegExp(`(^|[^A-Za-z0-9.])${name.replace(".", "\\.")}(?![0-9.]|\\.[0-9])`, "i");
  const out: ChatMessage[] = [];
  let on = false;
  for (const m of messages) {
    if (m.from === "owner") on = named.test(m.text);
    // A row the server says is about this record (a teammate's look on a note, step 7b) counts too.
    const about = typeof m.about === "string" && (m.about === name || name.startsWith(`${m.about}.`));
    if (on || about || (m.from === "agent" && named.test(m.text))) out.push(m);
  }
  return out;
}
