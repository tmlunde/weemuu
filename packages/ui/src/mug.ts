// A Weemuu's mug in the coffee room (docs/plans/coffee.md §4, C4): a role cue like the headset
// and the pencil, chosen by its way of thinking. Drawn beside the face (not in the creature), so
// it can tilt for a sip. Small, quiet, decorative (aria-hidden): the name next to the face says who.
//   finisher  plain and always full
//   explorer  painted in the last palette it made (the sky's colour today, then its own)
//   maker     plain, with a sticker in its own colour
//   skeptic   chipped; still works, which it finds reassuring
//   none      plain
// Colours: the mug's white and ink outline are tokens; the paint is the Weemuu's own.

export type MugWay = "explorer" | "maker" | "finisher" | "skeptic" | null;

const NS = "http://www.w3.org/2000/svg";
const el = (tag: string, attrs: Record<string, string>): SVGElement => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

/** The body's outline: a cup 13 wide, 15 tall, its rim at y 6. */
const BODY = "M2 6h13v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V6z";
const HANDLE = "M15 9h2a3 3 0 0 1 0 6h-2";

export interface MugOptions {
  way: MugWay;
  /** The Weemuu's own colour (its sticker, its paint). */
  colour: string;
  /** The explorer's palette, newest first (the sky's colour today); its own colour when none. */
  palette?: readonly string[];
  /** Size in px of the mug's height; 24 by default. */
  size?: number;
}

/** One shape of the mug: inside the cup (clipped to it) or on top. */
export interface MugShape {
  tag: "rect" | "circle" | "path";
  attrs: Record<string, string>;
  inside: boolean;
}

/** What a mug is made of, by way (pure; mug() draws it). */
export function mugShapes(o: Pick<MugOptions, "way" | "colour" | "palette">): MugShape[] {
  const out: MugShape[] = [{ tag: "path", attrs: { d: BODY, class: "wf-mug__body" }, inside: false }];
  if (o.way === "explorer") {
    // Three bands of its last palette, painted round the cup.
    const p = [...(o.palette ?? []), o.colour, o.colour].slice(0, 3);
    p.forEach((c, i) => out.push({ tag: "rect", attrs: { x: "0", y: String(9 + i * 4), width: "22", height: "4", fill: c }, inside: true }));
  } else if (o.way === "maker") {
    out.push({ tag: "circle", attrs: { cx: "8.5", cy: "14", r: "3", fill: o.colour }, inside: true });
  } else if (o.way === "finisher") {
    // Always full: the coffee shows at the rim.
    out.push({ tag: "rect", attrs: { x: "0", y: "6", width: "22", height: "2.4", class: "wf-mug__coffee" }, inside: true });
  }
  out.push({ tag: "path", attrs: { d: BODY, class: "wf-mug__line" }, inside: false }, { tag: "path", attrs: { d: HANDLE, class: "wf-mug__line" }, inside: false });
  // The chip: a small notch out of the rim, in the ground's colour.
  if (o.way === "skeptic") out.push({ tag: "path", attrs: { d: "M10.2 5.3l1.2 2 1.3-2z", class: "wf-mug__chip" }, inside: false });
  return out;
}

let clips = 0;

/** The mug as an SVG, class wf-mug and data-way, ready to tilt for a sip (face.css). */
export function mug(o: MugOptions): SVGSVGElement {
  const size = Math.max(16, Math.round(o.size ?? 24));
  const svg = el("svg", { class: "wf-mug", viewBox: "0 0 22 24", width: String(Math.round((size * 22) / 24)), height: String(size), "aria-hidden": "true", focusable: "false", "data-way": o.way ?? "none" }) as SVGSVGElement;
  const clip = `wf-mug-${++clips}`;
  const defs = el("defs", {});
  const cp = el("clipPath", { id: clip });
  cp.append(el("path", { d: BODY }));
  defs.append(cp);
  const inside = el("g", { "clip-path": `url(#${clip})` });
  svg.append(defs);
  const shapes = mugShapes(o);
  // The body first, then the paint inside it, then the outline on top.
  svg.append(el(shapes[0]!.tag, shapes[0]!.attrs), inside);
  for (const s of shapes.slice(1)) (s.inside ? inside : svg).append(el(s.tag, s.attrs));
  return svg;
}
