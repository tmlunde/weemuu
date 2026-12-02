// Company (company.ts draws it): the culture the owner picks (at most two of eight
// styles on a two-axis map), how the owner thinks, and each Weemuu's way. Pure parts, unit-tested.
// The words come from crew-server (lean/culture.ts) in GET /api/company/culture; nothing is
// written twice. Types mirror crew-server's, not imported from it.

export type Way = "explorer" | "maker" | "finisher" | "skeptic";
export type StyleId = "learning" | "purpose" | "enjoyment" | "caring" | "results" | "order" | "authority" | "safety";

export interface StyleWords {
  id: StyleId;
  name: string;
  brings: string;
  watchFor: string;
  will: string;
  /** In percent of the map: x on their own (0) to together (100), y flexible (0) to stable (100). */
  at: { x: number; y: number };
  near: StyleId[];
}
export interface WayWords {
  id: Way;
  name: string;
  line: string;
  does?: string;
}
export interface CompanyPage {
  styles: StyleId[];
  you: Way | null;
  words: { styles: StyleWords[]; ways: WayWords[]; max: number };
}

export const WAYS: readonly Way[] = ["explorer", "maker", "finisher", "skeptic"];
export const isWay = (v: unknown): v is Way => (WAYS as readonly unknown[]).includes(v);

const str = (v: unknown) => typeof v === "string";
function isStyleWords(v: unknown): v is StyleWords {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const at = o.at as Record<string, unknown> | undefined;
  return str(o.id) && str(o.name) && str(o.brings) && str(o.watchFor) && str(o.will) && !!at && typeof at.x === "number" && typeof at.y === "number" && Array.isArray(o.near) && o.near.every(str);
}
const isWayWords = (v: unknown): v is WayWords => !!v && typeof v === "object" && isWay((v as WayWords).id) && str((v as WayWords).name) && str((v as WayWords).line);

/** GET and PUT /api/company/culture, PUT /api/company/you. */
export function isCompanyPage(v: unknown): v is CompanyPage {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const w = o.words as Record<string, unknown> | undefined;
  return (
    Array.isArray(o.styles) &&
    o.styles.every(str) &&
    (o.you === null || isWay(o.you)) &&
    !!w &&
    typeof w.max === "number" &&
    Array.isArray(w.styles) &&
    w.styles.length > 0 &&
    w.styles.every(isStyleWords) &&
    Array.isArray(w.ways) &&
    w.ways.every(isWayWords) &&
    (o.styles as string[]).every((id) => (w.styles as StyleWords[]).some((x) => x.id === id))
  );
}

/** A tap on a style: off if picked; else on, and with more than `max` the first one picked goes. */
export function toggle(picked: readonly StyleId[], id: StyleId, max: number): StyleId[] {
  if (picked.includes(id)) return picked.filter((p) => p !== id);
  return [...picked, id].slice(-max);
}

export const sameStyles = (a: readonly StyleId[], b: readonly StyleId[]) => a.length === b.length && a.every((x) => b.includes(x));

/** The line under the map: what the pick means together. */
export function pairLine(picked: readonly StyleId[], words: readonly StyleWords[]): string {
  const w = (id: StyleId) => words.find((x) => x.id === id);
  const [a, b] = picked.map(w);
  if (!a) return "Pick one or two to lead. Every Weemuu works by them.";
  if (!b) return `Just ${a.name}: simple and clear.`;
  return a.near.includes(b.id) ? `${a.name} and ${b.name} sit side by side on the map: they work well together.` : `${a.name} and ${b.name} sit far apart on the map: they pull in different directions. That can work; it takes more attention.`;
}

/** The saved culture in words: "Learning and Results", or null for none. */
export function cultureName(picked: readonly StyleId[], words: readonly StyleWords[]): string | null {
  const names = picked.map((id) => words.find((x) => x.id === id)?.name ?? id);
  return names.length ? names.join(" and ") : null;
}

/** "a Maker", "an Explorer". */
export const aWay = (w: WayWords) => `${/^[AEIOU]/.test(w.name) ? "an" : "a"} ${w.name}`;

/** What the toast says once the culture is saved. */
export function savedLine(picked: readonly StyleId[], words: readonly StyleWords[]): string {
  const name = cultureName(picked, words);
  return name ? `${name} ${picked.length > 1 ? "lead" : "leads"} now. Every Weemuu works by it from its next run. It's logged.` : "No culture is set now. Weemuus work without one from their next run. It's logged.";
}

/** Why a write was refused, in plain words; never the server's own text. */
export function refusal(status: number, what: string): string {
  if (status === 401) return "Sign in again to change this. Nothing changed.";
  if (status === 403) return `Only the owner changes ${what}. Nothing changed.`;
  if (status === 400) return `Weemuu didn't take that choice for ${what}. Nothing changed.`;
  return `Weemuu couldn't save ${what} right now. Nothing changed. Try again.`;
}

/** Why the page couldn't load. */
export function loadError(status: number): { text: string; signIn: boolean } {
  if (status === 401) return { text: "Sign in to see your company.", signIn: true };
  if (status === 403) return { text: "Only the owner sees the Company page.", signIn: false };
  return { text: "Weemuu couldn't read your company right now. Nothing changed.", signIn: false };
}

