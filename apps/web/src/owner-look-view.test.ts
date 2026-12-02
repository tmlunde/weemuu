import { describe, expect, it } from "vitest";
import { isLookView, lookLine, type LookView } from "./owner-look-view.ts";

const side = { label: "Design, revision 1: Cover", picture: "/api/work-items/PC-1/design/r1/render/2-1280-light.png", open: "/n.html?PC-1#design", path: "a/2-cover.html" };
const v: LookView = { name: "PC-1", open: true, why: null, pairs: [{ title: "Cover", design: side, built: { ...side, label: "Built in PC-1.1" } }, { title: "x", design: side, built: null }], looked: null };

describe("verify it yourself (L5)", () => {
  it("counts the pages it can pair", () => {
    expect(lookLine(v, "Formi")).toBe("1 built page beside the design. If they match, say so: it saves Formi that check.");
  });
  it("says what's still the verifier's once the owner looked", () => {
    expect(lookLine({ ...v, looked: { at: "2026-11-29T10:00:00Z" } }, "Formi")).toMatch(/^You said it looks right\. Formi doesn't redo/);
  });
  it("says why it isn't offered", () => {
    expect(lookLine({ ...v, open: false, why: "PC-1 isn't in Verify now." }, null)).toBe("PC-1 isn't in Verify now.");
  });
  it("takes only pictures and links inside Weemuu", () => {
    expect(isLookView(v)).toBe(true);
    expect(isLookView({ ...v, pairs: [{ title: "x", design: { ...side, picture: "https://evil.example/p.png" }, built: null }] })).toBe(false);
    expect(isLookView({ ...v, pairs: [{ title: "x", design: { ...side, open: "//evil.example" }, built: null }] })).toBe(false);
  });
});
