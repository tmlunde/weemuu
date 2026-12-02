// A Weemuu's hand: the check the Weemuu's page goes through (lean/team.ts PATCH).
import { describe, expect, it } from "vitest";
import { checkHand, HandError } from "./hand.ts";

describe("checkHand", () => {
  it("takes whole numbers from 0 to 100, or null for the cast's hand", () => {
    expect(checkHand({ informal: 55, bounce: 15 })).toEqual({ informal: 55, bounce: 15 });
    expect(checkHand({ informal: 0, bounce: 100 })).toEqual({ informal: 0, bounce: 100 });
    expect(checkHand(null)).toBeNull();
    for (const bad of [{ informal: 101, bounce: 0 }, { informal: 5.5, bounce: 0 }, { informal: -1, bounce: 0 }, { informal: "5", bounce: 0 }, { informal: 5 }, "x", undefined]) expect(() => checkHand(bad)).toThrow(HandError);
  });
});
