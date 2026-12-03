import { describe, expect, it } from "vitest";
import { boardName, cardAction, cardMeta, csvRows, safeColour, sizeText, tapsFrom, type BoardCard } from "./board-view.ts";

const card = (over: Partial<BoardCard> = {}): BoardCard => ({ ref: "HAR-7", kind: "library", title: "Oldbox design library", version: 1, colours: [], files: [], screens: 0, asks: 0, answered: 0, ...over });

describe("a board's card", () => {
  it("is named under its task with its version (one task number), else by its own ID", () => {
    expect(boardName(card({ ref: "EAR-1-B1", label: "EAR-1 · design", version: 1 }))).toBe("EAR-1 · design v1");
    expect(boardName(card({ ref: "EAR-1.2-B1", label: "EAR-1.2 · design 2", version: 3 }))).toBe("EAR-1.2 · design 2 v3");
    expect(boardName(card({ label: null, version: 2 }))).toBe("HAR-7");
  });
  it("open questions are the owner's turn; otherwise what fits the kind", () => {
    expect(cardAction(card({ asks: 2, answered: 0 }))).toEqual({ label: "Answer 2 questions", href: "/board.html?ref=HAR-7#questions", yours: true });
    expect(cardAction(card({ kind: "prototype", asks: 1, answered: 1 }))).toEqual({ label: "Click through it", href: "/board.html?ref=HAR-7", yours: false });
    expect(cardAction(card({ kind: "pdf" })).label).toBe("Read it");
    expect(cardAction(card({ kind: "file" })).label).toBe("Open");
  });
  it("says what's on it in one line", () => {
    expect(cardMeta(card({ kind: "prototype", screens: 4, asks: 1 }))).toBe("4 screens · 1 question for you");
    expect(cardMeta(card({ kind: "file", files: [{ name: "price-list.xlsx", show: "download", size: 18_000 }] }))).toBe("price-list.xlsx · 18 KB");
    expect(cardMeta(card({ colours: Array.from({ length: 6 }, (_, i) => ({ name: `c${i}`, value: "#000" })) }))).toBe("6+ colours");
  });
  it("paints only a checked colour; sizes in words", () => {
    expect(safeColour(" #BFA06A ")).toBe("#BFA06A");
    expect(safeColour("url(javascript:x)")).toBeNull();
    expect(safeColour("red; background-image: url(x)")).toBeNull();
    expect([sizeText(500), sizeText(18_000), sizeText(2_500_000)]).toEqual(["500 B", "18 KB", "2.4 MB"]);
  });
});

describe("a board's page", () => {
  it("a screen's taps, and a csv's rows with quoted commas kept", () => {
    expect(tapsFrom({ flow: { screens: [], taps: [{ from: 0, label: "Menu", to: 1 }, { from: 1, label: "Back", to: 0 }] } }, 0)).toEqual([{ from: 0, label: "Menu", to: 1 }]);
    expect(csvRows('dish,price\n"Nigiri, two",120\n\n"Say ""hi""",5')).toEqual([["dish", "price"], ["Nigiri, two", "120"], ['Say "hi"', "5"]]);
  });
});
