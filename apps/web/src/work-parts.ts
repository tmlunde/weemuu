// The parts of a Work task card, shared by the Work list (work.ts) and one task's page
// (work-task.ts). textContent only, never HTML.
import { button } from "@workforce/ui";
import { handInPagesView } from "./hand-in-pages.ts";
import { fileChange, handInAfter, handInPictureHref, handInSummary, limitHint, limitText, track, trackText, type HandIn, type Stage, type WorkTask } from "./work-view.ts";

export type Child = Node | string;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", children: Child[] = []): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

export function trackView(t: WorkTask): HTMLElement {
  const steps = h("ol", "work-track");
  steps.setAttribute("aria-hidden", "true");
  for (const s of track(t.stage)) {
    const li = h("li", `work-track__step work-track__step--${s.state}`, [h("span", "work-track__dot", [s.state === "stuck" ? "!" : ""]), h("span", "work-track__label", [s.label])]);
    steps.append(li);
  }
  return h("div", "work-track__box", [h("p", "sr-only", [trackText(t.stage)]), steps]);
}

export function doneWhenView(t: WorkTask): HTMLElement {
  const ul = h("ul", "work-lines");
  for (const l of t.doneWhen) {
    const mark = h("span", `work-lines__mark${l.ticked ? " work-lines__mark--ticked" : ""}`, [l.ticked ? "✓" : ""]);
    mark.setAttribute("aria-hidden", "true");
    ul.append(h("li", "", [mark, h("span", "sr-only", [l.ticked ? "True: " : "Not yet: "]), h("span", "", [l.text])]));
  }
  return h("div", "work-section", [h("h3", "crew-label", ["Done when"]), ul]);
}

export function limitsView(t: WorkTask): HTMLElement {
  const ul = h("ul", "work-limits");
  t.limits.forEach((l, i) => {
    const label = h("span", "", [limitText(l)]);
    label.id = `limit-${t.id}-${i}`;
    const meter = h("meter", "work-limits__meter");
    meter.min = 0;
    meter.max = l.limit;
    meter.value = Math.min(l.used, l.limit);
    meter.setAttribute("aria-labelledby", label.id);
    const li = h("li", "", [label, meter]);
    const hint = limitHint(t, l);
    if (hint) li.append(h("p", "work-limits__hint", [hint]));
    ul.append(li);
  });
  return h("div", "work-section", [h("h3", "crew-label", ["Limits"]), ul]);
}

/** Files shown before "Show all N files". */
const FILES_SHOWN = 10;

function fileList(files: HandIn["files"]): HTMLElement {
  const ul = h("ul", "work-files");
  for (const f of files) {
    const c = fileChange(f);
    const change = h("span", "work-files__change", [c.short]);
    change.setAttribute("aria-hidden", "true");
    ul.append(h("li", "", [h("span", "work-files__path", [f.path]), change, h("span", "sr-only", [`, ${c.words}`])]));
  }
  return ul;
}

/**
 * The work an agent handed in: the commit, its files, and what approving does with it, or the
 * pull request, or why there isn't one. Agent text (branch, paths) as text only.
 */
export function handInView(hi: HandIn, stage: Stage, headingLevel: "h2" | "h3" = "h3", taskId: string | null = null): HTMLElement {
  const parts: Child[] = [h(headingLevel, headingLevel === "h3" ? "crew-label" : "", ["The work"]), h("p", "work-handin__summary", [handInSummary(hi)])];
  // What the work looks like (renders, drawings), read from the commit: each opens full size.
  if (taskId && hi.pictures?.length) {
    parts.push(
      h(
        "ul",
        "work-pictures",
        hi.pictures.map((path) => {
          const href = handInPictureHref(taskId, path);
          const img = h("img", "work-pictures__img");
          img.alt = "";
          img.loading = "lazy";
          img.src = href;
          const a = h("a", "work-pictures__link", [img, h("span", "work-pictures__path", [path])]);
          a.href = href;
          a.target = "_blank";
          a.rel = "noopener";
          a.setAttribute("aria-label", `${path}, full size (new tab)`);
          const li = h("li", "", [a]);
          img.addEventListener("error", () => li.remove());
          return li;
        }),
      ),
    );
  }
  // The pages it hands in (HTML, SVG), as Weemuu's own pictures of them, each with "Open the page".
  if (taskId && hi.pages?.length) parts.push(handInPagesView(taskId, hi.pages.length));
  if (hi.files.length > FILES_SHOWN) {
    parts.push(fileList(hi.files.slice(0, FILES_SHOWN)));
    const more = h("details", "work-files__more", [h("summary", "", [`Show all ${hi.files.length} files`]), fileList(hi.files.slice(FILES_SHOWN))]);
    parts.push(more);
  } else if (hi.files.length) parts.push(fileList(hi.files));
  if (hi.moreFiles) parts.push(h("p", "setup__muted", ["And more files than Weemuu lists here."]));
  const after = handInAfter(hi, stage);
  const line = h("p", `work-handin__after work-handin__after--${after.tone}`, [after.text]);
  parts.push(line);
  if (after.link) {
    const a = button({ label: after.link.label, variant: "quiet", href: after.link.href }) as HTMLAnchorElement;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    parts.push(h("div", "", [a]));
  }
  return h("div", "work-section work-handin", parts);
}
