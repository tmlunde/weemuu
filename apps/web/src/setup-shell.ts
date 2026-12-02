// Onboarding's frame (the canvas, "4–8 · Setup"): the step on the left with Back, "2 of 5", its
// title and lead, and the dots; the live preview on the right, hidden on a phone. And the centred
// screens (Create, Name) and the small parts every step uses: the hairline rows, the ✓ line, a
// field, the actions row, and Duuni writing in pen.
import { actionPill, applyHand, castHand, face, type FaceElement, type FaceState } from "@workforce/ui";
import { backScreen, stepDots, stepOf, type Screen } from "./setup-view.ts";
import { h, heading, onb, type Child } from "./setup-parts.ts";

/** A step in the split frame. `preview` is the right side (null: none); the frame clears the old one. */
export function stepScreen(o: { screen: Screen; title: string; lead: string; body: Node[]; preview: Node | null; width?: "wide" }): void {
  const back = backScreen(o.screen);
  const top = back ? actionPill({ label: "‹ Back", kind: "ghost", href: `#${back}` }) : null;
  top?.classList.add("onb-back");
  const of = stepOf(o.screen);
  const head = h("div", "onb-head", [...(of ? [h("span", "onb-of mono", [of])] : []), heading(o.title), h("p", "onb-lead", [o.lead])]);
  const col = h("div", `onb-col onb-rise${o.width === "wide" ? " onb-col--wide" : ""}`, [head, ...o.body]);
  const dots = h(
    "div",
    "onb-dots",
    stepDots(o.screen).map((d) => h("span", `onb-dot is-${d}`)),
  );
  dots.setAttribute("aria-hidden", "true");
  const section = h("section", "onb-step", [...(top ? [top] : []), col, dots]);
  section.setAttribute("aria-labelledby", "onb-title");
  head.querySelector("h1")!.id = "onb-title";
  const parts: Node[] = [section];
  if (o.preview) {
    const aside = h("aside", "onb-preview", [o.preview]);
    aside.setAttribute("aria-label", "Preview");
    parts.push(aside);
  }
  onb.replaceChildren(h("div", `onb-split${o.preview ? "" : " onb-split--one"}`, parts));
}

/** A centred screen: Create your Weemuu, Name your Weemuu. */
export function centerScreen(children: Node[], foot: Node | null = null): void {
  onb.replaceChildren(h("main", "onb-center onb-rise", [h("div", "onb-center__col", children), ...(foot ? [h("p", "onb-foot", [foot])] : [])]));
}

/** The brand Weemuu's face, the real WebGL creature. */
export function brandFace(size: number, state: FaceState = "idle", label: string | null = null): FaceElement {
  const f = face({ name: "Weemuu", state, size, decorative: label === null });
  if (label) f.setAttribute("aria-label", label);
  return f;
}

/** Duuni's face, in his colour and look. */
export function duuniFace(size: number, state: FaceState = "idle"): FaceElement {
  return face({ name: "Duuni", role: "Tech Lead", state, size, decorative: true });
}

/** The hairline rows under a step's head: a bold line and its small print. */
export function rows(list: [string, Child | Child[]][]): HTMLElement {
  return h(
    "div",
    "onb-rows",
    list.map(([b, s]) => h("div", "onb-row", [h("b", "", [b]), h("span", "", Array.isArray(s) ? s : [s])])),
  );
}

/** "✓ Signed in · Max plan · Normal share": the ok tick in blue, the words in ink. */
export function okLine(parts: Child[]): HTMLParagraphElement {
  const tick = h("span", "onb-tick", ["✓"]);
  tick.setAttribute("aria-hidden", "true");
  const p = h("p", "onb-ok onb-rise", [tick, " ", ...parts]);
  p.setAttribute("role", "status");
  return p;
}

/** The row of buttons at a step's foot, pushed to the right. */
export const actions = (children: Child[], cls = "") => h("div", `onb-actions${cls ? ` ${cls}` : ""}`, children);

/** A labelled field, its error under it. */
export function fieldBox(id: string, label: string, control: HTMLInputElement, hint: Node | null = null): { box: HTMLElement; error: HTMLParagraphElement } {
  const l = h("label", "onb-lbl", [label]);
  l.htmlFor = id;
  control.id = id;
  control.classList.add("onb-field");
  const error = h("p", "field__error");
  error.id = `${id}-error`;
  error.setAttribute("aria-live", "polite");
  control.setAttribute("aria-describedby", error.id);
  return { box: h("div", "onb-fieldbox", [l, control, ...(hint ? [hint] : []), error]), error };
}

export function mono(text: string): HTMLSpanElement {
  return h("span", "mono", [text]);
}

/**
 * Duuni writing in pen (Shantell, his hand from live-reply's classes), with the pen dot. settle()
 * turns it into type: the ink's words become the stored reply's. Reduced motion stops the dot.
 */
export function penText(text: Child[], cls = ""): { el: HTMLParagraphElement; set: (to: string) => void; settle: (to: Child[]) => void } {
  const dot = h("span", "onb-pen");
  dot.setAttribute("aria-hidden", "true");
  const words = h("span", "", text);
  const el = h("p", `onb-hand crew-hand crew-hand--ink${cls ? ` ${cls}` : ""}`, [words, dot]);
  applyHand(el, castHand({ name: "Duuni", role: "Tech Lead" }));
  return {
    el,
    set(to) {
      if (words.textContent !== to) words.textContent = to;
    },
    settle(to) {
      el.className = `onb-said${cls ? ` ${cls}` : ""}`;
      el.replaceChildren(...to);
    },
  };
}
