// How a Weemuu moves: its temperament. The same squashy creature, but an explorer glances around
// and peeks, a maker bounces and fidgets, a finisher keeps steady and nods, a skeptic is slow, with
// a side-eye and one brow up. The way (agent.way, culture.ts) picks the preset; a small jitter from
// the Weemuu's id makes two makers still differ. The cast keep their own hand-tuned temperaments.
// Live faces only: stills and sprites stay in the plain key pose (brain.ts staticPose).

export type Way = "explorer" | "maker" | "finisher" | "skeptic";
export const WAYS: readonly Way[] = ["explorer", "maker", "finisher", "skeptic"];
export const isWay = (v: unknown): v is Way => typeof v === "string" && (WAYS as readonly string[]).includes(v);

/** The small things a Weemuu does now and then while it idles (a "moment"). */
export type GestureKind = "stretch" | "yawn" | "flick" | "double-take" | "sway" | "hum" | "scratch" | "peek" | "shake" | "nod-off";
export const GESTURES: readonly GestureKind[] = ["stretch", "yawn", "flick", "double-take", "sway", "hum", "scratch", "peek", "shake", "nod-off"];
export const isGesture = (v: unknown): v is GestureKind => typeof v === "string" && (GESTURES as readonly string[]).includes(v);
/** How long each gesture takes, in seconds. */
export const GESTURE_SECONDS: Record<GestureKind, number> = { stretch: 1.7, yawn: 1.9, flick: 0.55, "double-take": 1.5, sway: 2.4, hum: 2.4, scratch: 1.6, peek: 1.6, shake: 0.9, "nod-off": 2.8 };
/** The gestures that may also happen while working (thinking, reading, writing): small ones. */
export const WORK_GESTURES: readonly GestureKind[] = ["flick", "scratch", "hum", "stretch"];

export interface Temperament {
  /** Speed and stiffness (1 = the brand Weemuu). */
  energy: number;
  /** Slowness of blinks, glances and breath (1 = the brand Weemuu). */
  calm: number;
  /** How far it squashes when it bobs and boings. */
  bounce: number;
  /** How wide and how often it glances around. */
  curiosity: number;
  /** How often it does a gesture. */
  fidget: number;
  /** Which way it leans when it thinks: 1 right, -1 left. */
  side: 1 | -1;
  /** One brow raised a little at rest (the skeptic's). */
  brow: number;
  think: "tap" | "squint" | "hum";
  write: "nod" | "scribble";
  happy: "boing" | "wiggle" | "cheer";
  /** How it asks for you: the hop and wave, or (calmer ones) a lean in and wave. */
  needs: "hop" | "lean";
  /** How likely each gesture is, relative to the others. */
  gestures: Partial<Record<GestureKind, number>>;
}

const PRESETS: Record<Way, Temperament> = {
  explorer: { energy: 1.15, calm: 0.85, bounce: 1.0, curiosity: 1.5, fidget: 1.15, side: 1, brow: 0, think: "hum", write: "scribble", happy: "wiggle", needs: "hop", gestures: { peek: 3, "double-take": 3, flick: 2, sway: 1, stretch: 1, hum: 1 } },
  maker: { energy: 1.3, calm: 0.75, bounce: 1.3, curiosity: 1.0, fidget: 1.4, side: 1, brow: 0, think: "tap", write: "scribble", happy: "cheer", needs: "hop", gestures: { sway: 3, flick: 2, shake: 2, hum: 2, scratch: 1, stretch: 1 } },
  finisher: { energy: 0.7, calm: 1.4, bounce: 0.8, curiosity: 0.7, fidget: 0.6, side: 1, brow: 0, think: "tap", write: "nod", happy: "boing", needs: "lean", gestures: { stretch: 2, hum: 1, scratch: 1, "nod-off": 1, yawn: 1 } },
  skeptic: { energy: 0.6, calm: 1.5, bounce: 0.7, curiosity: 0.9, fidget: 0.7, side: -1, brow: 0.25, think: "squint", write: "nod", happy: "boing", needs: "lean", gestures: { "double-take": 2, scratch: 2, yawn: 1, stretch: 1, "nod-off": 1 } },
};

