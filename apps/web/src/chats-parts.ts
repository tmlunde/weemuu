// The list of threads (part 5): the Chats pane beside a thread on a wide screen, the phone's
// switcher sheet, a project's Conversations and a thread's siblings. One row per thread: its
// faces, title, time, the context chip (Photon Scan › PHO-41), who is in it, and what waits,
// what someone is doing, or the last line. Text goes in with textContent only, never as HTML.
import { avatar } from "@workforce/ui";
import { contextParts, previewOf, threadHref, withText, type Sections, type ThreadRow, type Who } from "./chat-view.ts";
import { timeText } from "./chats-view.ts";
import { h } from "./work-parts.ts";

/** One or two faces, the second tucked under the first (a thread with two Weemuus). */
export function faces(who: Who[], size = 32): HTMLElement {
  const box = h("span", `chats-faces${who.length > 1 ? " chats-faces--two" : ""}`, who.slice(0, 2).map((w, i) => avatar({ name: w.name, role: w.role, id: w.id, decorative: true, size: i ? Math.round(size * 0.75) : size })));
  box.setAttribute("aria-hidden", "true");
  return box;
}

/** "Photon Scan › PHO-41" as a chip, with the task in mono; nothing for a Weemuu's own thread. */
export function contextChip(t: { project: { name: string } | null; task: string | null }, extra?: string | null): HTMLElement | null {
  const c = contextParts(t);
  if (!c) return null;
  const parts: (Node | string)[] = [];
  if (c.project) parts.push(h("span", "", [c.project]));
  if (c.project && c.task) parts.push(h("span", "ctx-chip__sep", ["›"]));
  if (c.task) parts.push(h("span", "mono ctx-chip__task", [c.task]));
  if (extra) parts.push(h("span", "ctx-chip__extra", [extra]));
  return h("span", "ctx-chip", parts);
}

export function threadRow(t: ThreadRow, now: number, current: string | null, o: { chip?: boolean } = {}): HTMLLIElement {
  const p = previewOf(t);
  const a = h("a", `chats-row chats-row--thread${p.tone === "needs" ? " chats-row--waiting" : ""}${t.unread ? " chats-row--unread" : ""}${t.closed ? " chats-row--done" : ""}`);
  a.href = threadHref(t.id);
  a.dataset.thread = t.id;
  if (t.id === current) a.setAttribute("aria-current", "page");
  const top = h("span", "chats-row__top", [h("span", "chats-row__name", [t.title])]);
  const when = timeText(t.last?.at ?? t.at, now);
  if (when) top.append(h("span", "chats-row__time", [when]));
  const chip = o.chip === false ? null : contextChip(t);
  const mid = h("span", "chats-row__with", [...(chip ? [chip] : []), h("span", "chats-row__who", [withText(t)]), ...(t.peer ? [h("span", "chats-row__between", ["Between Weemuus"])] : [])]);
  const preview = h("span", `chats-row__preview chats-row__preview--${p.tone}`, [...(p.tone === "working" ? [Object.assign(h("span", "chats-row__dot"), { ariaHidden: "true" })] : []), p.text]);
  a.append(faces(t.peer ? [t.peer.from, t.peer.to] : t.members), h("span", "chats-row__text", [top, mid, preview]));
  return h("li", "", [a]);
}

function group(id: string, title: string, rows: ThreadRow[], now: number, current: string | null, waiting = false): HTMLElement {
  const heading = h("h2", `crew-label chats-group__label${waiting ? " chats-group__label--waiting" : ""}`, [title]);
  heading.id = id;
  const list = h("ul", "chats-list", rows.map((t) => threadRow(t, now, current)));
  const section = h("section", "chats-group", [heading, list]);
  section.setAttribute("aria-labelledby", id);
  return section;
}

/** Needs you first, then Pinned, then Recent (and, in a search, Done). */
export function chatGroups(s: Sections, now: number, current: string | null = null, idPrefix = "chats"): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (s.needs.length) out.push(group(`${idPrefix}-needs`, "Needs you", s.needs, now, current, true));
  if (s.pinned.length) out.push(group(`${idPrefix}-pinned`, "Pinned", s.pinned, now, current));
  if (s.recent.length) out.push(group(`${idPrefix}-recent`, "Recent", s.recent, now, current));
  if (s.done.length) out.push(group(`${idPrefix}-done`, "Done tasks", s.done, now, current));
  return out;
}

/** A plain list of threads (a project's Conversations, a task's), without the context chip. */
export function threadRows(rows: ThreadRow[], now: number, current: string | null = null): HTMLUListElement {
  return h("ul", "chats-list chats-list--threads", rows.map((t) => threadRow(t, now, current, { chip: false })));
}
