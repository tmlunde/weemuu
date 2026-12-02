// A Weemuu's hand (design system v1, L2): Shantell Sans with two settings, Informal and Bounce,
// each 0 to 100. The cast's hands are below; the owner can set another on a Weemuu's page
// (GET/PUT /api/agents/<id>/hand). Applied as CSS variables that .crew-hand reads.
import { lookFor } from "./face.ts";

export type Hand = { informal: number; bounce: number };

/** The cast's hands, as the design system sets them. */
export const CAST_HANDS: Readonly<Record<string, Hand>> = {
  duuni: { informal: 55, bounce: 15 },
  feeni: { informal: 100, bounce: 60 },
  formi: { informal: 25, bounce: 0 },
  kooti: { informal: 70, bounce: 30 },
};
/** A Weemuu outside the cast. */
export const DEFAULT_HAND: Hand = { informal: 50, bounce: 10 };

/** The hand a Weemuu has without one of its own: its cast's, else the default. */
export function castHand(o: { name: string; role?: string | null | undefined; id?: string | undefined }): Hand {
  return CAST_HANDS[lookFor(o).key] ?? DEFAULT_HAND;
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Sets the hand on an element: every .crew-hand inside it writes with it. */
export function applyHand(el: HTMLElement, hand: Hand): void {
  el.style.setProperty("--hand-informal", String(clamp(hand.informal)));
  el.style.setProperty("--hand-bounce", String(clamp(hand.bounce)));
}
