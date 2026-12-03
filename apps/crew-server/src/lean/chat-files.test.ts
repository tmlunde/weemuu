// Attachments (docs/plans/attachments.md): a file is what its name says only when its first bytes
// agree; its name is safe for a path and a header; it is served never to run; a Weemuu is told
// plainly what it can and can't read.
import { describe, expect, it } from "vitest";
import { withReadFolder } from "../runs/runner.ts";
import { attachmentLine, attachmentsNote, chatFileHeaders, kindOf, safeName } from "./chat-files.ts";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const PDF = Buffer.from("%PDF-1.7\n");
const MP4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]);

describe("a chat file's name and kind", () => {
  it("keeps a readable name, safe for a path and a header", () => {
    expect(safeName("Skjermbilde 2026-12-03 kl. 11.24.png", "image/png")).toBe("Skjermbilde 2026-12-03 kl. 11.24.png");
    expect(safeName("../../etc/passwd", "text/plain")).toBe("passwd");
    expect(safeName('a"b;c.pdf', "application/pdf")).toBe("a-b-c.pdf");
    expect(safeName("Blåbær.jpg", "image/jpeg")).toBe("Blab-r.jpg");
    // A pasted picture with no name: its type names it.
    expect(safeName("", "image/png")).toBe("pasted-picture.png");
    expect(safeName("image", "image/jpeg")).toBe("image.jpg");
  });

  it("is what its name says only when its first bytes agree", () => {
    expect(kindOf("shot.png", PNG)).toEqual({ show: "image", type: "image/png" });
    expect(kindOf("photo.JPG", JPG)).toEqual({ show: "image", type: "image/jpeg" });
    expect(kindOf("shot.png", JPG)).toBeNull();
    expect(kindOf("brief.pdf", PDF)?.show).toBe("pdf");
    expect(kindOf("clip.mp4", MP4)?.show).toBe("video");
    expect(kindOf("plan.docx", ZIP)?.show).toBe("office");
    expect(kindOf("plan.docx", PDF)).toBeNull();
    expect(kindOf("notes.md", Buffer.from("# Hei\nBlåbær"))).toEqual({ show: "text", type: "text/plain; charset=utf-8" });
    expect(kindOf("data.csv", Buffer.from([0x61, 0x00, 0x62]))).toBeNull();
    expect(kindOf("tool.exe", Buffer.from("MZ"))).toBeNull();
  });
});

describe("serving a chat file", () => {
  it("never runs it: sandboxed and nosniff; pictures and video inline, text as text, the rest downloads", () => {
    const img = chatFileHeaders({ id: "x", name: "shot.png", type: "image/png", size: 8, show: "image" });
    expect(img).toMatchObject({ "content-type": "image/png", "content-disposition": 'inline; filename="shot.png"', "content-security-policy": "default-src 'none'; sandbox", "x-content-type-options": "nosniff" });
    expect(chatFileHeaders({ id: "x", name: "page.html", type: "text/plain; charset=utf-8", size: 8, show: "text" })["content-type"]).toBe("text/plain; charset=utf-8");
    expect(chatFileHeaders({ id: "x", name: "brief.pdf", type: "application/pdf", size: 8, show: "pdf" })["content-disposition"]).toBe('attachment; filename="brief.pdf"');
    expect(chatFileHeaders({ id: "x", name: "clip.mp4", type: "video/mp4", size: 8, show: "video" })["content-disposition"]).toBe('inline; filename="clip.mp4"');
  });
});

describe("what a Weemuu is told", () => {
  it("where each file is and whether it can read it, honestly", () => {
    expect(attachmentLine({ name: "shot.png", show: "image" }, "/runs/x/attachments", false)).toBe("- /runs/x/attachments/shot.png: a picture. Read it.");
    expect(attachmentLine({ name: "clip.mp4", show: "video" }, "/a", false)).toMatch(/can't watch it in a chat: say so, and ask for screenshots/);
    expect(attachmentLine({ name: "clip.mp4", show: "video" }, "/a", true)).toMatch(/with ffmpeg \(your kit\), take a few frames/);
    expect(attachmentLine({ name: "plan.docx", show: "office" }, "/a", false)).toMatch(/can't open it in a chat/);
    expect(attachmentsNote([{ name: "a.png", show: "image" }, { name: "b.pdf", show: "pdf" }], "/f", false)).toBe("(Weemuu: attached to this message, in /f:\n- /f/a.png: a picture. Read it.\n- /f/b.pdf: a PDF. Read it.\n)");
  });

  it("its run may Read the folder: --add-dir, and Read joins an explicit tool list", () => {
    expect(withReadFolder(["--restricted", "--tools", "", "--settings", "s.json"], "/r/attachments")).toEqual(["--restricted", "--tools", "Read", "--settings", "s.json", "--add-dir", "/r/attachments"]);
    expect(withReadFolder(["--tools", "Read,Glob,Grep"], "/f")).toEqual(["--tools", "Read,Glob,Grep", "--add-dir", "/f"]);
    expect(withReadFolder(["--model", "x"], "/f")).toEqual(["--model", "x", "--add-dir", "/f"]);
  });
});
