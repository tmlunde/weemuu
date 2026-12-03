// The access picker: Off · Read · Work · Ship as the app's segmented buttons (weemuu.css's
// wm-seg, as on a Weemuu's Auto mode), with the one line of meaning under it. New project uses
// it as a form value; Made of's header saves each pick (PUT /api/projects/:id/access).
import "./weemuu.css";
import { LEVEL_NAMES, LEVEL_WORDS, LEVELS, type Level } from "./access-view.ts";
import { h } from "./work-parts.ts";

export interface AccessPicker {
  el: HTMLElement;
  value: () => Level;
  set: (level: Level) => void;
}

/**
 * `onPick` decides: return false to keep the level as it was (the owner is asked first, say).
 * `pending` is a level picked but not yet in force (waiting for the owner's yes, or being saved):
 * its chip shows as chosen-but-not-yet, and `pendingNote` replaces the line under the picker.
 */
export function accessPicker(o: {
  label: string;
  level: Level;
  pending?: Level | null;
  pendingNote?: string;
  onPick?: (to: Level, from: Level) => boolean | void;
}): AccessPicker {
  let current = o.level;
  const pending = o.pending && o.pending !== o.level ? o.pending : null;
  const chips = h("div", "wm-models");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", o.label);
  const note = h("p", "t13 setup__muted");
  const draw = () => {
    chips.replaceChildren(
      ...LEVELS.map((l) => {
        const b = h("button", "wm-seg wm-seg--sm", [LEVEL_NAMES[l]]);
        b.type = "button";
        b.dataset.level = l;
        b.setAttribute("aria-pressed", String(current === l));
        if (l === pending) {
          b.classList.add("wm-seg--pending");
          b.setAttribute("aria-description", "Chosen, not yet in force");
        }
        b.addEventListener("click", () => {
          if (l === current) return;
          const from = current;
          if (o.onPick?.(l, from) === false) return;
          current = l;
          draw();
          chips.querySelector<HTMLElement>(`[data-level="${l}"]`)?.focus();
        });
        return b;
      }),
    );
    note.textContent = pending && current === o.level ? `${LEVEL_NAMES[pending]}: ${LEVEL_WORDS[pending]} ${o.pendingNote ?? ""}`.trim() : LEVEL_WORDS[current];
  };
  draw();
  return {
    el: h("div", "", [chips, note]),
    value: () => current,
    set: (level) => {
      current = level;
      draw();
    },
  };
}
