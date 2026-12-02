import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOCKUP, WORDMARK, wordmark, wordmarkDomain } from "./brand.ts";

/** The brand folder, packages/ui/brand/, by path from the repo root. */
export const BRAND_DIR = "packages/ui/brand";

/** The creature for the lockups: a tight crop of the brand Weemuu's hero render (its frame is the visible creature, ears in). */
export const CREATURE_PNG = `${BRAND_DIR}/creature.png`;

const r = (n: number) => String(Math.round(n * 10) / 10);
const root = join(import.meta.dirname, "..", "..", "..");

/** The two lockups, in the wordmark's units (x = 100), tight: clear space is the user's to keep (1 x on every side). */
export function lockups(creature: Buffer): { horizontal: string; stacked: string } {
  const aspect = creature.readUInt32BE(16) / creature.readUInt32BE(20); // width / height, from the PNG's header
  const href = `data:image/png;base64,${creature.toString("base64")}`;
  const x = WORDMARK.baseline - WORDMARK.xLine; // 100
  const word = (tx: number, ty: number) => `<path transform="translate(${r(tx)} ${r(ty)})" fill="currentColor" d="${WORDMARK.d}"/>`;
  const svg = (w: number, h: number, inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r(w)} ${r(h)}" role="img" aria-label="weemuu">${inner}</svg>`;
  const image = (cx: number, cy: number, ch: number) => `<image href="${href}" x="${r(cx)}" y="${r(cy)}" width="${r(ch * aspect)}" height="${r(ch)}"/>`;

  // Beside: feet 0.03 x below the baseline, 0.45 x between the creature and the word.
  const ch = LOCKUP.creature * x;
  const cw = ch * aspect;
  const baseline = ch - LOCKUP.overshoot * x;
  const wordX = cw + LOCKUP.gap * x;
  const wordY = baseline - WORDMARK.baseline;
  const horizontal = svg(wordX + WORDMARK.width, Math.max(ch, wordY + WORDMARK.height), image(0, 0, ch) + word(wordX, wordY));

  // Above: 2.8 x tall, centred on the word, 0.6 x above its x-line.
  const sh = LOCKUP.stackedCreature * x;
  const sy = sh + LOCKUP.stackedGap * x - WORDMARK.xLine;
  const stacked = svg(WORDMARK.width, sy + WORDMARK.height, image((WORDMARK.width - sh * aspect) / 2, 0, sh) + word(0, sy));
  return { horizontal, stacked };
}

/** The ink and white PNGs `pnpm --filter @workforce/ui brand:png` renders from the SVGs, with 1 x clear space round each: x = 40 px at 1x. */
export const PNG_SCALE = 0.4;
export const PNG_INKS = { ink: "#151A16", white: "#FFFFFF" } as const;
export const PNG_SOURCES = ["wordmark", "wordmark-domain", "lockup-horizontal", "lockup-stacked"] as const;
export const pngNames = (): string[] => PNG_SOURCES.flatMap((s) => Object.keys(PNG_INKS).flatMap((ink) => [`${s}-${ink}.png`, `${s}-${ink}@2x.png`]));

/** The brand's SVGs as files, by path from the repo root. The logo mark and favicon are the creature, as PNGs (`pnpm logo`). */
export function brandFiles(): Record<string, string> {
  const { horizontal, stacked } = lockups(readFileSync(join(root, CREATURE_PNG)));
  return {
    [`${BRAND_DIR}/wordmark.svg`]: `${wordmark}\n`,
    [`${BRAND_DIR}/wordmark-domain.svg`]: `${wordmarkDomain}\n`,
    [`${BRAND_DIR}/lockup-horizontal.svg`]: `${horizontal}\n`,
    [`${BRAND_DIR}/lockup-stacked.svg`]: `${stacked}\n`,
  };
}
