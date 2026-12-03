// A board's card (docs/plans/boards.md §6): its ID, title and version, miniatures drawn by Weemuu
// from what the board holds, and its one action. Library colours as swatches; prototype screens as
// small sandboxed frames (the same sandbox the player uses: crew-server board-files.ts); images as
// thumbnails; a PDF or a file as its name and size. Text with textContent only.
import "./board.css";
import { boardHref, boardName, cardAction, cardMeta, fileHref, KIND_WORDS, safeColour, type BoardCard, type BoardKind } from "./board-view.ts";
import { h } from "./work-parts.ts";

function minis(c: BoardCard): HTMLElement | null {
  if (c.kind === "library" && c.colours.length) {
    const box = h("div", "bcard__swatches");
    for (const col of c.colours) {
      const v = safeColour(col.value);
      if (!v) continue;
      const sw = h("span", "bcard__swatch");
      sw.style.background = v;
      sw.title = `${col.name} ${v}`;
      box.append(sw);
    }
    return box;
  }
  if (c.kind === "prototype") {
    const box = h("div", "bcard__screens");
    for (const f of c.files.filter((x) => x.show === "screen").slice(0, 4)) {
      const frame = h("iframe", "bcard__screen") as HTMLIFrameElement;
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("loading", "lazy");
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("aria-hidden", "true");
      frame.title = f.name;
      frame.src = fileHref(c.ref, c.version, f.name);
      box.append(h("span", "bcard__phone", [frame]));
    }
    return box.childNodes.length ? box : null;
  }
  if (c.kind === "images") {
    const box = h("div", "bcard__images");
    for (const f of c.files.filter((x) => x.show === "image").slice(0, 6)) {
      const img = h("img", "bcard__image") as HTMLImageElement;
      img.src = fileHref(c.ref, c.version, f.name);
      img.alt = f.name;
      img.loading = "lazy";
      box.append(img);
    }
    return box;
  }
  return null;
}

/** The card, as a thread or a list shows it. */
export function boardCard(c: BoardCard, by: string | null): HTMLElement {
  const kind = (KIND_WORDS as Record<string, string>)[c.kind as BoardKind] ?? c.kind;
  const id = h("a", "bcard__id", [boardName(c)]);
  id.href = boardHref(c.ref);
  const title = h("h3", "bcard__title", [id, " ", c.title]);
  const sub = h("p", "bcard__sub", [[kind, c.version > 1 && !c.label ? `v${c.version}` : null, by ? `by ${by}` : null].filter(Boolean).join(" · ")]);
  const meta = cardMeta(c);
  const act = cardAction(c);
  const button = h("a", `pill ${act.yours ? "pill--your-turn" : "pill--secondary"} bcard__act`, [act.label]);
  button.href = act.href;
  const pic = minis(c);
  const card = h("section", `bcard bcard--${c.kind}`, [h("div", "bcard__head", [title, sub]), ...(pic ? [h("a", "bcard__minis", [pic])] : []), h("div", "bcard__foot", [button, ...(meta ? [h("span", "bcard__meta", [meta])] : [])])]);
  const minisLink = card.querySelector<HTMLAnchorElement>(".bcard__minis");
  if (minisLink) {
    minisLink.href = boardHref(c.ref);
    minisLink.setAttribute("aria-label", `Open ${boardName(c)}`);
  }
  card.setAttribute("aria-label", `${boardName(c)} ${c.title}`);
  return card;
}
