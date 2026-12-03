// A Weemuu's mug by its way of thinking (coffee C4): each way its own cue.
import { describe, expect, it } from "vitest";
import { mugShapes } from "./mug.ts";

const inside = (s: ReturnType<typeof mugShapes>) => s.filter((x) => x.inside);

describe("mugShapes", () => {
  it("a finisher's is always full", () => {
    expect(inside(mugShapes({ way: "finisher", colour: "#3B5BCC" })).map((s) => s.attrs.class)).toEqual(["wf-mug__coffee"]);
  });
  it("an explorer's is painted in its last palette, then its own colour", () => {
    const fills = (p?: string[]) => inside(mugShapes({ way: "explorer", colour: "#E9A23B", ...(p ? { palette: p } : {}) })).map((s) => s.attrs.fill);
    expect(fills(["#8a949b", "#d9a07a"])).toEqual(["#8a949b", "#d9a07a", "#E9A23B"]);
    expect(fills()).toEqual(["#E9A23B", "#E9A23B"]);
  });
  it("a maker's has a sticker, a skeptic's a chip, anyone else's is plain", () => {
    expect(inside(mugShapes({ way: "maker", colour: "#7A5CC7" }))[0]).toMatchObject({ tag: "circle", attrs: { fill: "#7A5CC7" } });
    expect(mugShapes({ way: "skeptic", colour: "#2E9D8F" }).some((s) => s.attrs.class === "wf-mug__chip")).toBe(true);
    const plain = mugShapes({ way: null, colour: "#000000" });
    expect(inside(plain)).toEqual([]);
    expect(plain.map((s) => s.attrs.class)).toEqual(["wf-mug__body", "wf-mug__line", "wf-mug__line"]);
  });
});
