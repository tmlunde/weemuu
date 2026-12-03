// Bob, the easter egg: any Weemuu named Bob; the same excuse for the same seed.
import { describe, expect, it } from "vitest";
import { BOB_EXCUSES, bobSays, isBob } from "./bob.ts";

describe("Bob", () => {
  it("is any Weemuu named Bob, in any case; no one else", () => {
    expect([" bob ", "BOB", "Bob"].every(isBob)).toBe(true);
    expect(["Bobby", "Rob", "", null, undefined].some(isBob)).toBe(false);
  });
  it("has an excuse from his list, the same for the same seed", () => {
    expect(BOB_EXCUSES).toContain(bobSays("a"));
    expect(bobSays("thread:hello")).toBe(bobSays("thread:hello"));
    expect(new Set(["a", "b", "c", "d", "e", "f"].map(bobSays)).size).toBeGreaterThan(1);
  });
});
