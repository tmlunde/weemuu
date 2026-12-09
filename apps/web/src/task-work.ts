// A task's work on its record (part 7): its Weemuu's turns in the task's thread, each with its
// steps folded to one line, and the turn in flight live, with the same trail component as Chat
// (run-trail.ts, live-reply.ts). It reads the thread (GET /api/chats/:id) and, while a turn is
// in flight, its live stream; then reads the thread again. Agent words with textContent only.
import { avatar } from "@workforce/ui";
import "./chat-thread.css";
import "./run-trail.css";
import { foldText, isThread, threadHref, type Thread } from "./chat-view.ts";
import { followThread } from "./follow.ts";
import { liveReply, type LiveReply } from "./live-reply.ts";
import { request } from "./request.ts";
import { longRead, richText } from "./rich-text.ts";
import { runTrail } from "./run-trail.ts";
import { trailFrom, type TrailItem } from "./run-trail-view.ts";
import { h } from "./work-parts.ts";

/**
 * The work section: what the Weemuu did on the task, and what it does now. `running`: what the
 * record knew; `onChange`: a turn started or ended since, so the record reads its state again.
 */
export function taskWork(chatId: string, running: boolean, onChange: () => void, o: { talk?: boolean; onTrail?: (items: TrailItem[]) => void } = {}): HTMLElement {
  const log = h("ol", "chat-log record-work__log");
  log.setAttribute("aria-label", "Its turns on this task");
  const box = h("div", "record-work__box", [log]);
  const open = h("a", "record-work__open", ["Open the conversation"]);
  open.href = threadHref(chatId);
  const head = h("h2", "record__h", [o.talk ? "Conversation" : "The work"]);
  head.id = "record-the-work";
  const section = h("section", "record__section record-work", [head, box, ...(o.talk ? [sayBox(chatId, () => void read())] : []), h("p", "record__muted", [open])]);
  section.setAttribute("aria-labelledby", head.id);
  const follow = followThread(box);
  let live: LiveReply | null = null;
  let wasReplying = running;
  /** The newest turn drawn: a new one means a run ended, however short (between two reads). */
  let lastTurn: string | null | undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** What was drawn last: a read that brings nothing new leaves the log alone (no flicker while a reply comes). */
  let drawnKey: string | null = null;

  const draw = (t: Thread) => {
    // The task page (o.talk) is where the owner talks too: their words in the thread, theirs on the right.
    const turns = o.talk ? t.messages : t.messages.filter((m) => m.author !== "owner");
    const key = `${turnsKey(turns)}#${t.running ? "on" : ""}`;
    if (key !== drawnKey) {
    drawnKey = key;
    // The reply being written lives in the log too (live-reply.ts): kept across a redraw, not lost.
    const writing = log.querySelector<HTMLElement>(".chat-msg--live");
    log.replaceChildren(
      ...turns.map((m) => {
        const li = h("li", `chat-msg chat-msg--${m.author}`);
        if (m.tools) li.append(runTrail(trailFrom(m.tools.items), { live: false, summary: foldText(m.tools) }));
        const name = m.author === "weemuu" ? "Weemuu" : (m.agent?.name ?? "");
        // On the task page the names are seen: who said it, above their words.
        const said = o.talk ? h("span", "tp-who", [name]) : h("span", "sr-only", [`${name}: `]);
        li.append(m.author === "agent" ? h("div", longRead(m.text) ? "chat-msg__bubble rich prose" : "chat-msg__bubble rich crew-hand crew-hand--ink", [said, ...richText(m.text)]) : m.author === "owner" ? (longRead(m.text) ? h("div", "chat-msg__bubble rich prose", [h("span", "sr-only", ["You: "]), ...richText(m.text)]) : h("p", "chat-msg__bubble", [h("span", "sr-only", ["You: "]), m.text])) : h("p", "chat-msg__bubble", [o.talk ? h("span", "tp-who", [name]) : "", m.text]));
        return li;
      }),
    );
    if (!turns.length && !t.running) log.append(h("li", "chat-msg chat-msg--empty", ["Nothing done yet."]));
    if (writing && t.running) log.append(writing);
    }
    // Working is the run table's word (the thread's `running`), as the record's state is: one source.
    const on = t.running ?? null;
    const who = on ? (t.thread.members.find((m) => m.id === on.id) ?? t.thread.members[0]) : null;
    if (who && !live) {
      live = liveReply({ url: `/api/chats/${encodeURIComponent(chatId)}/live`, log, follow, who: { id: who.id, name: who.name, role: who.role }, trail: (items) => {
          const list = trailFrom(items);
          // The task page's face follows the run's steps as they stream (alive-view.ts trailState).
          o.onTrail?.(list);
          return runTrail(list, { live: true });
        },
      });
      box.append(h("div", "record-work__who", [avatar({ name: who.name, role: who.role, id: who.id, size: 24, decorative: true, state: "think" }), live.line]));
    }
    if (on) live?.start();
    else live?.stop();
    const newest = t.messages.at(-1)?.id ?? null;
    if (wasReplying !== !!on || (lastTurn !== undefined && newest !== lastTurn)) onChange();
    wasReplying = !!on;
    lastTurn = newest;
    follow.follow(null);
  };

  const read = async () => {
    const r = await request(`/api/chats/${encodeURIComponent(chatId)}`);
    if (!section.isConnected && timer) return;
    const t = r.status === 200 && isThread(r.body) ? r.body : null;
    if (t) draw(t);
    // A turn on its way (an answer just given, a start) is read often until its run opens: the
    // thread's `replying` only sets the pace here, never the state.
    timer = setTimeout(() => void read(), wasReplying || t?.replying ? 1000 : 6000);
  };
  void read();
  return section;
}

/** The turns as drawn: ids, lengths and tool counts, so an unchanged read draws nothing. */
export function turnsKey(turns: readonly { id: string; text: string; tools?: { items: unknown[] } | null }[]): string {
  return turns.map((m) => `${m.id}:${m.text.length}:${m.tools?.items.length ?? 0}`).join("|");
}

/**
 * The box to write in, under the conversation (POST /api/chats/:id/messages): what the owner says
 * goes to the task's thread, the way Chat sends it. "Say what to change" fills it (id tp-say).
 */
function sayBox(chatId: string, sent: () => void): HTMLElement {
  const label = h("label", "sr-only", ["Write to the team"]);
  const text = h("textarea", "") as HTMLTextAreaElement;
  text.id = "tp-say";
  label.setAttribute("for", text.id);
  text.rows = 2;
  text.maxLength = 4000;
  text.placeholder = "Write to the team…";
  const send = h("button", "pill pill--primary", ["Send"]) as HTMLButtonElement;
  send.type = "submit";
  const said = h("p", "tp-say__said");
  said.setAttribute("role", "status");
  const form = h("form", "tp-say", [label, text, send]);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = text.value.trim();
    if (!body) return text.focus();
    send.disabled = true;
    const r = await request(`/api/chats/${encodeURIComponent(chatId)}/messages`, { method: "POST", body: { text: body } });
    send.disabled = false;
    if (r.status === 200 || r.status === 202) {
      text.value = "";
      said.textContent = "";
      sent();
      return;
    }
    const m = (r.body as { message?: unknown } | null)?.message;
    said.textContent = typeof m === "string" ? m : `That didn't send (error ${r.status}). Try again.`;
  });
  text.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.requestSubmit();
  });
  return h("div", "tp-say-wrap", [form, said]);
}
