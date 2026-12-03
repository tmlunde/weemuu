// The weemuu commercial (promo.html, rendered to video by `pnpm promo`): its timeline, its words
// and its layout, as pure maths. promo.ts draws it from the time alone, so a frame at a given time
// always looks the same: the video is rendered frame by frame on a stepped clock.
import type { FaceState, GestureKind } from "@workforce/ui";

/** How long it runs, in seconds. */
export const PROMO_SECONDS = 15;

export type CastId = "duuni" | "feeni" | "weemuu" | "formi" | "kooti";
export interface Actor {
  id: CastId;
  name: string;
  role: string;
  /** Its place in the row, left to right. */
  slot: number;
  /** When it pops in (the brand Weemuu is there from the start). */
  popAt: number;
}
export const ACTORS: readonly Actor[] = [
  { id: "duuni", name: "Duuni", role: "Tech Lead", slot: 0, popAt: 2.8 },
  { id: "feeni", name: "Feeni", role: "Designer", slot: 1, popAt: 2.4 },
  { id: "weemuu", name: "Weemuu", role: "", slot: 2, popAt: 0 },
  { id: "formi", name: "Formi", role: "Industrial designer", slot: 3, popAt: 3.2 },
  { id: "kooti", name: "Kooti", role: "Tester", slot: 4, popAt: 3.6 },
];

/** Something a face does at a moment: a state, a gesture or a laugh. */
export interface Cue {
  at: number;
  who: CastId | "all";
  state?: FaceState;
  gesture?: GestureKind;
}

const each = (at: number, step: number, order: CastId[], c: Omit<Cue, "at" | "who">): Cue[] => order.map((who, i) => ({ at: +(at + i * step).toFixed(3), who, ...c }));

/** The story: wake, meet the team, work, ask you, cheer. */
export const CUES: readonly Cue[] = [
  { at: 0, who: "weemuu", state: "asleep" },
  { at: 0.9, who: "weemuu", state: "idle" },
  { at: 1.0, who: "weemuu", gesture: "stretch" },
  // Each one arrives with its own gesture: its temperament.
  { at: 2.75, who: "feeni", gesture: "sway" },
  { at: 3.15, who: "duuni", gesture: "scratch" },
  { at: 3.55, who: "formi", gesture: "yawn" },
  { at: 3.95, who: "kooti", gesture: "double-take" },
  // They work.
  { at: 5.0, who: "duuni", state: "think" },
  { at: 5.1, who: "feeni", state: "write" },
  { at: 5.2, who: "weemuu", state: "read" },
  { at: 5.3, who: "formi", state: "write" },
  { at: 5.4, who: "kooti", state: "think" },
  { at: 7.2, who: "kooti", gesture: "scratch" },
  { at: 7.6, who: "feeni", gesture: "flick" },
  // They ask you.
  ...each(9.0, 0.08, ["weemuu", "feeni", "duuni", "formi", "kooti"], { state: "needs" }),
  // You say yes: they cheer, each its own way.
  ...each(11.0, 0.06, ["weemuu", "feeni", "duuni", "formi", "kooti"], { state: "happy" }),
  { at: 12.6, who: "weemuu", state: "idle" },
  { at: 13.0, who: "weemuu", gesture: "sway" },
];

/** The cues that happen after `prev` up to and including `now` (each exactly once across frames). */
export function cuesBetween(prev: number, now: number, cues: readonly Cue[] = CUES): Cue[] {
  return cues.filter((c) => (prev < 0 ? c.at >= 0 : c.at > prev) && c.at <= now);
}

/** The words on screen, each with when it shows. */
export const CAPTIONS = [
  { text: "Meet your team.", from: 2.0, to: 4.6 },
  { text: "They plan, build and test.", from: 4.8, to: 8.6 },
  { text: "You say yes.", from: 8.8, to: 12.0 },
] as const;
/** The steps every task goes through (the app says Verify; the film says Test, the word people know). */
export const STEPS = ["Brief", "Design", "Plan", "Build", "Test", "Ship"] as const;
/** When each step's chip shows; the last lights up when you say yes. */
export const STEP_AT = [4.9, 5.5, 6.1, 6.7, 7.3, 11.0] as const;
export const ASK = { who: "Feeni", text: "The new map page is ready. Ship it?", yes: "Yes, ship it", in: 8.9, press: 10.9, out: 11.5 } as const;
export const END = { at: 12.2, line: "Your AI team, with faces.", url: "weemuu.com" } as const;

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** How far `t` is through a..b, 0..1. */
export const span = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
export const easeOut = (x: number): number => 1 - Math.pow(1 - x, 3);
export const easeInOut = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
/** A pop: past 1 and back (the faces arriving). */
export const backOut = (x: number): number => {
  const c = 1.9;
  return x <= 0 ? 0 : 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

export interface Layout {
  /** The size of a face in the row, and of the brand Weemuu alone at the start and the end. */
  face: number;
  big: number;
  /** The centre of each slot, and the row's centre line. */
  slotX: number[];
  rowY: number;
  /** Where the words and the chips and the ask sit (their centre lines). */
  captionY: number;
  chipsY: number;
  askY: number;
  /** The font sizes. */
  caption: number;
  small: number;
}

/** Where everything goes in a w × h frame (1080 × 1920 upright, 1920 × 1080 wide). */
export function layoutFor(w: number, h: number): Layout {
  const upright = h > w;
  const unit = Math.min(w, h);
  const face = Math.round(unit * (upright ? 0.175 : 0.19));
  const gap = Math.round(face * 0.12);
  const rowW = face * 5 + gap * 4;
  const left = (w - rowW) / 2 + face / 2;
  return {
    face,
    big: face * 2,
    slotX: [0, 1, 2, 3, 4].map((i) => Math.round(left + i * (face + gap))),
    rowY: Math.round(h * (upright ? 0.44 : 0.47)),
    captionY: Math.round(h * (upright ? 0.24 : 0.16)),
    chipsY: Math.round(h * (upright ? 0.62 : 0.69)),
    askY: Math.round(h * (upright ? 0.74 : 0.86)),
    caption: Math.round(unit * 0.075),
    small: Math.round(unit * 0.03),
  };
}
