// A guest's answer in a thread (plan "@ mentions" step 7, choice 31): its own face and
// "Kooti · Tester · answering this one", from the row's speaker that Weemuu stored, never from
// the text, so text can't fake a face. Under it, the button the server says it offered: "Ask
// Duuni to make it a task" (or "Ask Duuni instead" under Weemuu's "can't answer now"), and for a
// note's look (step 7b) "Make it a step for Formi". Each posts an ask to the host; nothing here
// raises work itself. Text with textContent only.
import { avatar } from "@workforce/ui";
import type { ChatMessage } from "./chats-view.ts";
import { h } from "./work-parts.ts";

type Speaker = NonNullable<ChatMessage["speaker"]>;
const isStr = (v: unknown): v is string => typeof v === "string";

/** The stored speaker, read defensively: an id, a name and a role, or nothing. */
export function speakerOf(m: ChatMessage): Speaker | null {
  const s = m.speaker as Partial<Speaker> | undefined;
  return s && isStr(s.id) && isStr(s.name) && isStr(s.role) ? { id: s.id, name: s.name.slice(0, 60), role: s.role.slice(0, 60) } : null;
}

/** "Kooti · Tester · answering this one", with its face; for a note's look, "looked at <task>". */
export function guestHead(s: Speaker, about?: string | null): HTMLElement {
  const face = avatar({ name: s.name, role: s.role || null, id: s.id, size: 24, decorative: true });
  const words = [s.name, s.role, about ? `looked at ${about}` : "answering this one"].filter(Boolean).join(" · ");
  return h("p", "chat-msg__guest", [face, h("span", "", [words])]);
}

/** The words on a row's button, or null when it offered none. */
export function offerLabel(m: ChatMessage, host: string): string | null {
  const s = speakerOf(m);
  if (m.offer === "make_step") return s ? `Make it a step for ${s.name}` : null;
  if (m.offer === "ask_host") return m.from === "weemuu" ? `Ask ${host} instead` : `Ask ${host} to make it a task`;
  return null;
}

/** The button under a guest's answer; `ask` posts `{askFrom: m.id}` to the host's thread. */
export function offerButton(m: ChatMessage, host: string, ask: (fromId: string) => Promise<boolean>): HTMLElement | null {
  const label = offerLabel(m, host);
  if (!label) return null;
  const b = h("button", "pill chat-msg__offer", [label]);
  b.type = "button";
  b.addEventListener("click", () => {
    b.disabled = true;
    void ask(m.id).then((ok) => {
      if (ok) b.replaceWith(h("p", "record__muted chat-msg__offer-sent", [m.offer === "make_step" ? `Asked ${host}` : `Sent to ${host}`]));
      else b.disabled = false;
    });
  });
  return b;
}

/** A Weemuu's line in a thread with more than one: its face and "Olli · Ops" over what it said. */
export function memberHead(s: { id: string; name: string; role: string }): HTMLElement {
  const face = avatar({ name: s.name, role: s.role || null, id: s.id, size: 24, decorative: true });
  return h("p", "chat-msg__guest", [face, h("span", "", [[s.name, s.role].filter(Boolean).join(" · ")])]);
}
