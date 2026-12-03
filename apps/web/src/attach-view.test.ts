import { describe, expect, it } from "vitest";
import { attachmentsOf, fileHref, kindWord, pastedFiles, refusal, showOf, sizeWords } from "./attach-view.ts";

describe("what the composer takes (docs/plans/attachments.md)", () => {
  it("pictures, PDFs, videos, text and code, Office files; nothing else", () => {
    expect(["a.png", "b.JPG", "c.pdf", "d.mov", "e.docx", "f.ts", "Dockerfile"].map((n) => showOf(n))).toEqual(["image", "image", "pdf", "video", "office", "text", "text"]);
    expect(showOf("setup.exe")).toBeNull();
    expect(showOf("", "image/png")).toBe("image");
  });

  it("says why a file can't be added, in words", () => {
    expect(refusal({ name: "a.png", size: 10, type: "image/png" }, 0)).toBeNull();
    expect(refusal({ name: "a.png", size: 10, type: "image/png" }, 10)).toBe("Up to 10 files a message.");
    expect(refusal({ name: "big.mp4", size: 30 * 1024 * 1024, type: "video/mp4" }, 0)).toBe("big.mp4 is over 25 MB.");
    expect(refusal({ name: "setup.exe", size: 2, type: "" }, 0)).toMatch(/^setup\.exe isn't a file a Weemuu can read/);
  });

  it("a pasted picture gets a name with when it was pasted", () => {
    const shot = new File([new Uint8Array([1])], "image.png", { type: "image/png" });
    const named = new File([new Uint8Array([1])], "Kart.png", { type: "image/png" });
    const items = [shot, named].map((f) => ({ kind: "file", type: f.type, getAsFile: () => f }));
    expect(pastedFiles([...items, { kind: "string", type: "text/plain", getAsFile: () => null }], new Date(2026, 11, 3, 11, 24, 5)).map((f) => f.name)).toEqual(["Pasted 2026-12-03 11.24.05.png", "Kart.png"]);
  });

  it("a sent file's words and address", () => {
    expect(sizeWords(340 * 1024)).toBe("340 KB");
    expect(sizeWords(2.4 * 1024 * 1024)).toBe("2.4 MB");
    expect(kindWord({ name: "plan.xlsx", show: "office" })).toBe("Excel file");
    expect(fileHref("c1", { id: "f1", name: "Kart 1.png" })).toBe("/api/chats/c1/files/f1/Kart%201.png");
    expect(attachmentsOf({ attachments: [{ id: "f", name: "a.png", type: "image/png", size: 1, show: "image" }, { id: 7 }] })).toHaveLength(1);
    expect(attachmentsOf({})).toEqual([]);
  });
});
