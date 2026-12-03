import { describe, expect, it } from "vitest";
import { isKnows, knowsRows, type Knows, isNotes, notesWords, noteWhere} from "./knows-view.ts";

const K: Knows = {
  agent: { id: "a1", name: "Isa" },
  parts: [
    { id: "who", title: "Who Isa is", text: "Who you are:\nIsa." },
    { id: "design", title: "Your design system", text: "This project's design system…" },
    { id: "lessons", title: "The team's lessons", text: "Lessons the team learned…\n- One." },
    { id: "house", title: "The house rule", text: "House rule: …" },
    { id: "honest", title: "Honest by default", text: "Honest by default: …" },
  ],
  project: { id: "p1", name: "Photon Scan" },
  lessons: 1,
};

describe("what a Weemuu always knows", () => {
  it("checks the answer's shape", () => {
    expect(isKnows(K)).toBe(true);
    expect(isKnows({ ...K, parts: [{ id: "secrets", title: "x", text: "y" }] })).toBe(false);
    expect(isKnows({ ...K, lessons: "1" })).toBe(false);
    expect(isKnows(null)).toBe(false);
  });
  it("five rows in the run's order: the project and the count at the end, the words as the run reads them", () => {
    const rows = knowsRows(K);
    expect(rows.map((r) => [r.title, r.value])).toEqual([
      ["Who Isa is", null],
      ["Your design system", "Photon Scan"],
      ["The team's lessons", "1"],
      ["The house rule", null],
      ["Honest by default", null],
    ]);
    expect(rows[4]!.text).toBe("Honest by default: …");
    expect(rows[2]!.link).toEqual({ text: "All lessons", href: "/lessons.html" });
  });
  it("none yet: says where a design system is added, and that lessons come", () => {
    const rows = knowsRows({ ...K, project: null, lessons: 0, parts: K.parts.map((p) => (p.id === "design" || p.id === "lessons" ? { ...p, text: null } : p)) });
    expect(rows[1]).toMatchObject({ value: "None yet", text: "Isa gets it once a project has one. Add one in Design library, at the end of each project group in the sidebar." });
    expect(rows[2]).toMatchObject({ value: "None yet", link: null });
  });
});

describe("what a Weemuu knows about you (coffee C3)", () => {
  it("reads the notes, says where each is from, and its words", () => {
    const notes = { notes: [{ id: "n", text: "Likes calm greys.", project: { id: "p", name: "earnest.io Weather" }, at: "2026-12-04T08:00:00Z" }] };
    expect(isNotes(notes)).toBe(true);
    expect(isNotes({ notes: [{ id: 1 }] })).toBe(false);
    expect(noteWhere(notes.notes[0]!)).toBe("earnest.io Weather · coffee, 4 Dec");
    expect(noteWhere({ ...notes.notes[0]!, project: null })).toBe("Everywhere · coffee, 4 Dec");
    expect(notesWords("Nuvi", 4)).toMatchObject({ title: "What Nuvi knows about you", count: "From coffee chats. 4 of 20 notes.", forgotten: "Forgotten. Nuvi won't bring it up again." });
  });
});
