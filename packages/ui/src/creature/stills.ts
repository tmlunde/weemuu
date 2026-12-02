// The baked stills behind face() (decision 7, 29 Nov: no flat drawing anywhere): where WebGL2
// isn't there, or until the creature has drawn, a face shows a PNG still of the creature itself,
// rendered by `pnpm logo` (scripts/render-logo.ts) into apps/web/public/faces/. One still per cast
// look, and one per colour and ears for everyone else (a Weemuu outside the cast, or a face the
// owner changed). Two sizes: big for 48 px and up, small (bigger eyes, no fuzz) for 32 px and less.
// Pure, so it is unit-tested; the script and face.ts share it.
import type { Ears } from "../face.ts";
import { weemuu } from "../tokens.ts";

/** The looks with a still of their own (the creature's DEFS). */
export const STILL_LOOKS = ["weemuu", "duuni", "feeni", "formi", "kooti"] as const;
export const STILL_EARS: readonly Ears[] = ["tuft", "long", "nub", "flop"];
/** A face this size or smaller shows the small still. */
export const SMALL_MAX = 32;
/** The face size each still is drawn at, and its pixels: 1.5x for the big one (a 96 px face at 2x
 * is a little soft, but each big still stays near 16 KB), 2x for the small one. */
export const STILL_SIZES = { big: { size: 96, px: 144 }, small: { size: 32, px: 64 } } as const;
/** Where the stills are served from (apps/web/public/faces). */
export const STILL_DIR = "/faces";

const rgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.replace("#", "").slice(i, i + 2), 16) || 0);
/** The palette colour nearest to a colour: a generic still's colour. */
export function nearestColour(hex: string): string {
  const c = rgb(hex);
  let best = weemuu[0]!;
  let bestD = Infinity;
  for (const w of weemuu) {
    const d = rgb(w).reduce((a, v, i) => a + (v - c[i]!) ** 2, 0);
    if (d < bestD) [best, bestD] = [w, d];
  }
  return best;
}

/**
 * The still's name: the look's own when it is a cast look as the cast has it (`own`), else the
 * palette colour nearest its colour, with its ears ("2e4fa3-long").
 */
export function stillName(o: { key: string; colour: string; ears: Ears; own: boolean }): string {
  if (o.own && (STILL_LOOKS as readonly string[]).includes(o.key)) return o.key;
  return `${nearestColour(o.colour).slice(1).toLowerCase()}-${o.ears}`;
}

/** The still's address for a face of this size. */
export const stillSrc = (name: string, size: number): string => `${STILL_DIR}/${name}${size <= SMALL_MAX ? "-s" : ""}.png`;

export interface StillSpec {
  name: string;
  /** The look's key, or "" for a generic one. */
  key: string;
  colour: string;
  ears: Ears;
}

/** Every still `pnpm logo` bakes: the cast looks (given their colour and ears), then colour × ears. */
export function stillSpecs(cast: Record<(typeof STILL_LOOKS)[number], { colour: string; ears: Ears }>): StillSpec[] {
  return [
    ...STILL_LOOKS.map((key) => ({ name: key, key, colour: cast[key].colour, ears: cast[key].ears })),
    ...weemuu.flatMap((colour) => STILL_EARS.map((ears) => ({ name: `${colour.slice(1).toLowerCase()}-${ears}`, key: "", colour, ears }))),
  ];
}

/** Every file a still spec gives, at both sizes. */
export const stillFiles = (specs: StillSpec[]): string[] => specs.flatMap((s) => [`${s.name}.png`, `${s.name}-s.png`]);
