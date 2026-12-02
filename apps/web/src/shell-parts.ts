// Pieces every page of the shell shares (design system v1, the WeemuuApp prototype): the empty
// state with the Weemuu's face, the tab row under the header row, and the keys line. Text with
// textContent only.
import "./shell.css";
import { actionPill, face, kbd, type FaceState } from "@workforce/ui";
import { h } from "./work-parts.ts";

export interface EmptyOptions {
  /** How the Weemuu above the title looks: asleep by an empty list, idle by an empty chat. */
  state?: FaceState;
  title: string;
  body: string;
  primary: { label: string; run?: () => void; href?: string };
  secondary?: { label: string; run?: () => void; href?: string };
  /** The keys that do the primary: "C", or "N" then "P". */
  keys?: string[];
}

/** An empty state: the Weemuu's face, a title, two lines, the way on, and its key. */
export function emptyState(o: EmptyOptions): HTMLElement {
  const art = h("span", "empty__art", [face({ name: "Weemuu", state: o.state ?? "asleep", size: 96, decorative: true })]);
  const pill = (p: { label: string; run?: () => void; href?: string }, kind: "primary" | "secondary") =>
    actionPill({ label: p.label, kind, ...(p.href ? { href: p.href } : {}), ...(p.run ? { onClick: () => p.run!() } : {}) });
  const ways = h("div", "empty__ways", [pill(o.primary, "primary"), ...(o.secondary ? [pill(o.secondary, "secondary")] : [])]);
  const parts: HTMLElement[] = [art, h("h2", "empty__title", [o.title]), h("p", "empty__body", [o.body]), ways];
  if (o.keys?.length) {
    const line = h("p", "empty__keys", ["or press "]);
    o.keys.forEach((k, i) => line.append(...(i ? [" then "] : []), kbd(k)));
    parts.push(line);
  }
  return h("div", "empty crew-rise", parts);
}

export interface Tab<T extends string> {
  id: T;
  label: string;
  count?: number | null | undefined;
}

/**
 * The tab row: pills in a tablist, the current one on the active grey. A row of tabs (role tablist), arrow keys between them. `chips`: quiet 13 px chips with counts.
 * `inline`: the row sits in the page under its title rather than as a header row.
 */
export function tabRow<T extends string>(label: string, tabs: Tab<T>[], current: T, pick: (id: T) => void, extra: HTMLElement[] = [], chips = false, inline = false): HTMLElement {
  const list = h("div", "page-tabs__list");
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", label);
  const buttons = tabs.map((t) => {
    const b = h("button", "pill page-tab", [t.label, ...(t.count || (chips && t.count === 0) ? [h("span", "page-tab__count", [String(t.count)])] : [])]);
    b.type = "button";
    b.setAttribute("role", "tab");
    b.dataset.tab = t.id;
    b.setAttribute("aria-selected", String(t.id === current));
    b.tabIndex = t.id === current ? 0 : -1;
    b.addEventListener("click", () => pick(t.id));
    return b;
  });
  list.addEventListener("keydown", (e) => {
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0 || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    e.preventDefault();
    const next = buttons[(i + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length]!;
    next.focus();
    pick(next.dataset.tab as T);
  });
  list.append(...buttons);
  return h("div", `page-tabs${chips ? " page-tabs--chips" : ""}${inline ? " page-tabs--inline" : ""}`, [list, h("span", "page-tabs__space"), ...extra]);
}

/** A line of keys: [["J", "K"], "next and previous"], … */
export function keysLine(parts: [string[], string][]): HTMLElement {
  const p = h("p", "keys-line");
  p.setAttribute("aria-hidden", "true");
  for (const [keys, what] of parts) {
    const s = h("span", "");
    keys.forEach((k, i) => s.append(...(i ? [" "] : []), kbd(k)));
    s.append(` ${what}`);
    p.append(s);
  }
  return p;
}

/** True when a key press is meant for the page (not typed into a field, no modifier). */
export const pageKey = (e: KeyboardEvent): boolean => {
  const t = e.target as HTMLElement | null;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (document.querySelector("dialog[open]")) return false;
  return !(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
};

let toastBox: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

/** A short note at the bottom of the screen for 5 s, with Undo when there is one. */
export function toast(text: string, undo?: () => void, link?: { label: string; href: string }): void {
  if (!toastBox) {
    toastBox = h("div", "toast");
    toastBox.setAttribute("role", "status");
    document.body.append(toastBox);
  }
  const box = toastBox;
  const parts: (Node | string)[] = [h("span", "", [text])];
  if (undo) {
    const b = h("button", "toast__undo", ["Undo"]);
    b.type = "button";
    b.addEventListener("click", () => {
      box.classList.remove("is-on");
      undo();
    });
    parts.push(b);
  }
  if (link) {
    const a = h("a", "toast__undo", [link.label]);
    a.href = link.href;
    parts.push(a);
  }
  box.replaceChildren(...parts);
  box.classList.add("is-on");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("is-on"), 5000);
}