/** Where a Weemuu acts on the map (GET /api/company/acts; crew-server lean/company-numbers.ts actsAt). */
export interface Act {
  id: string;
  name: string;
  role: string;
  way: Way | null;
  tasks: number;
  /** null: fewer than 3 tasks in 28 days, not placed. */
  at: { x: number; y: number } | null;
  signals: { together: number; planned: number; options: number | null };
}
const isPoint = (v: unknown): v is { x: number; y: number } => !!v && typeof v === "object" && typeof (v as { x: unknown }).x === "number" && typeof (v as { y: unknown }).y === "number";
function isAct(v: unknown): v is Act {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const s = o.signals as Record<string, unknown> | undefined;
  return str(o.id) && str(o.name) && str(o.role) && (o.way === null || isWay(o.way)) && typeof o.tasks === "number" && (o.at === null || isPoint(o.at)) && !!s && typeof s.together === "number" && typeof s.planned === "number" && (s.options === null || typeof s.options === "number");
}
/** GET /api/company/acts. */
export const isActs = (v: unknown): v is { acts: Act[] } => !!v && typeof v === "object" && Array.isArray((v as { acts?: unknown }).acts) && (v as { acts: unknown[] }).acts.every(isAct);

/** The owner's aim: the middle of their styles on the map. */
export function aimOf(picked: readonly StyleId[], words: readonly StyleWords[]): { x: number; y: number } {
  const at = picked.map((id) => words.find((w) => w.id === id)?.at).filter((p): p is { x: number; y: number } => !!p);
  if (!at.length) return { x: 50, y: 50 };
  return { x: at.reduce((a, p) => a + p.x, 0) / at.length, y: at.reduce((a, p) => a + p.y, 0) / at.length };
}

/** Faces this close or closer count as "close together". */
export const CLOSE = 20;

/** Culture's one answer: where the team acts against what the owner asked for. */
export function cultureSentence(picked: readonly StyleId[], acts: readonly Act[], words: readonly StyleWords[]): { h1: string; sub: string } {
  const name = cultureName(picked, words);
  if (!name) return { h1: "Pick your culture.", sub: "One or two styles every Weemuu works by." };
  const placed = acts.map((a) => a.at).filter((p): p is { x: number; y: number } => !!p);
  if (!placed.length) return { h1: `Your culture: ${name}.`, sub: "Faces show here after 3 tasks each." };
  const c = { x: placed.reduce((a, p) => a + p.x, 0) / placed.length, y: placed.reduce((a, p) => a + p.y, 0) / placed.length };
  const dist = (p: { x: number; y: number }) => Math.hypot(p.x - c.x, p.y - c.y);
  const nearest = [...words].sort((a, b) => dist(a.at) - dist(b.at))[0]!;
  const close = Math.max(...placed.map(dist)) <= CLOSE;
  const h1 = close ? `Your team acts close together, nearer ${nearest.name}.` : `Your team is spread out, nearest ${nearest.name}.`;
  let sub: string;
  if (!picked.includes(nearest.id)) sub = `You asked for ${name}.`;
  else if (picked.length === 1) sub = "Right where you aimed.";
  else sub = `You asked for ${words.find((w) => w.id === picked.find((p) => p !== nearest.id))?.name ?? ""} too.`;
  return { h1, sub };
}

/** "Duuni: 4 tasks. Asked another Weemuu in 2, planned in steps in 4, 3 options per design pick." */
export function measuredLine(a: Act): string {
  if (!a.at) return `${a.name}: ${a.tasks} ${a.tasks === 1 ? "task" : "tasks"} in four weeks, too few to place.`;
  const n = (share: number) => Math.round(share * a.tasks);
  const opts = a.signals.options === null ? "" : `, ${Math.round(a.signals.options * 10) / 10} options per design pick`;
  return `${a.name}: ${a.tasks} tasks. Asked another Weemuu in ${n(a.signals.together)}, planned in steps in ${n(a.signals.planned)}${opts}.`;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Culture map collisions, in pixels: each face is a circle of radius r at its estimate; each style's
 * label is a box (centre x, y; size w, h). A face that covers a label or another face moves out by
 * the shortest way (the smallest push that clears it, plus `gap`), a few rounds until nothing
 * overlaps, and never past the map's edge. Nothing else moves it: a face that covers nothing stays
 * exactly on its estimate, and a nudged one stays as near to it as clearing allows.
 */
export function settle(faces: readonly { x: number; y: number }[], labels: readonly Box[], map: { w: number; h: number }, r = 18, gap = 4): { x: number; y: number }[] {
  const out = faces.map((p) => ({ ...p }));
  const clamp = (q: { x: number; y: number }) => {
    q.x = Math.min(map.w - r, Math.max(r, q.x));
    q.y = Math.min(map.h - r, Math.max(r, q.y));
  };
  const R = r + gap;
  for (let round = 0; round < 24; round += 1) {
    let moved = false;
    for (const q of out) {
      for (const b of labels) {
        const dx = q.x - b.x;
        const dy = q.y - b.y;
        const ox = b.w / 2 + R - Math.abs(dx);
        const oy = b.h / 2 + R - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        // Out by the shorter side; a face on a label's middle goes down (below the name).
        if (ox < oy) q.x += (dx < 0 ? -1 : 1) * ox;
        else q.y += (dy < 0 ? -1 : 1) * oy;
        clamp(q);
        moved = true;
      }
    }
    for (let i = 0; i < out.length; i += 1)
      for (let j = i + 1; j < out.length; j += 1) {
        const a = out[i]!;
        const b = out[j]!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= 2 * R) continue;
        if (d < 0.01) [dx, dy, d] = [1, 0, 1];
        const push = (2 * R - d) / 2;
        a.x -= (dx / d) * push;
        a.y -= (dy / d) * push;
        b.x += (dx / d) * push;
        b.y += (dy / d) * push;
        clamp(a);
        clamp(b);
        moved = true;
      }
    if (!moved) break;
  }
  return out.map((q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
}
