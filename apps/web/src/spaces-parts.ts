// DOM pieces shared by the Projects page and a project's views. Text only: every string
// goes in as a text node, never as HTML.
import { button } from "@workforce/ui";
import type { Tone } from "./projects-view.ts";
import { signInHref } from "./home-view.ts";

export type Child = Node | string;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", children: Child[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** A word with a dot that only backs it up. */
export function flag(tone: Tone | "real" | "progress" | "retired" | "waiting", text: string): HTMLSpanElement {
  const dot = h("span", "spaces-flag__dot");
  dot.setAttribute("aria-hidden", "true");
  return h("span", `spaces-flag spaces-flag--${tone}`, [dot, text]);
}

/** A failed load: what went wrong in words, and the one thing to do next. */
export function failure(main: HTMLElement, title: HTMLElement, text: string, signIn: boolean, retry: () => void): void {
  const p = h("p", "setup__alert", [text]);
  p.setAttribute("role", "alert");
  const next = signIn ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: retry });
  main.replaceChildren(h("div", "setup__intro", [title]), p, h("div", "setup__nav", [next]));
}

/** Said once the page has drawn, for screen readers and tests. */
export function loaded(text: string): HTMLElement {
  const p = h("p", "sr-only", [text]);
  p.setAttribute("role", "status");
  return p;
}

export async function getJson(path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(path).catch(() => null);
  if (!res) return { status: 0, body: null };
  return { status: res.status, body: await res.json().catch(() => null) };
}
