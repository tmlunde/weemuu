import { describe, expect, it } from "vitest";
import { applyHand, castHand, DEFAULT_HAND } from "./hand.ts";

describe("a Weemuu's hand", () => {
  it("is the cast's, by name or role, else the default", () => {
    expect(castHand({ name: "Duuni" })).toEqual({ informal: 55, bounce: 15 });
    expect(castHand({ name: "Feeni" })).toEqual({ informal: 100, bounce: 60 });
    expect(castHand({ name: "Formi" })).toEqual({ informal: 25, bounce: 0 });
    expect(castHand({ name: "Bjørn", id: "x1" })).toEqual(DEFAULT_HAND);
  });
  it("sets the two settings as CSS variables, kept within 0 to 100", () => {
    const props = new Map<string, string>();
    const el = { style: { setProperty: (k: string, v: string) => props.set(k, v) } } as unknown as HTMLElement;
    applyHand(el, { informal: 120, bounce: -3 });
    expect(props).toEqual(new Map([["--hand-informal", "100"], ["--hand-bounce", "0"]]));
  });
});
