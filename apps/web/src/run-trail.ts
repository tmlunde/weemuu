// A run's trail on the page (run-trail-view.ts says what is in it): live, its steps open with a
// soft working dot on the current one; done, folded to its one summary line ("Looked at photon02 ·
// 5 tool calls · 41 s") that opens on a click. Agent text with textContent (rich-text.ts) only;
// the Weemuu's words in its pencil hand, the tool lines in mono.
import "./run-trail.css";
import { blocks, stepLine, type Step, type TrailItem } from "./run-trail-view.ts";
import { richText } from "./rich-text.ts";
import { h } from "./work-parts.ts";

function stepView(s: Step, current: boolean): HTMLElement {
  const state = current ? "working" : s.ok === false ? "failed" : s.ok ? "ok" : "pending";
  const dot = h("span", `run-step__dot run-step__dot--${state}`);
  dot.setAttribute("aria-hidden", "true");
  const parts: HTMLElement[] = [h("div", "run-step__call", [dot, h("span", "mono run-step__line", [stepLine(s)]), ...(current ? [h("span", "sr-only", [" (working)"])] : [])])];
  if (s.result !== null) parts.push(h("div", "mono run-step__result", [h("span", "run-step__elbow", ["⎿"]), ` ${s.result}`]));
  return h("li", `run-step run-step--${state}`, parts);
}

function body(items: TrailItem[], live: boolean): HTMLElement {
  return h(
    "ol",
    "run-trail__steps",
    blocks(items, live).map((b) => {
      // The Weemuu's own words between steps are in its pencil hand (live-reply.ts's notes).
      if (b.kind === "say") return h("li", "run-say rich crew-hand crew-hand--pencil", richText(b.text));
      if (b.kind === "step") return stepView(b.step, b.current);
      const g = h("details", "run-group", [h("summary", "run-group__line", [b.label]), h("ol", "run-trail__steps", b.steps.map((s) => stepView(s, false)))]);
      return h("li", "run-group__item", [g]);
    }),
  );
}

/** The trail: open while live, else folded under `summary`. */
export function runTrail(items: TrailItem[], o: { live: boolean; summary?: string }): HTMLElement {
  if (o.live) {
    const el = h("div", "run-trail run-trail--live", [body(items, true)]);
    el.setAttribute("aria-label", "What it is doing");
    return el;
  }
  return h("details", "run-trail", [h("summary", "run-trail__line", [o.summary ?? "Steps"]), body(items, false)]);
}
