import { describe, expect, it } from "vitest";
import { contrastRatio, relativeLuminance } from "./contrast.ts";

describe("contrastRatio", () => {
  it("is 21:1 for black on white", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  });

  it("is 1:1 for a colour on itself", () => {
    expect(contrastRatio("#1C3D6E", "#1C3D6E")).toBe(1);
  });

  it("does not depend on order", () => {
    expect(contrastRatio("#55585F", "#F6F4EF")).toBe(contrastRatio("#F6F4EF", "#55585F"));
  });

  it("matches the WCAG reference value for #777 on white (4.48)", () => {
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });

  it("accepts lower-case and 3-digit hex", () => {
    expect(relativeLuminance("#fff")).toBe(1);
    expect(relativeLuminance("#ffffff")).toBe(1);
  });

  it("refuses anything that is not hex", () => {
    expect(() => relativeLuminance("blue")).toThrow(/hex/);
  });
});
