// The record's stage strip: one 44 px button per stage, aria-pressed on the one shown. A press
// shows that stage's panel (record.ts). On a phone the stages that are neither shown nor current
// keep only their mark (stage-strip-view.ts), so the strip stays on one line at 390 px.
import { h } from "./work-parts.ts";
import { stripItems, type StripStage } from "./stage-strip-view.ts";

export function stageStrip(stages: StripStage[], selected: string, onPick: (stage: string) => void): HTMLOListElement {
  const ol = h("ol", "stage-strip");
  ol.setAttribute("aria-label", "Stages");
  const draw = (sel: string) => {
    ol.replaceChildren(
      ...stripItems(stages, sel).map((it) => {
        const parts: (Node | string)[] = [];
        if (it.you) {
          const dot = h("span", "stage-strip__you");
          dot.setAttribute("aria-hidden", "true");
          parts.push(dot);
        }
        if (it.glyph) {
          const g = h("span", `stage-strip__m stage-strip__m--${stages.find((s) => s.stage === it.stage)!.mark}`, [it.glyph]);
          g.setAttribute("aria-hidden", "true");
          parts.push(g);
        }
        parts.push(h("span", it.squeeze ? "stage-strip__w stage-strip__w--squeeze" : "stage-strip__w", [it.word]));
        const b = h("button", `stage-strip__b stage-strip__b--${stages.find((s) => s.stage === it.stage)!.mark}`, parts);
        b.type = "button";
        b.setAttribute("aria-pressed", String(it.pressed));
        // "Build, now": the word and the stage's state, whatever the width shows.
        b.setAttribute("aria-label", `${it.word}${it.state}`);
        b.addEventListener("click", () => {
          draw(it.stage);
          ol.querySelector<HTMLButtonElement>(`[data-stage="${it.stage}"]`)?.focus();
          onPick(it.stage);
        });
        b.dataset.stage = it.stage;
        return h("li", "", [b]);
      }),
    );
  };
  draw(selected);
  return ol;
}
