// What each part of Made of › Architecture connects to (plan doc, "step 13"). Weemuu reads
// the links from the repo; this turns them into arrows for a desktop (sites → services →
// packages, each labelled), the chips a phone shows instead ("Sends to api · Needs postgres"),
// and the stubs for ends outside the repo. Pure, so it is unit-tested; project.ts and
// arch-links.ts put it on the page.
import type { ItemLink, ViewItem } from "./projects-view.ts";

export const NO_LINKS = "Nothing in the repo says how these connect yet.";
export type How = ItemLink["how"];

/** The id an end goes by on the page: a part's item id, or "outside:<name>" for a stub. */
export const endOf = (l: Pick<ItemLink, "to" | "name">): string => l.to ?? `outside:${l.name}`;

export interface Arrow {
  from: string;
  to: string;
  how: How;
  /** Where the repo says so, "<file>:<line>". */
  why: string;
}

const live = (items: ViewItem[]) => items.filter((i) => i.state !== "retired");

/** Every arrow between parts that are in the repo now, and to the stubs outside it. */
export function arrows(items: ViewItem[]): Arrow[] {
  const here = new Set(live(items).map((i) => i.id));
  return live(items).flatMap((i) => (i.links ?? []).filter((l) => l.outside || (l.to !== null && here.has(l.to))).map((l) => ({ from: i.id, to: endOf(l), how: l.how, why: l.why })));
}

/**
 * The part Made of opens on when the owner hasn't clicked one: one that differs from the
 * picture, else the part with the most connections (the design opens on api, the hub), else
 * the first part still in the repo. Never a loose package when something connects.
 */
export function firstPart(items: ViewItem[], differs: (id: string) => boolean): ViewItem | null {
  const here = live(items);
  const odd = here.find((i) => differs(i.id)) ?? items.find((i) => differs(i.id));
  if (odd) return odd;
  const all = arrows(items);
  const degree = (id: string) => all.filter((a) => a.from === id || a.to === id).length;
  let best: ViewItem | null = null;
  for (const i of here) if (degree(i.id) > (best ? degree(best.id) : 0)) best = i;
  return best ?? here[0] ?? items[0] ?? null;
}

/** The ends outside the repo, once each, by name: stubs, not parts. */
export function stubs(items: ViewItem[]): { id: string; name: string }[] {
  const names = new Set(live(items).flatMap((i) => (i.links ?? []).filter((l) => l.outside).map((l) => l.name)));
  return [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ id: `outside:${name}`, name }));
}

export interface ChipEnd {
  /** The part to jump to, or null for an end outside the repo. */
  id: string | null;
  name: string;
  why: string;
}
export interface ChipGroup {
  label: string;
  ends: ChipEnd[];
}

const OUT: Record<How, string> = { sends: "Sends to", needs: "Needs", uses: "Uses" };
const IN: Record<How, string> = { sends: "Gets traffic from", needs: "Needed by", uses: "Used by" };
const ORDER: How[] = ["sends", "needs", "uses"];

/** A part's connections in words, both ways: what it sends to, needs and uses, then what sends to, needs and uses it. */
export function chipGroups(items: ViewItem[], itemId: string): ChipGroup[] {
  const all = arrows(items);
  const title = (id: string) => items.find((i) => i.id === id)?.title ?? id;
  const groups: ChipGroup[] = [];
  for (const how of ORDER) {
    const out = all.filter((a) => a.from === itemId && a.how === how);
    if (out.length) groups.push({ label: OUT[how], ends: out.map((a) => (a.to.startsWith("outside:") ? { id: null, name: a.to.slice("outside:".length), why: a.why } : { id: a.to, name: title(a.to), why: a.why })) });
  }
  for (const how of ORDER) {
    const inn = all.filter((a) => a.to === itemId && a.how === how);
    if (inn.length) groups.push({ label: IN[how], ends: inn.map((a) => ({ id: a.from, name: title(a.from), why: a.why })) });
  }
  return groups;
}

/** What lights up when a part is clicked: its arrows (by index) and the parts at their other ends. */
export function lit(all: Arrow[], picked: string | null): { arrows: Set<number>; parts: Set<string> } | null {
  if (!picked) return null;
  const arrowsLit = new Set<number>();
  const parts = new Set<string>([picked]);
  all.forEach((a, n) => {
    if (a.from === picked || a.to === picked) {
      arrowsLit.add(n);
      parts.add(a.from);
      parts.add(a.to);
    }
  });
  return { arrows: arrowsLit, parts };
}

/** Beyond this many arrows, only the lit ones carry a label, or the labels would pile up. */
export const LABEL_ALL_UP_TO = 16;