/** The cast's own temperaments, tuned with their looks (brain.ts DEFS keeps their energy and calm). */
const CAST: Record<string, Temperament> = {
  weemuu: { energy: 1.0, calm: 1.0, bounce: 1.1, curiosity: 1.2, fidget: 1.0, side: 1, brow: 0, think: "tap", write: "nod", happy: "cheer", needs: "hop", gestures: { sway: 2, flick: 2, peek: 2, stretch: 1, hum: 1, "double-take": 1 } },
  duuni: { energy: 0.55, calm: 1.7, bounce: 0.8, curiosity: 0.8, fidget: 0.6, side: -1, brow: 0, think: "tap", write: "nod", happy: "boing", needs: "lean", gestures: { stretch: 2, scratch: 2, hum: 1, "nod-off": 1 } },
  feeni: { energy: 1.35, calm: 0.7, bounce: 1.3, curiosity: 1.4, fidget: 1.4, side: 1, brow: 0, think: "hum", write: "scribble", happy: "wiggle", needs: "hop", gestures: { sway: 3, hum: 2, flick: 2, peek: 1, shake: 1 } },
  formi: { energy: 0.4, calm: 1.4, bounce: 0.7, curiosity: 0.6, fidget: 0.5, side: 1, brow: 0, think: "squint", write: "nod", happy: "boing", needs: "lean", gestures: { stretch: 2, yawn: 2, "nod-off": 2, scratch: 1 } },
  kooti: { energy: 0.75, calm: 1.0, bounce: 0.9, curiosity: 1.0, fidget: 0.8, side: 1, brow: 0, think: "squint", write: "nod", happy: "boing", needs: "lean", gestures: { "double-take": 3, scratch: 2, shake: 1, yawn: 1 } },
};

/** A small seeded random source (mulberry32) from a string: the same Weemuu jitters the same way. */
export function seeded(s: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The plain temperament: how a creature moves with none given (tests, and the cast's defaults). */
export function plainTemperament(o: { id: string; energy: number; calm: number }): Temperament {
  return CAST[o.id] ? { ...CAST[o.id]!, energy: o.energy, calm: o.calm } : { ...PRESETS.maker, energy: o.energy, calm: o.calm, bounce: 1, curiosity: 1, fidget: 1, think: "tap", write: "nod", happy: "boing", needs: "hop" };
}

/**
 * A Weemuu's temperament: its way's preset with a jitter from its id (seed). A cast member with no
 * way keeps its own; anyone else with no way gets one picked from its id, so every face differs.
 * `energy` and `calm` of a cast member stay its own (they were tuned with its look).
 */
export function temperamentFor(o: { key: string; seed: string; way?: Way | null | undefined; energy: number; calm: number }): Temperament {
  const r = seeded(`${o.seed}:temperament`);
  const cast = CAST[o.key];
  const way: Way | null = o.way ?? (cast ? null : WAYS[Math.floor(r() * WAYS.length)]!);
  const base = way ? PRESETS[way] : cast!;
  const j = (v: number, amt = 0.12) => +(v * (1 + (r() * 2 - 1) * amt)).toFixed(3);
  const gestures: Partial<Record<GestureKind, number>> = {};
  for (const [k, w] of Object.entries(base.gestures) as [GestureKind, number][]) gestures[k] = j(w, 0.3);
  return {
    ...base,
    energy: cast ? o.energy : j(base.energy),
    calm: cast ? o.calm : j(base.calm),
    bounce: j(base.bounce),
    curiosity: j(base.curiosity),
    fidget: j(base.fidget),
    // The cast lean their own way; anyone else from its id.
    side: cast ? cast.side : r() < 0.5 ? -1 : 1,
    gestures,
  };
}

/** One gesture, picked by weight: `allowed` limits the choice (while working), `roll` is 0..1. */
export function pickGesture(t: Temperament, roll: number, allowed: readonly GestureKind[] = GESTURES): GestureKind | null {
  const list = allowed.map((k) => [k, t.gestures[k] ?? 0] as const).filter(([, w]) => w > 0);
  const sum = list.reduce((s, [, w]) => s + w, 0);
  if (!sum) return null;
  let x = roll * sum;
  for (const [k, w] of list) {
    x -= w;
    if (x < 0) return k;
  }
  return list[list.length - 1]![0];
}
