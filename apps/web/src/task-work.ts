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
import { richText } from "./rich-text.ts";
import { runTrail } from "./run-trail.ts";
import { trailFrom } from "./run-trail-view.ts";
import { h } from "./work-parts.ts";

/**
 * The work section: what the Weemuu did on the task, and what it does now. `running`: what the
 * record knew; `onChange`: a turn started or ended since, so the record reads its state again.
 */
export function taskWork(chatId: string, running: boolean, onChange: () => void): HTMLElement {
  const log = h("ol", "chat-log record-work__log");
  log.setAttribute("aria-label", "Its turns on this task");
  const box = h("div", "record-work__box", [log]);
  const open = h("a", "record-work__open", ["Open the conversation"]);
  open.href = threadHref(chatId);
  const head = h("h2", "record__h", ["The work"]);
  head.id = "record-the-work";
  const section = h("section", "record__section record-work", [head, box, h("p", "record__muted", [open])]);
  section.setAttribute("aria-labelledby", head.id);
  const follow = followThread(box);
  let live: LiveReply | null = null;
  let wasReplying = running;
  /** The newest turn drawn: a new one means a run ended, however short (between two reads). */
  let lastTurn: string | null | undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const draw = (t: Thread) => {
    const turns = t.messages.filter((m) => m.author !== "owner");
    log.replaceChildren(
      ...turns.map((m) => {
        const li = h("li", `chat-msg chat-msg--${m.author}`);
        if (m.tools) li.append(runTrail(trailFrom(m.tools.items), { live: false, summary: foldText(m.tools) }));
        const name = m.author === "weemuu" ? "Weemuu" : (m.agent?.name ?? "");
        li.append(m.author === "agent" ? h("div", "chat-msg__bubble rich crew-hand crew-hand--ink", [h("span", "sr-only", [`${name}: `]), ...richText(m.text)]) : h("p", "chat-msg__bubble", [m.text]));
        return li;
      }),
    );
    // Working is the run table's word (the thread's `running`), as the record's state is: one source.
    const on = t.running ?? null;
    if (!turns.length && !on) log.append(h("li", "chat-msg chat-msg--empty", ["Nothing done yet."]));
    const who = on ? (t.thread.members.find((m) => m.id === on.id) ?? t.thread.members[0]) : null;
    if (who && !live) {
      live = liveReply({ url: `/api/chats/${encodeURIComponent(chatId)}/live`, log, follow, who: { id: who.id, name: who.name, role: who.role }, trail: (items) => runTrail(trailFrom(items), { live: true }) });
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
