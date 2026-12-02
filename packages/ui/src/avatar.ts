import { weemuu } from "./tokens.ts";

/** A stable dot colour for a Weemuu outside the cast, so the team can be learned by colour. */
export function colourFor(id: string): string {
  let h = 2166136261; // FNV-1a
  for (const ch of id) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  return weemuu[(h >>> 0) % weemuu.length]!;
}
