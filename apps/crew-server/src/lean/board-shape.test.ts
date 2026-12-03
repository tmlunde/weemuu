// What a board may hold: frames, prototype screens and taps, file names, questions.
import { describe, expect, it } from "vitest";
import { fileName, readAsks, readFrames, readPrototype } from "./board-shape.ts";

describe("board shapes", () => {
  it("frames: sections of colours (a real value), type, a list or words; nothing else", () => {
    const ok = readFrames({ sections: [{ title: "Colours", kind: "colours", items: [{ name: "Gold", value: "#BFA06A", where: "menu.html:115" }] }, { title: "Loose ends", kind: "list", items: ["No Menu link"] }] });
    expect(ok).toMatchObject({ ok: true, value: { sections: [{ id: "s1", kind: "colours", items: [{ name: "Gold", value: "#BFA06A", where: "menu.html:115" }] }, { kind: "list" }] } });
    expect(readFrames({ sections: [{ title: "C", kind: "colours", items: [{ name: "Gold", value: "url(x)" }] }] }).ok).toBe(false);
    expect(readFrames({ sections: [] }).ok).toBe(false);
    expect(readFrames({ sections: [{ title: "x", kind: "html", items: ["<b>"] }] }).ok).toBe(false);
  });
  it("a prototype: 1–12 screens with titles, taps between real screens", () => {
    const p = readPrototype({ screens: [{ title: "Home", html: "<p>Hi</p>" }, { title: "Menu", html: "<p>Menu</p>", note: "Tabs" }], taps: [{ from: 0, label: "See the menu", to: 1 }] });
    expect(p).toMatchObject({ ok: true, value: { html: ["<p>Hi</p>", "<p>Menu</p>"], flow: { screens: [{ title: "Home", note: null }, { title: "Menu", note: "Tabs" }], taps: [{ from: 0, to: 1 }] } } });
    expect(readPrototype({ screens: [{ title: "Home", html: "<p/>" }], taps: [{ from: 0, label: "x", to: 3 }] }).ok).toBe(false);
    expect(readPrototype({ screens: [{ title: "Big", html: "x".repeat(210 * 1024) }] }).ok).toBe(false);
  });
  it("a file's own name, a known type; no paths up, no html or svg", () => {
    expect(fileName("out/price-list.xlsx")).toEqual({ name: "price-list.xlsx", ext: "xlsx" });
    expect(fileName("../x.png")).toEqual({ name: "x.png", ext: "png" });
    expect(fileName("logo.svg")).toBeNull();
    expect(fileName("page.html")).toBeNull();
    expect(fileName("..png")).toBeNull();
  });
  it("questions: text and 2–4 options, numbered q1…", () => {
    expect(readAsks([{ text: "Which colours?", options: ["menu.html", "index.html"] }])).toEqual({ ok: true, value: [{ id: "q1", text: "Which colours?", options: ["menu.html", "index.html"] }] });
    expect(readAsks([{ text: "Which?", options: ["one"] }]).ok).toBe(false);
  });
});
