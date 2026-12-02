// The numbers' drawing parts (Company's overview, Your week, a Weemuu's numbers): bars that rise
// left to right with the last in ink, a number that counts from the period before, the calm
// "Quality held" line. Motion explains the cause (the canvas's SMotion board): 600 ms on
// --motion-settle, bars 40 ms apart, this one last. Reduced motion: the last frame at once.
import { lineIcon } from "@workforce/ui";
import { fmt, settle } from "./numbers-view.ts";
import { h } from "./work-parts.ts";

export const CAUSE_MS = 600;
export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The bars: heights 0–1 (null: nothing that week, a stub), the last in ink with its label. */
export function barChart(heights: readonly (number | null)[], o: { aria: string; label?: string; cls?: string }): HTMLElement {
  const fig = h("figure", `nb-bars${o.cls ? ` ${o.cls}` : ""}`);
  fig.setAttribute("role", "img");
  fig.setAttribute("aria-label", o.aria);
  const still = reduced();
  heights.forEach((x, i) => {
    const last = i === heights.length - 1;
    const bar = h("span", `nb-bar${last ? " nb-bar--now" : ""}${x === null ? " nb-bar--none" : ""}`);
    bar.style.setProperty("--h", String(x ?? 0.04));
    bar.style.setProperty("--i", String(i));
    if (still) bar.classList.add("nb-bar--still");
    if (last && o.label) bar.append(h("span", "nb-bar__label", [o.label]));
    fig.append(bar);
  });
  // The bars rise once they are on screen: the class flips after the first frame.
  if (!still) requestAnimationFrame(() => requestAnimationFrame(() => fig.classList.add("nb-bars--up")));
  else fig.classList.add("nb-bars--up");
  return fig;
}

/** A number in a sentence that counts from `from` to `to` (600 ms, the settle curve). */
export function countUp(el: HTMLElement, from: number | null, to: number, show: (x: number) => string = fmt): void {
  el.textContent = show(to);
  if (from === null || from === to || reduced()) return;
  el.textContent = show(from);
  const start = performance.now();
  const step = (t: number) => {
    const k = settle(Math.min(1, (t - start) / CAUSE_MS));
    el.textContent = show(from + (to - from) * k);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** "Quality held": one calm line, fading in after the count. */
export function heldLine(text = "Quality held"): HTMLElement {
  const tick = lineIcon(["M5 12.5l4.5 4.5L19 7.5"], 14);
  return h("p", `nb-held${reduced() ? " nb-held--still" : ""}`, [tick, text]);
}

/** A sentence whose number counts: the screen reader hears the final words once, the eye sees the count. */
export function countedHeading(tag: "h1" | "h2", cls: string, words: string, value: number | null, from: number | null): HTMLElement {
  const el = h(tag, cls);
  const v = value === null ? null : fmt(value);
  const at = v === null ? -1 : words.indexOf(v);
  if (value === null || at < 0) {
    el.textContent = words;
    return el;
  }
  const seen = h("span", "", [words.slice(0, at), h("span", "nb-count"), words.slice(at + v!.length)]);
  seen.setAttribute("aria-hidden", "true");
  el.append(h("span", "crew-sr", [words]), seen);
  countUp(seen.querySelector<HTMLElement>(".nb-count")!, from, value);
  return el;
}
