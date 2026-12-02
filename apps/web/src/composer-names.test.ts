import { describe, expect, it } from "vitest";
import { insertPick, payload, rangeEndingAt, remap, segments, whoAnswers, type Range } from "./composer-names.ts";

const scan: Range = { start: 4, end: 16, id: "project:photon-scan", said: "@Photon Scan" };
const text = "see @Photon Scan now";

describe("the range map", () => {
  it("keeps a range through edits before, after and next to it", () => {
    expect(remap([scan], text, `x${text}`)).toEqual([{ ...scan, start: 5, end: 17 }]);
    expect(remap([scan], text, `${text}!`)).toEqual([scan]);
    // An insert at its end (a space, a word) keeps it; one at its start moves it.
    expect(remap([scan], text, "see @Photon Scan, now")).toEqual([scan]);
    expect(remap([scan], text, "see (@Photon Scan now")).toEqual([{ ...scan, start: 5, end: 17 }]);
    // Autocorrect replacing the word after it.
    expect(remap([scan], "see @Photon Scan teh", "see @Photon Scan the")).toEqual([scan]);
  });
  it("drops a range when an edit lands inside it, and the words stay plain", () => {
    expect(remap([scan], text, "see @Photon Sxcan now")).toEqual([]);
    expect(remap([scan], text, "see @Photon Sca now")).toEqual([]);
    expect(remap([scan], text, "see now")).toEqual([]);
  });
  it("handles a paste over the whole text and an unchanged text", () => {
    expect(remap([scan], text, "something else")).toEqual([]);
    expect(remap([scan], text, text)).toEqual([scan]);
  });
  it("finds the range Backspace takes whole", () => {
    expect(rangeEndingAt([scan], 16)).toEqual(scan);
    expect(rangeEndingAt([scan], 15)).toBeNull();
  });
});

describe("a pick", () => {
  it("puts the name in place of @que, with one space after, and moves later ranges", () => {
    const later: Range = { start: 9, end: 15, id: "weemuu:k", said: "@Kooti" };
    const r = insertPick("ask @pho @Kooti", [{ ...later }], 4, 8, "@Photon Scan", "project:photon-scan");
    expect(r.text).toBe("ask @Photon Scan @Kooti");
    expect(r.caret).toBe(17);
    expect(r.ranges).toEqual([
      { start: 4, end: 16, id: "project:photon-scan", said: "@Photon Scan" },
      { start: 17, end: 23, id: "weemuu:k", said: "@Kooti" },
    ]);
    expect(insertPick("@ko", [], 0, 3, "@Kooti", "weemuu:k").text).toBe("@Kooti ");
  });
});

describe("the send", () => {
  it("carries the trimmed text with ranges in it, and the names taken out", () => {
    const raw = "  ask @Kooti ";
    const p = payload(raw, [{ start: 6, end: 12, id: "weemuu:k", said: "@Kooti" }], ["project:hav", "project:hav"]);
    expect(p).toEqual({ text: "ask @Kooti", names: [{ start: 4, end: 10, id: "weemuu:k" }], removed: ["project:hav"] });
    expect(payload("x", [], [], true).to).toBe("host");
    // A typed ✓ is only text.
    expect(payload("✓ Photon Scan", [], []).names).toEqual([]);
  });
});

describe("the mirror", () => {
  it("cuts the text into plain runs and chips, with a character after a trailing newline", () => {
    expect(segments("a @B c\n", [{ start: 2, end: 4, mark: "chip" }])).toEqual([{ text: "a " }, { text: "@B", mark: "chip" }, { text: " c\n​" }]);
  });
});

describe("who answers", () => {
  it("is a picked Weemuu at the start that isn't the chat's own", () => {
    const k: Range = { start: 0, end: 6, id: "weemuu:kooti", said: "@Kooti" };
    expect(whoAnswers("@Kooti did VIS-5 pass?", [k], "duuni")).toBe("weemuu:kooti");
    expect(whoAnswers("  @Kooti hi", [{ ...k, start: 2, end: 8 }], "duuni")).toBe("weemuu:kooti");
    expect(whoAnswers("@Kooti hi", [k], "kooti")).toBeNull();
    expect(whoAnswers("hi @Kooti", [{ ...k, start: 3, end: 9 }], "duuni")).toBeNull();
    expect(whoAnswers("@Kooti hi", [], "duuni")).toBeNull();
  });
});
