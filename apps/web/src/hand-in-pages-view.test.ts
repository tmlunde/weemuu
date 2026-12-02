// What the result's page pictures say (hand-in-pages-view.ts): only Weemuu's own addresses, and
// honest words about what the pictures lack.
import { describe, expect, it } from "vitest";
import { fileName, pageCaption, pagesFrom, renderLabel, statusLine, thumbOf, type PageShot } from "./hand-in-pages-view.ts";

const C = "c".repeat(40);
const base = `/api/work/t1/pages`;
const page = (o: Partial<PageShot> = {}) => ({
  n: 1,
  path: "design/photon-camera/preview.html",
  kind: "page",
  scripts: true,
  renders: [
    { width: 390, theme: "light", name: "1-390-light.png", url: `${base}/${C}/1-390-light.png` },
    { width: 1280, theme: "light", name: "1-1280-light.png", url: `${base}/${C}/1-1280-light.png` },
  ],
  darkSame: [390, 1280],
  missing: [],
  note: null,
  open: `${base}/1`,
  ...o,
});

describe("pagesFrom", () => {
  it("reads the server's answer", () => {
    const st = pagesFrom("t1", { state: "done", commit: C, more: 1, note: null, pages: [page()] });
    expect(st?.state).toBe("done");
    expect(st?.more).toBe(1);
    expect(st?.pages[0]?.renders.map(renderLabel)).toEqual(["Phone · light", "Desktop · light"]);
  });
  it("takes no address that isn't Weemuu's own for this task", () => {
    expect(pagesFrom("t1", { state: "done", pages: [page({ open: "https://evil.example/x" })] })).toBeNull();
    expect(pagesFrom("t1", { state: "done", pages: [page({ open: "/api/work/t2/pages/1" })] })).toBeNull();
    const st = pagesFrom("t1", { state: "done", pages: [page({ renders: [{ width: 390, theme: "light", url: "javascript:alert(1)" }, { width: 390, theme: "dark", url: `${base}/../x` }] as never })] });
    expect(st?.pages[0]?.renders).toEqual([]);
    expect(pagesFrom("t1", { state: "odd", pages: [] })).toBeNull();
    expect(pagesFrom("t1", null)).toBeNull();
  });
});

describe("the words", () => {
  it("say the scripts are off, and that dark looks the same", () => {
    expect(pageCaption(page() as PageShot)).toEqual([
      "Weemuu's own pictures, made from the handed-in commit with the page's scripts off.",
      "This page has scripts of its own. They don't run in these pictures or when you open it, so anything they draw or copy in is missing.",
      "Dark looks the same as light here (the page doesn't follow the device's dark setting), so only light is shown.",
    ]);
    expect(pageCaption(page({ scripts: false, darkSame: [390], missing: ["design/x.css"], note: "1 of 4 pictures failed: 1280 dark: boom" }) as PageShot)).toEqual([
      "Weemuu's own pictures, made from the handed-in commit with the page's scripts off.",
      "At phone width dark looks the same as light, so only light is shown there.",
      "Not in the commit, so missing here too: design/x.css.",
      "1 of 4 pictures failed: 1280 dark: boom",
    ]);
  });
  it("say pictures are on the way, or why there are none", () => {
    expect(statusLine({ state: "making", pages: [], more: 0, note: null }, 1)).toBe("Weemuu is making pictures of the page. They show here in a minute or so.");
    expect(statusLine({ state: "done", pages: [], more: 0, note: "No render was possible: Weemuu can't render designs on a Mac yet." }, 2)).toBe("No render was possible: Weemuu can't render designs on a Mac yet.");
    expect(statusLine({ state: "done", pages: [], more: 0, note: null }, 1)).toBeNull();
  });
  it("pick the desktop light picture for a card's thumbnail", () => {
    const st = pagesFrom("t1", { state: "done", pages: [page()] });
    expect(thumbOf(st)).toEqual({ url: `${base}/${C}/1-1280-light.png`, alt: "Weemuu's picture of preview.html, desktop · light" });
    expect(thumbOf(pagesFrom("t1", { state: "done", pages: [page({ renders: [] })] }))).toBeNull();
    expect(fileName("a/b/c.svg")).toBe("c.svg");
  });
});
