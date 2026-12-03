// Work's Pipeline (board Main; on a phone, board Phone): six step columns side by side on a wide
// screen, and on a phone one step at a time behind step tabs, Your turn first. Each card is a link to
// the task's record; only the owner's turn is in weight with the yellow dot. Words from pipeline-view.ts.
import { avatar } from "@workforce/ui";
import { cardsFor, mayDrop, phoneTabs, pipelineOf, pipelineSummary, type Card, type Column, type PipelineTask, type StepId } from "./pipeline-view.ts";
import { enableDrag } from "./pipeline-drag.ts";
import { tabRow } from "./shell-parts.ts";
import { h } from "./work-parts.ts";

// The six columns fit from 1280 px (with the side bar); narrower, one step at a time behind the step tabs.
const PHONE = "(max-width: 1279px)";

function dots(c: Card): HTMLElement {
  const s = h("span", "pipe-dots", c.dots.map((d) => h("span", `pipe-dot pipe-dot--${d}`)));
  s.setAttribute("aria-hidden", "true");
  return s;
}

function youDot(): HTMLElement {
  const d = h("span", "pipe-you");
  d.setAttribute("aria-hidden", "true");
  return d;
}

/** A part's row on its whole task's card: its ref, title, who has it and what it waits for; a link to its record. */
function partRow(c: Card, href: string): HTMLElement {
  const a = h("a", `pipe-part${c.yours ? " pipe-part--you" : ""}`, [
    h("span", "pipe-part__top", [...(c.yours ? [youDot()] : []), h("span", "pipe-card__ref mono", [c.ref]), ` · ${c.step.charAt(0).toUpperCase()}${c.step.slice(1)}`]),
    h("span", "pipe-part__title", [c.title]),
    h("span", "pipe-part__who", [c.yours && c.note ? c.note : c.doing]),
  ]);
  a.href = href;
  return h("li", "", [a]);
}

function cardView(c: Card, href: string, phone: boolean, hrefOf?: (c: Card) => string): HTMLElement {
  if (c.parts?.length && hrefOf) {
    // A task with parts: one card, the whole task on top, a row per part under it.
    const { parts, ...whole } = c;
    const head = cardView(whole, href, phone).firstElementChild as HTMLElement;
    const rows = h("ul", "pipe-parts", parts.map((p) => partRow(p, hrefOf(p))));
    rows.setAttribute("aria-label", `${c.ref}'s parts`);
    return dragged(h("li", "", [h("div", `pipe-group${c.yours ? " pipe-group--you" : ""}`, [head, rows])]), c);
  }
  const a = h("a", `pipe-card${c.yours ? " pipe-card--you" : ""}`);
  a.href = href;
  const top = h("span", "pipe-card__top", [...(c.yours ? [youDot()] : []), h("span", "pipe-card__ref mono", [c.ref]), ...(phone ? [` · ${c.step.charAt(0).toUpperCase()}${c.step.slice(1)}${c.age ? ` · ${c.age}` : ""}`] : c.project ? [` · ${c.project}`] : [])]);
  const who = h("span", "pipe-card__who", [avatar({ name: c.agent ?? "Weemuu", id: c.agentId ?? c.agent ?? c.id, decorative: true, size: 24 }), h("span", "", [c.doing])]);
  const parts: HTMLElement[] = [top, h("span", "pipe-card__title", [c.title]), who];
  if (!phone) parts.push(h("span", "pipe-card__foot", [dots(c), h("span", "", [c.age])]));
  if (c.note) parts.push(h("span", `pipe-card__note${c.yours ? " pipe-card__note--you" : ""}`, [c.note]));
  a.append(...parts);
  return dragged(h("li", "", [a]), c);
}

/** A card the owner can drag to another step (pipeline-drag.ts). */
function dragged(li: HTMLElement, c: Card): HTMLElement {
  li.dataset.dragRef = c.ref;
  li.dataset.dragStep = c.step;
  return li;
}

function columnView(col: Column, hrefOf: (c: Card) => string): HTMLElement {
  const head = h("h2", "pipe-col__head", [col.word, h("span", "pipe-col__count", [String(col.cards.length)])]);
  head.id = `pipe-${col.step}`;
  const list = h("ul", "pipe-col__cards", col.cards.map((c) => cardView(c, hrefOf(c), false, hrefOf)));
  const sec = h("section", "pipe-col", [head, h("p", "pipe-col__who", [col.who]), ...(col.cards.length ? [list] : [h("p", "pipe-col__none", ["Nothing here"])])]);
  sec.dataset.dropStep = col.step;
  sec.setAttribute("aria-labelledby", head.id);
  return sec;
}

/** The summary line, then the board (wide) or the step tabs and one step's cards (phone). */
export function pipelineView(tasks: readonly PipelineTask[], o: { projectId: string | null; hrefOf: (c: Card) => string; move?: (ref: string, to: StepId) => void }): HTMLElement {
  const root = h("div", "pipe");
  const cols = pipelineOf(tasks, Date.now(), o.projectId);
  const shown = tasks.filter((t) => !o.projectId || t.project?.id === o.projectId);
  const sum = pipelineSummary(shown);
  const summary = h("p", "pipe-summary", [...(sum.you ? [h("b", "", [sum.you]), " "] : []), sum.rest]);
  const tabs = phoneTabs(cols);
  let tab: "you" | StepId = tabs[0]!.count ? "you" : (tabs.find((t) => t.count && t.id !== "you")?.id ?? "you");
  const mq = matchMedia(PHONE);
  const draw = () => {
    if (!mq.matches) {
      const board = h("div", "pipe-board", cols.map((c) => columnView(c, o.hrefOf)));
      root.replaceChildren(summary, board);
      return;
    }
    const row = tabRow("Steps", tabs.map((t) => ({ id: t.id, label: t.label, count: t.count })), tab, (id) => {
      tab = id;
      draw();
      root.querySelector<HTMLElement>(`[role=tab][data-tab="${id}"]`)?.focus();
    }, [], true);
    for (const b of row.querySelectorAll<HTMLElement>("[role=tab][data-tab]")) if (b.dataset.tab !== "you") b.dataset.dropStep = b.dataset.tab!;
    const cards = cardsFor(cols, tab);
    const list = h("ul", "pipe-phone", cards.map((c) => cardView(c, o.hrefOf(c), true, o.hrefOf)));
    list.setAttribute("aria-label", tabs.find((t) => t.id === tab)!.label);
    root.replaceChildren(summary, row, cards.length ? list : h("p", "work-none", [tab === "you" ? "Nothing waits for you." : "Nothing at this step."]));
  };
  mq.addEventListener("change", draw);
  draw();
  // Drag a card to another step: the columns, or on a phone the step tabs.
  if (o.move) {
    const cardBy = (ref: string) => cols.flatMap((c) => c.cards).find((c) => c.ref === ref);
    enableDrag(root, { may: (ref, to) => !!cardBy(ref) && mayDrop(cardBy(ref)!, to as StepId), drop: (ref, to) => o.move!(ref, to as StepId) });
  }
  return root;
}
