import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lookFor, STILL_CAST } from "../face.ts";
import { weemuu } from "../tokens.ts";
import { DEFS } from "./brain.ts";
import { nearestColour, SMALL_MAX, STILL_DIR, STILL_LOOKS, stillFiles, stillName, stillSpecs, stillSrc } from "./stills.ts";

const PUBLIC = join(import.meta.dirname, "../../../../apps/web/public");

describe("the baked stills", () => {
  const specs = stillSpecs(STILL_CAST);

  it("has a still for every creature look, as the cast has it", () => {
    expect([...STILL_LOOKS].sort()).toEqual(Object.keys(DEFS).sort());
    for (const k of STILL_LOOKS) {
      const l = lookFor({ name: k });
      expect(stillName({ key: k, colour: l.colour, ears: l.ears, own: true })).toBe(k);
      expect(specs.find((s) => s.name === k)).toMatchObject({ key: k, colour: l.colour, ears: l.ears });
    }
  });

  it("has one for every palette colour with every ears, so any Weemuu outside the cast has its own", () => {
    for (const c of weemuu) for (const e of ["tuft", "long", "nub", "flop"] as const) expect(specs.some((s) => s.name === stillName({ key: "", colour: c, ears: e, own: false }))).toBe(true);
    // A colour off the palette takes the nearest one.
    expect(nearestColour("#2F50A0")).toBe("#2E4FA3");
    expect(stillName({ key: "duuni", colour: "#2E4FA3", ears: "long", own: false })).toBe("2e4fa3-long");
  });

  it("is small up to 32 px and big above", () => {
    expect(SMALL_MAX).toBe(32);
    expect(stillSrc("duuni", 32)).toBe(`${STILL_DIR}/duuni-s.png`);
    expect(stillSrc("duuni", 40)).toBe(`${STILL_DIR}/duuni.png`);
  });

  it("are on disk, rendered by pnpm logo: every one named, and nothing else in the folder", () => {
    const files = stillFiles(specs);
    for (const f of files) {
      const p = join(PUBLIC, STILL_DIR, f);
      expect(existsSync(p), `${f}: run pnpm logo`).toBe(true);
      // A picture of the creature, not an empty one, and small enough to ship.
      expect(statSync(p).size, f).toBeGreaterThan(1500);
      expect(statSync(p).size, f).toBeLessThan(40_000);
    }
    expect(readdirSync(join(PUBLIC, STILL_DIR)).sort()).toEqual([...files].sort());
  });
});
