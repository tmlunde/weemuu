import { describe, expect, it } from "vitest";
import { colourFor } from "./avatar.ts";
import { weemuu } from "./tokens.ts";

describe("colourFor", () => {
  it("gives the same Weemuu the same colour every time", () => {
    expect(colourFor("agent-123")).toBe(colourFor("agent-123"));
  });

  it("always returns one of the six Weemuu colours", () => {
    for (const id of ["a", "b", "sol", "nils", "ingrid", "ada", "håvard", "", "x".repeat(500)]) {
      expect(weemuu).toContain(colourFor(id));
    }
  });

  it("spreads a team across several colours", () => {
    const ids = Array.from({ length: 50 }, (_, i) => `agent-${i}`);
    expect(new Set(ids.map(colourFor)).size).toBeGreaterThanOrEqual(weemuu.length - 1);
  });
});
