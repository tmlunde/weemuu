// Try a sentence (the Sound section's "How a reply is said"): type a reply with its tags, pick who
// says it, and hear it as a Weemuu would in chat. The sentences are read the way the server reads a
// reply (@workforce/shared spoken.ts): each with its mood, the weighted words bold. Play goes through
// the library's one player (library-sound.ts), so a new Play stops the last.
import { spoken, SPOKEN_MOODS } from "@workforce/shared/spoken";
import { playSound } from "./library-sound.ts";
import { h } from "./work-parts.ts";
import "./library-try.css";

const CAST = [
  { id: "weemuu", name: "Weemuu" },
  { id: "feeni", name: "Feeni" },
  { id: "duuni", name: "Duuni" },
  { id: "kooti", name: "Kooti" },
  { id: "formi", name: "Formi" },
] as const;
const START = "⟪happy⟫The map page ⟪^works⟫ now. ⟪ask⟫Shall I ⟪^ship⟫ it?";

/** A sentence's words, the weighted ones bold. */
function said(text: string, stress: readonly string[]): HTMLElement[] {
  if (!stress.length) return [h("span", "", [text])];
  const re = new RegExp(`(${stress.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(re).filter(Boolean).map((part) => (stress.includes(part) ? h("strong", "", [part]) : h("span", "", [part])));
}

export function trySentence(): HTMLElement {
  let who: string = "feeni";
  const area = h("textarea", "lib-try__text") as HTMLTextAreaElement;
  area.id = "lib-try-text";
  area.rows = 3;
  area.value = START;
  const label = h("label", "lib-try__label", ["Try a sentence"]);
  label.setAttribute("for", area.id);
  const lines = h("ol", "lib-try__lines");
  lines.setAttribute("aria-label", "How it is read");
  const draw = () => {
    const s = spoken(area.value).sentences;
    lines.replaceChildren(...s.map((x) => h("li", `lib-try__line lib-try__line--${x.mood}`, [h("span", "lib-try__mood", [x.mood]), ...said(x.text, x.stress)])));
  };
  area.addEventListener("input", draw);

  const tags = h("div", "lib-try__tags");
  tags.setAttribute("role", "group");
  tags.setAttribute("aria-label", "Add a mood");
  for (const m of SPOKEN_MOODS) {
    const b = h("button", "lib-try__tag", [`⟪${m}⟫`]) as HTMLButtonElement;
    b.type = "button";
    b.setAttribute("aria-label", `Add ${m}`);
    b.addEventListener("click", () => {
      const t = area.value;
      area.value = `${t}${t && !/\s$/.test(t) ? " " : ""}⟪${m}⟫`;
      draw();
      area.focus();
    });
    tags.append(b);
  }

  const speakers = h("div", "lib-try__who");
  speakers.setAttribute("role", "group");
  speakers.setAttribute("aria-label", "Who says it");
  const pick = () => speakers.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.who === who)));
  for (const c of CAST) {
    const b = h("button", "lib-try__speaker", [c.name]) as HTMLButtonElement;
    b.type = "button";
    b.dataset.who = c.id;
    b.addEventListener("click", () => {
      who = c.id;
      pick();
    });
    speakers.append(b);
  }
  pick();

  const play = h("button", "pill pill--primary lib-try__play", ["Play"]) as HTMLButtonElement;
  play.type = "button";
  play.addEventListener("click", () => void playSound({ kind: "sound", clip: "say", who, text: area.value }));
  const hint = h("p", "lib-panel__note", ["⟪mood⟫ starts a sentence; ⟪^word⟫ gives a word its weight. Without tags, ? asks and ! is happy."]);
  draw();
  const sec = h("section", "lib-try", [label, area, tags, lines, speakers, h("div", "lib-try__acts", [play]), hint]);
  sec.setAttribute("aria-label", "Try a sentence");
  return sec;
}