// ---- geometry ----

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Route {
  /** An SVG path, from the edge of one box to the edge of the other. */
  d: string;
  /** Where the label goes: just past the start, in the gap below or above the part it leaves, where no part covers it. */
  label: { x: number; y: number };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/**
 * Where along its edges each arrow leaves and arrives (-1…1), so several at one part fan out.
 * They fan out in the order of the other ends from left to right (`x`), so they don't cross.
 */
export function slots(all: Arrow[], x: (id: string) => number): { from: number; to: number }[] {
  const spread = (n: number, of: number) => (of < 2 ? 0 : -0.8 + (1.6 * n) / (of - 1));
  const outs = new Map<string, number[]>();
  const ins = new Map<string, number[]>();
  all.forEach((a, n) => {
    outs.set(a.from, [...(outs.get(a.from) ?? []), n]);
    ins.set(a.to, [...(ins.get(a.to) ?? []), n]);
  });
  for (const list of outs.values()) list.sort((p, q) => x(all[p]!.to) - x(all[q]!.to) || p - q);
  for (const list of ins.values()) list.sort((p, q) => x(all[p]!.from) - x(all[q]!.from) || p - q);
  return all.map((a, n) => {
    const o = outs.get(a.from)!;
    const i = ins.get(a.to)!;
    return { from: spread(o.indexOf(n), o.length), to: spread(i.indexOf(n), i.length) };
  });
}

// ---- the drawing pass (step 14): order to cut crossings, route through the gaps ----

/** How many pairs of arrows cross between the same two places, given each part's order there. */
export function crossings<T extends { id: string }>(places: { items: T[] }[], all: Arrow[]): number {
  const at = new Map<string, { place: number; n: number }>();
  places.forEach((p, k) => p.items.forEach((it, n) => at.set(it.id, { place: k, n })));
  const pairs = all
    .map((a) => ({ a: at.get(a.from), b: at.get(a.to) }))
    .filter((x): x is { a: { place: number; n: number }; b: { place: number; n: number } } => !!x.a && !!x.b && x.a.place !== x.b.place)
    .map((x) => (x.a.place < x.b.place ? { p: x.a.place, q: x.b.place, u: x.a.n, v: x.b.n } : { p: x.b.place, q: x.a.place, u: x.b.n, v: x.a.n }));
  let n = 0;
  for (let i = 0; i < pairs.length; i++)
    for (let j = i + 1; j < pairs.length; j++) {
      const s = pairs[i]!;
      const t = pairs[j]!;
      if (s.p === t.p && s.q === t.q && (s.u - t.u) * (s.v - t.v) < 0) n++;
    }
  return n;
}

/**
 * The parts of each place in the order that crosses the fewest arrows: each part moves to the
 * mean position of the parts it links to (a barycentre), a few sweeps down the places and back
 * up, and the order with the fewest crossings wins. Parts that link within a place come
 * together. The places themselves keep their order (sites, then services, then packages).
 */
export function orderPlaces<P extends { items: { id: string }[] }>(places: P[], all: Arrow[]): P[] {
  let best = places.map((p) => ({ ...p, items: [...p.items] }));
  let bestCount = crossings(best, all);
  const work = places.map((p) => ({ ...p, items: [...p.items] }));
  const nbrs = new Map<string, string[]>();
  for (const a of all) {
    nbrs.set(a.from, [...(nbrs.get(a.from) ?? []), a.to]);
    nbrs.set(a.to, [...(nbrs.get(a.to) ?? []), a.from]);
  }
  const pos = new Map<string, number>();
  const measure = () => work.forEach((p) => p.items.forEach((it, n) => pos.set(it.id, p.items.length < 2 ? 0.5 : n / (p.items.length - 1))));
  measure();
  const sweep = (order: number[]) => {
    for (const k of order) {
      const p = work[k]!;
      const own = new Map(p.items.map((it) => [it.id, pos.get(it.id)!]));
      const bary = new Map(
        p.items.map((it) => {
          const others = (nbrs.get(it.id) ?? []).filter((o) => pos.has(o));
          return [it.id, others.length ? others.reduce((s, o) => s + pos.get(o)!, 0) / others.length : own.get(it.id)!] as const;
        }),
      );
      p.items.sort((x, y) => bary.get(x.id)! - bary.get(y.id)!);
      measure();
    }
  };
  const down = work.map((_, k) => k);
  for (let r = 0; r < 4; r++) {
    sweep(down);
    sweep([...down].reverse());
    const c = crossings(work, all);
    if (c < bestCount) {
      bestCount = c;
      best = work.map((p) => ({ ...p, items: [...p.items] }));
    }
  }
  // Parts that link within a place sit side by side, when that crosses no more arrows.
  for (const p of best) {
    const here = new Set(p.items.map((i) => i.id));
    for (const l of all.filter((x) => here.has(x.from) && here.has(x.to))) {
      const u = p.items.findIndex((i) => i.id === l.from);
      const v = p.items.findIndex((i) => i.id === l.to);
      if (Math.abs(u - v) <= 1) continue;
      const before = crossings(best, all);
      const saved = [...p.items];
      const [moved] = p.items.splice(v, 1);
      p.items.splice(p.items.findIndex((i) => i.id === l.from) + 1, 0, moved!);
      if (crossings(best, all) > before) p.items.splice(0, p.items.length, ...saved);
    }
  }
  return best;
}

/** The horizontal bands the parts sit in: obstacles whose heights overlap share a band. */
export function bandsOf(obstacles: Box[]): { top: number; bottom: number }[] {
  const out: { top: number; bottom: number }[] = [];
  for (const o of [...obstacles].sort((a, b) => a.top - b.top)) {
    const last = out.at(-1);
    if (last && o.top < last.bottom - 1) last.bottom = Math.max(last.bottom, o.top + o.height);
    else out.push({ top: o.top, bottom: o.top + o.height });
  }
  return out;
}

type Pt = { x: number; y: number };

/** A path through points with rounded corners (radius up to 8 px). */
export function roundedPath(pts: Pt[]): string {
  const p = pts.filter((q, n) => n === 0 || Math.abs(q.x - pts[n - 1]!.x) > 0.5 || Math.abs(q.y - pts[n - 1]!.y) > 0.5);
  if (p.length < 2) return "";
  let d = `M${r1(p[0]!.x)},${r1(p[0]!.y)}`;
  for (let n = 1; n < p.length - 1; n++) {
    const a = p[n - 1]!;
    const b = p[n]!;
    const c = p[n + 1]!;
    const r = Math.min(8, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
    const ux = Math.sign(b.x - a.x);
    const uy = Math.sign(b.y - a.y);
    const vx = Math.sign(c.x - b.x);
    const vy = Math.sign(c.y - b.y);
    d += ` L${r1(b.x - ux * r)},${r1(b.y - uy * r)} Q${r1(b.x)},${r1(b.y)} ${r1(b.x + vx * r)},${r1(b.y + vy * r)}`;
  }
  const z = p.at(-1)!;
  return `${d} L${r1(z.x)},${r1(z.y)}`;
}

const PAD = 6;
/** Whether obstacle o is box b or holds it (a part with its open card): its own lines may touch it. */
const holds = (o: Box, b: Box) => o.left <= b.left + 0.5 && o.top <= b.top + 0.5 && o.left + o.width >= b.left + b.width - 0.5 && o.top + o.height >= b.top + b.height - 0.5;
const hits = (o: Box, x1: number, y1: number, x2: number, y2: number) =>
  Math.min(x1, x2) < o.left + o.width + PAD && Math.max(x1, x2) > o.left - PAD && Math.min(y1, y2) < o.top + o.height + PAD && Math.max(y1, y2) > o.top - PAD;

/**
 * The arrows as right-angled paths with rounded corners that run in the gaps: out of a part
 * into the gap below (or above) its band, along that gap, down (or up) a free channel between
 * the parts of the bands in between, along the gap next to the other part, and into it. Arrows
 * sharing a gap get their own lane in it; each label sits on its arrow in a gap, never on a part.
 * Two parts side by side in one band with nothing between them get a straight line.
 * `ends` are the boxes the arrows attach to, `obstacles` everything an arrow must not cross
 * (the parts and the open detail card), `width` the drawing's width.
 */
export function orthoRoutes(all: Arrow[], ends: Map<string, Box>, obstacles: Box[], width: number): Route[] {
  const bands = bandsOf(obstacles);
  const bandOf = (b: Box) => {
    const mid = b.top + b.height / 2;
    const i = bands.findIndex((x) => mid >= x.top - 1 && mid <= x.bottom + 1);
    return i < 0 ? 0 : i;
  };
  const gap = (g: number) => ({ top: g < 0 ? bands[0]!.top - 32 : bands[g]!.bottom, bottom: g + 1 >= bands.length ? bands[bands.length - 1]!.bottom + 32 : bands[g + 1]!.top });
  const at = slots(all, (id) => {
    const b = ends.get(id)!;
    return b.left + b.width / 2;
  });
  type Plan = { a: Box; b: Box; ax: number; bx: number; straight: boolean; gs: number; ge: number; down: boolean; same: boolean };
  const plans: Plan[] = all.map((arrow, n) => {
    const a = ends.get(arrow.from)!;
    const b = ends.get(arrow.to)!;
    const ax = a.left + a.width / 2 + (at[n]!.from * a.width) / 3;
    const bx = b.left + b.width / 2 + (at[n]!.to * b.width) / 3;
    const i = bandOf(a);
    const j = bandOf(b);
    if (i === j) {
      const y = (Math.max(a.top, b.top) + Math.min(a.top + a.height, b.top + b.height)) / 2;
      const x1 = b.left >= a.left ? a.left + a.width : a.left;
      const x2 = b.left >= a.left ? b.left : b.left + b.width;
      const free = obstacles.every((o) => holds(o, a) || holds(o, b) || !hits(o, x1 + PAD + 1, y, x2 - PAD - 1, y));
      const g = i < bands.length - 1 ? i : i - 1;
      return { a, b, ax, bx, straight: free && Math.abs(x2 - x1) > 24, gs: g, ge: g, down: g >= i, same: true };
    }
    return j > i ? { a, b, ax, bx, straight: false, gs: i, ge: j - 1, down: true, same: false } : { a, b, ax, bx, straight: false, gs: i - 1, ge: j, down: false, same: false };
  });
  // Lanes: each use of a gap gets its own height in it, ordered by where its run starts.
  const uses = new Map<number, { n: number; key: number }[]>();
  plans.forEach((p, n) => {
    if (p.straight) return;
    for (const g of new Set([p.gs, p.ge])) uses.set(g, [...(uses.get(g) ?? []), { n, key: g === p.gs ? p.ax : p.bx }]);
  });
  const laneY = new Map<string, number>();
  for (const [g, list] of uses) {
    list.sort((x, y) => x.key - y.key || x.n - y.n);
    const { top, bottom } = gap(g);
    list.forEach((u, k) => laneY.set(`${u.n}:${g}`, top + ((bottom - top) * (k + 1)) / (list.length + 1)));
  }
  const usedX: { x: number; y1: number; y2: number }[] = [];
  return plans.map((p, n) => {
    if (p.straight) {
      const right = p.b.left >= p.a.left;
      const y = (Math.max(p.a.top, p.b.top) + Math.min(p.a.top + p.a.height, p.b.top + p.b.height)) / 2;
      const x1 = right ? p.a.left + p.a.width : p.a.left;
      const x2 = right ? p.b.left : p.b.left + p.b.width;
      return { d: roundedPath([{ x: x1, y }, { x: x2, y }]), label: { x: r1((x1 + x2) / 2), y: r1(y) } };
    }
    const y1 = laneY.get(`${n}:${p.gs}`)!;
    const y2 = laneY.get(`${n}:${p.ge}`)!;
    // Out of the part on the side that faces the gap, and into the other the same way.
    const outY = p.down ? p.a.top + p.a.height : p.a.top;
    const inY = p.same ? outY === p.a.top + p.a.height ? p.b.top + p.b.height : p.b.top : p.down ? p.b.top : p.b.top + p.b.height;
    const pts: Pt[] = [{ x: p.ax, y: outY }, { x: p.ax, y: y1 }];
    if (p.gs !== p.ge) {
      // A channel between the bands in between: straight under the target if free, else the free gap nearest to it.
      const lo = Math.min(y1, y2);
      const hi = Math.max(y1, y2);
      const free = (x: number) => x > 4 && x < width - 4 && obstacles.every((o) => !hits(o, x, lo, x, hi)) && usedX.every((u) => Math.abs(u.x - x) > 5 || u.y2 < lo || u.y1 > hi);
      const between = obstacles.filter((o) => o.top < hi && o.top + o.height > lo).sort((a, b) => a.left - b.left);
      const cands = [p.bx, p.ax];
      for (let k = 0; k < between.length - 1; k++) {
        const l = between[k]!.left + between[k]!.width;
        const r = between[k + 1]!.left;
        if (r - l > 2 * PAD + 4) for (let s = -2; s <= 2; s++) cands.push((l + r) / 2 + s * 6);
      }
      if (between.length) {
        const minL = Math.min(...between.map((o) => o.left));
        const maxR = Math.max(...between.map((o) => o.left + o.width));
        for (let s = 0; s < 4; s++) cands.push(minL - PAD - 6 - s * 6, maxR + PAD + 6 + s * 6);
      }
      const x = cands.filter(free).sort((u, v) => Math.abs(u - p.bx) + Math.abs(u - p.ax) * 0.25 - (Math.abs(v - p.bx) + Math.abs(v - p.ax) * 0.25))[0] ?? width - 8;
      usedX.push({ x, y1: lo, y2: hi });
      pts.push({ x, y: y1 }, { x, y: y2 });
    }
    pts.push({ x: p.bx, y: y2 }, { x: p.bx, y: inY });
    // The label on the arrow's first run along a gap, or by its start when it goes straight on.
    const run = Math.abs((pts[2]?.x ?? p.ax) - p.ax);
    const label = run > 48 ? { x: r1(p.ax + Math.sign((pts[2]?.x ?? p.ax) - p.ax) * Math.min(run / 2, 40)), y: r1(y1) } : { x: r1(p.ax), y: r1((outY + y1) / 2) };
    return { d: roundedPath(pts), label };
  });
}
