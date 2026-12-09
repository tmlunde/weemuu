// Which faces the creature draws live, and how the rest are drawn: one shared renderer; live only at 48 px or more, at most three
// at a time, and only on screen; everything else is a baked sprite of its state's pose. Pure, so
// it is unit-tested.

/** At or above this size a face can be live. */
export const LIVE_MIN = 48;
/** At most this many live at once. */
export const LIVE_MAX = 3;
/** Under this size a face that waits for the owner attends 30 s between waves, not 8 (brain.ts attendFor). */
export const ATTEND_SMALL_UNDER = 64;

export interface FaceSlot {
  id: number;
  size: number;
  onScreen: boolean;
  /** The face asks for the owner (needs you): it goes first. */
  needs: boolean;
  /** A run of it is open (think, read, write): next after the owner's turn. */
  running?: boolean;
}

/**
 * The faces drawn live this frame: on screen, 48 px or more, at most three; a face that needs
 * the owner first, then one at work, then the biggest, then the first on the page. None under reduced motion.
 */
export function pickLive(slots: FaceSlot[], reduced: boolean, max = LIVE_MAX): Set<number> {
  if (reduced) return new Set();
  const can = slots.filter((s) => s.onScreen && s.size >= LIVE_MIN);
  can.sort((a, b) => Number(b.needs) - Number(a.needs) || Number(!!b.running) - Number(!!a.running) || b.size - a.size || a.id - b.id);
  return new Set(can.slice(0, max).map((s) => s.id));
}

/** How much a small face drops detail and grows its eyes (0 at 48 px and up, 1 at 16 px). */
export function smallness(size: number): number {
  if (size <= 16) return 1;
  if (size <= 24) return 0.7;
  if (size <= 32) return 0.45;
  if (size < LIVE_MIN) return 0.2;
  return 0;
}

/** The framing: small faces fill more of their box. */
export function frameFor(size: number): [number, number, number, number] {
  const s = smallness(size);
  return size >= LIVE_MIN ? [1.08, 1.3, 6.0, 1] : [0.92 + 0.1 * s, 1.0 - 0.14 * s, 6.0, 1];
}

/** The pixels a face is drawn at: its size times the screen's density, at most 2×. */
export const pixelsFor = (size: number, dpr: number): number => Math.max(1, Math.round(size * Math.min(2, Math.max(1, dpr))));

/** A baked sprite's key: the same look, state and pixels share one picture. */
export const spriteKey = (look: string, state: string, px: number): string => `${look}|${state}|${px}`;
