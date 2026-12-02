// A Weemuu's hand: its Informal and Bounce settings of Shantell Sans (design system v1, L2),
// set by the owner on the Weemuu's page and kept on lean.agent (lean/team.ts). Without one the
// page uses the cast's hand (packages/ui/src/hand.ts).

export type Hand = { informal: number; bounce: number };

export class HandError extends Error {
  readonly code: "invalid_hand" | "invalid_agent";
  constructor(code: HandError["code"], message: string) {
    super(message);
    this.name = "HandError";
    this.code = code;
  }
}

const axis = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100;

/** { informal, bounce } as whole numbers from 0 to 100, or null for the cast's hand again. */
export function checkHand(v: unknown): Hand | null {
  if (v === null) return null;
  if (!v || typeof v !== "object") throw new HandError("invalid_hand", "A hand is { informal, bounce }, each a whole number from 0 to 100");
  const { informal, bounce } = v as Record<string, unknown>;
  if (!axis(informal) || !axis(bounce)) throw new HandError("invalid_hand", "A hand is { informal, bounce }, each a whole number from 0 to 100");
  return { informal, bounce };
}
