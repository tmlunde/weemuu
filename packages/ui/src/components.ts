// Base components as plain DOM builders. No UI framework is chosen yet; these stay
// small so any framework can wrap them or copy their markup and classes.
// Styles live in styles.css (class names start with `crew-`).

import { castFor, WORDMARK, WORDMARK_DOMAIN } from "./brand.ts";
import { face, type FaceElement, type FaceState } from "./face.ts";
import { status as statuses, type Status } from "./tokens.ts";

type Child = Node | string;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

export type ButtonVariant = "primary" | "quiet" | "link";

export interface ButtonOptions {
  /** What the button does, in words. Required: words over icons. */
  label: string;
  /** primary = the one Spruce action on a screen; quiet = everything else; link = text only. */
  variant?: ButtonVariant;
  /** Stretch to the container's width (phone cards). */
  block?: boolean;
  /** Render a link instead of a button. */
  href?: string;
  type?: "button" | "submit";
  onClick?: (e: MouseEvent) => void;
}

export function button(opts: ButtonOptions): HTMLButtonElement | HTMLAnchorElement {
  const label = opts.label.trim();
  if (!label) throw new Error("A button needs words that say what it does");
  const cls = ["crew-button", `crew-button--${opts.variant ?? "primary"}`, opts.block ? "crew-button--block" : ""]
    .filter(Boolean)
    .join(" ");
  let node: HTMLButtonElement | HTMLAnchorElement;
  if (opts.href !== undefined) {
    node = el("a", cls, [label]);
    node.href = opts.href;
  } else {
    node = el("button", cls, [label]);
    node.type = opts.type ?? "button";
  }
  if (opts.onClick) (node as HTMLElement).addEventListener("click", opts.onClick);
  return node;
}

export type PillKind = "primary" | "your-turn" | "secondary" | "ghost" | "plain";

export interface ActionPillOptions {
  /** What it does, in words. */
  label: string;
  /** primary = the Spruce one per screen; your-turn = the one action that waits for the owner
   *  (Approve, Allow, Review), yellow with Spruce; secondary = white with a ring; ghost = words only. */
  kind?: PillKind;
  /** 44 px and 15/600: the one decision on a card. */
  big?: boolean;
  href?: string;
  type?: "button" | "submit";
  onClick?: (e: MouseEvent) => void;
}

/** A 32 px action pill (48 px hit area on touch). */
export function actionPill(opts: ActionPillOptions): HTMLButtonElement | HTMLAnchorElement {
  const label = opts.label.trim();
  if (!label) throw new Error("A pill needs words that say what it does");
  const cls = `pill pill--${opts.kind ?? "secondary"}${opts.big ? " pill--big" : ""}`;
  let node: HTMLButtonElement | HTMLAnchorElement;
  if (opts.href !== undefined) {
    node = el("a", cls, [label]);
    node.href = opts.href;
  } else {
    node = el("button", cls, [label]);
    node.type = opts.type ?? "button";
  }
  if (opts.onClick) (node as HTMLElement).addEventListener("click", opts.onClick);
  return node;
}

/** A 32 px round icon button (48 px hit area on touch). The label is what a screen reader says. */
export function iconButton(opts: { label: string; icon: SVGElement; onClick?: (e: MouseEvent) => void }): HTMLButtonElement {
  if (!opts.label.trim()) throw new Error("An icon button needs a label");
  const b = el("button", "ib", [opts.icon]);
  b.type = "button";
  b.setAttribute("aria-label", opts.label);
  opts.icon.setAttribute("aria-hidden", "true");
  if (opts.onClick) b.addEventListener("click", opts.onClick);
  return b;
}

/** A key, as the owner presses it: kbd("⌘K"). */
export function kbd(key: string): HTMLElement {
  return el("kbd", "kbd", [key]);
}

/** A 16 px line icon from path data, in currentColor. */
export function lineIcon(paths: readonly string[], size = 16): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({ width: String(size), height: String(size), viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  for (const d of paths) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

/** A status pill: always a word, with a dot that only backs it up. */
export function pill(state: Status, label: string = statuses[state].label): HTMLSpanElement {
  const dot = el("span", "crew-pill__dot");
  dot.setAttribute("aria-hidden", "true");
  return el("span", `crew-pill crew-pill--${state}`, [dot, label]);
}

export interface AvatarOptions {
  name: string;
  /** The agent's role, as the app shows it ("Designer"): picks the cast face when the name doesn't. */
  role?: string | null;
  /** Stable id for the colour of a Weemuu outside the cast (the Paperclip agent id). Defaults to the name. */
  id?: string;
  /** Set when the name is written right next to the avatar, so screen readers don't hear it twice. */
  decorative?: boolean;
  /** Size in px (default 40); the page's CSS may also size it. */
  size?: number;
  state?: FaceState;
  /** A colour from tokens.ts `weemuu` for a face outside the cast (Who's next? picks one no teammate has). */
  colour?: string | undefined;
}

/**
 * A Weemuu's face (face.ts), for the places that showed its dot: a thin wrapper, so no call
 * site changes. Cast members (Feeni, Duuni, …) by name or role; anyone else gets a stable
 * colour. The element keeps the crew-avatar class and data-cast for the pages' CSS and tests.
 */
export function avatar(opts: AvatarOptions): FaceElement {
  const member = castFor(opts);
  const node = face({ name: opts.name, role: opts.role, id: opts.id, decorative: opts.decorative, size: opts.size ?? 40, state: opts.state, colour: opts.colour });
  node.classList.add("crew-avatar");
  if (member) node.dataset.cast = member.id;
  if (!opts.decorative) node.setAttribute("aria-label", opts.name);
  return node;
}

/**
 * The header's logo, the horizontal lockup: the 32 px mark (the brand Weemuu's creature as a PNG,
 * `pnpm logo`) and the wordmark (brand.ts, inline, currentColor), placed by the lockup rule in
 * styles.css (.crew-brand). One link home; the word is decorative, the link carries the name.
 */
export function brandMark(): HTMLAnchorElement {
  const a = el("a", "crew-brand");
  a.href = "/";
  a.setAttribute("aria-label", "Weemuu, home");
  const m = el("img", "crew-brand__mark");
  m.src = "/mark.png";
  m.srcset = "/mark@2x.png 2x";
  m.alt = "";
  m.width = m.height = 32;
  a.append(m, wordmarkSvg());
  return a;
}

/** The wordmark as an element (brand.ts WORDMARK, or weemuu.lol): decorative, in currentColor, sized by its class (.crew-wordmark). */
export function wordmarkSvg(cls = "crew-wordmark", which: "word" | "domain" = "word"): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const m = which === "domain" ? WORDMARK_DOMAIN : WORDMARK;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", m.viewBox);
  svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("d", m.d);
  svg.append(path);
  return svg;
}

export interface CardOptions {
  /** plain = white card; needs = the "waiting for you" card, with a firmer ring. */
  tone?: "plain" | "needs";
  /** Element to render; use section/article when the card has a heading. */
  as?: "div" | "section" | "article" | "li";
  children?: Child[];
}

export function card(opts: CardOptions = {}): HTMLElement {
  return el(opts.as ?? "div", `crew-card crew-card--${opts.tone ?? "plain"}`, opts.children ?? []);
}
