import { describe, expect, it } from "vitest";
import { current, explainer, fallbackWords, fieldOpen, isArchNote, isSite, noteError, servicesLine, whereLine, whereWhy, type ArchNote, type Hosting } from "./arch-note-view.ts";

const HOST: Hosting = { host: "github_pages", name: "GitHub Pages", domain: "grill.example.com", branch: "main", build: null, from: ["CNAME"], sure: false };
const EXPLAINED = { text: "A static site.", parts: [], links: [], runs: { where: "GitHub Pages → grill.example.com", needsServer: false }, questions: [], by: { id: "a", name: "Duuni" }, note: "GitHub Pages", at: "2026-12-02T10:00:00Z", runId: null, fallback: null };
const NOTE: ArchNote = { text: "GitHub Pages", at: "2026-12-02T10:00:00Z", explained: EXPLAINED, explaining: false };

describe("shapes", () => {
  it("checks site and note", () => {
    expect(isSite({ hosting: HOST, services: [{ name: "tables.example.com", what: "table booking" }] })).toBe(true);
    expect(isSite({ hosting: null, services: [] })).toBe(true);
    expect(isSite({ hosting: { ...HOST, sure: "no" }, services: [] })).toBe(false);
    expect(isArchNote(NOTE)).toBe(true);
    expect(isArchNote({ text: null, at: null, explained: null, explaining: false, who: null })).toBe(true);
    expect(isArchNote({ ...NOTE, explained: { ...EXPLAINED, fallback: "boom" } })).toBe(false);
    expect(isArchNote({ ...NOTE, explaining: "yes" })).toBe(false);
  });
});

describe("words", () => {
  it("says where a git site runs and how Weemuu knows", () => {
    expect(whereLine(HOST)).toBe("GitHub Pages → grill.example.com (from main)");
    expect(whereLine({ ...HOST, domain: null, branch: null })).toBe("GitHub Pages");
    expect(whereWhy(HOST)).toBe("No server needed: it runs from git. Weemuu guessed GitHub Pages from CNAME and no build step.");
    expect(whereWhy({ ...HOST, sure: true, from: [".github/workflows/pages.yml", "CNAME"] })).toBe("No server needed: it runs from git. .github/workflows/pages.yml and CNAME says so.");
    expect(servicesLine([{ name: "tables.example.com", what: "table booking" }, { name: "Google Fonts", what: "fonts" }])).toBe("Outside services: table booking (tables.example.com), fonts (Google Fonts).");
    expect(servicesLine([])).toBeNull();
  });
  it("shows only the explanation of the note on the page, by its keeper's name", () => {
    expect(current(NOTE)).toBe(EXPLAINED);
    expect(current({ ...NOTE, text: "Vercel" })).toBeNull();
    expect(explainer(NOTE, null)).toBe("Duuni");
    expect(explainer({ ...NOTE, explained: null, who: { id: "t", name: "Tove" } }, null)).toBe("Tove");
    expect(explainer(undefined, { name: "Kai" })).toBe("Kai");
    expect(explainer(undefined, null)).toBe("the Tech Lead");
  });
  it("says why only the note shows", () => {
    expect(fallbackWords("signed_out", "Duuni")).toMatch(/^Claude is signed out/);
    expect(fallbackWords("failed", "Duuni")).toBe("Duuni couldn't explain it this time. Your note stands as you wrote it; save again to retry.");
    expect(fallbackWords("no_team", "Duuni")).toMatch(/no Tech Lead/);
    expect(fallbackWords("paused", "Duuni")).toMatch(/paused/);
  });
  it("opens the field when the read found little, for the owner only", () => {
    expect(fieldOpen({ owner: true, editing: false, parts: 0, site: { hosting: null, services: [] }, note: undefined })).toBe(true);
    expect(fieldOpen({ owner: false, editing: false, parts: 0, site: null, note: undefined })).toBe(false);
    expect(fieldOpen({ owner: true, editing: false, parts: 2, site: { hosting: HOST, services: [] }, note: undefined })).toBe(false);
    expect(fieldOpen({ owner: true, editing: false, parts: 0, site: null, note: NOTE })).toBe(false);
    expect(fieldOpen({ owner: true, editing: true, parts: 2, site: { hosting: HOST, services: [] }, note: NOTE })).toBe(true);
  });
  it("says a failed save plainly", () => {
    expect(noteError(400)).toBe("Say it in at most 500 characters.");
    expect(noteError(403)).toBe("Only the owner can say how a project runs.");
    expect(noteError(500)).toBe("It didn't save. Try again.");
  });
});
