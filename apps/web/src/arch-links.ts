// The arrows of Made of › Architecture on a wide screen: an SVG over the places, drawn from
// where the parts are on the page, and drawn again whenever they move. The arrows only show
// what the chips in each part's card say in words, so the SVG is hidden from screen readers.
// On a phone (under 600 px) there are no arrows; the chips do the work.
import { LABEL_ALL_UP_TO, lit, orthoRoutes, type Arrow, type Box } from "./arch-links-view.ts";

const SVG = "http://www.w3.org/2000/svg";
export const WIDE = "(min-width: 600px)";
let watching: ResizeObserver | null = null;

const el = <K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string> = {}): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

/** Draws `all` over `box`, between its `[data-end]` elements; `picked` lights its own arrows and dims the rest. */
export function drawArrows(box: HTMLElement, all: Arrow[], picked: string | null): void {
  watching?.disconnect();
  watching = null;
  const paint = () => paintArrows(box, all, picked);
  paint();
  if (typeof ResizeObserver !== "undefined") {
    let last = "";
    watching = new ResizeObserver(() => {
      // Only a change of size moves the parts; drawing the SVG itself must not loop.
      const now = `${box.clientWidth}x${box.clientHeight}`;
      if (now !== last) {
        last = now;
        paint();
      }
    });
    watching.observe(box);
  }
}

function paintArrows(box: HTMLElement, all: Arrow[], picked: string | null): void {
  box.querySelector(":scope > .spaces-links")?.remove();
  if (!all.length || !window.matchMedia(WIDE).matches || !box.isConnected) return;
  const origin = box.getBoundingClientRect();
  const rel = (e: Element): Box => {
    const r = e.getBoundingClientRect();
    return { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height };
  };
  const boxes = new Map<string, Box>();
  const obstacles: Box[] = [];
  for (const e of box.querySelectorAll<HTMLElement>("[data-end]")) {
    const b = rel(e);
    if (!b.width || !b.height) continue;
    boxes.set(e.dataset.end!, b);
    obstacles.push(b);
  }
  const every = all.filter((a) => boxes.has(a.from) && boxes.has(a.to));
  // A picked part shows only its own arrows; the rest step aside so its card reads clearly.
  const on0 = lit(every, picked);
  const drawn = on0 ? every.filter((_, n) => on0.arrows.has(n)) : every;
  const routes = orthoRoutes(drawn, boxes, obstacles, box.clientWidth);
  const on = lit(drawn, picked);
  const svg = el("svg", { class: "spaces-links", width: String(box.clientWidth), height: String(box.clientHeight), "aria-hidden": "true", focusable: "false" });
  const defs = el("defs");
  for (const tone of ["base", "lit", "dim"]) {
    const m = el("marker", { id: `arrow-${tone}`, viewBox: "0 0 10 10", refX: "9", refY: "5", markerUnits: "userSpaceOnUse", markerWidth: "10", markerHeight: "10", orient: "auto-start-reverse" });
    m.append(el("path", { d: "M0,0 L10,5 L0,10 z", class: `spaces-links__head spaces-links__head--${tone}` }));
    defs.append(m);
  }
  svg.append(defs);
  const labels: SVGGElement[] = [];
  drawn.forEach((a, n) => {
    const tone = !on ? "base" : on.arrows.has(n) ? "lit" : "dim";
    const r = routes[n]!;
    const g = el("g", { class: `spaces-links__arrow spaces-links__arrow--${tone}`, "data-from": a.from, "data-to": a.to, "data-how": a.how });
    g.append(el("path", { d: r.d, "marker-end": `url(#arrow-${tone})` }));
    svg.append(g);
    if (tone === "lit" || (tone === "base" && drawn.length <= LABEL_ALL_UP_TO)) {
      const label = el("g", { class: `spaces-links__label spaces-links__label--${tone}`, transform: `translate(${r.label.x} ${r.label.y})` });
      const text = el("text", { "text-anchor": "middle", "dominant-baseline": "central" });
      text.textContent = a.how;
      label.append(el("rect", { rx: "6", ry: "6" }), text);
      labels.push(label);
    }
  });
  // Labels go over every line, each on a pill sized to its word.
  svg.append(...labels);
  box.prepend(svg);
  for (const label of labels) {
    const text = label.querySelector("text")!;
    const w = text.getComputedTextLength() + 12;
    const rect = label.querySelector("rect")!;
    Object.entries({ x: String(-w / 2), y: "-10", width: String(w), height: "20" }).forEach(([k, v]) => rect.setAttribute(k, v));
  }
}
