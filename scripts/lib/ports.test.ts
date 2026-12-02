import { describe, expect, it } from "vitest";
import { freePort } from "./ports.ts";

describe("freePort", () => {
  const taken = new Set([3290, 3291, 3293]);
  const isFree = async (p: number) => !taken.has(p);
  it("finds the next free port, skipping the other service's", async () => {
    expect(await freePort(3290, [], isFree)).toBe(3292);
    expect(await freePort(3290, [3292], isFree)).toBe(3294);
    expect(await freePort(3300, [], isFree)).toBe(3300);
  });
  it("gives up after 50", async () => {
    expect(await freePort(3290, [], async () => false)).toBeNull();
  });
});
