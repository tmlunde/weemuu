// A Weemuu's face: the check the Weemuu's page goes through (lean/team.ts PATCH).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkLook, FACE_COLOURS, LookError } from "./look.ts";

describe("checkLook", () => {
  it("takes a Weemuu colour and ears, or null for the cast's face", () => {
    expect(checkLook({ colour: "#2E4FA3", ears: "long" })).toEqual({ colour: "#2E4FA3", ears: "long" });
    expect(checkLook({ colour: "#2e4fa3", ears: "nub" })).toEqual({ colour: "#2E4FA3", ears: "nub" });
    expect(checkLook(null)).toBeNull();
    for (const bad of [{ colour: "#FFD60A", ears: "long" }, { colour: "#2E4FA3", ears: "horns" }, { colour: "#2E4FA3" }, { colour: "red", ears: "tuft" }, "x", undefined]) expect(() => checkLook(bad)).toThrow(LookError);
  });

  it("offers the same colours as the design system, never yellow", () => {
    const tokens = readFileSync(new URL("../../../../packages/ui/src/tokens.ts", import.meta.url), "utf8");
    const list = /export const weemuu: readonly string\[\] = \[([^\]]*)\]/.exec(tokens)![1]!;
    expect([...FACE_COLOURS]).toEqual([...list.matchAll(/"(#[0-9A-F]{6})"/g)].map((m) => m[1]));
    expect(FACE_COLOURS).not.toContain("#FFD60A");
  });
});
