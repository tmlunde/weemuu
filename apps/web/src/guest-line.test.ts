// A guest's row and its button (plan "@ mentions" steps 7 and 7b), and who looks first from a note.
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "./chats-view.ts";
import { noteLookers } from "./composer-names.ts";
import { offerLabel, speakerOf } from "./guest-line.ts";

const row = (over: Partial<ChatMessage>): ChatMessage => ({ id: "m1", from: "agent", text: "x", at: "t", item: null, ...over });

describe("a guest's row", () => {
  it("draws the speaker Weemuu stored, read defensively", () => {
    expect(speakerOf(row({ speaker: { id: "a2", name: "Kooti", role: "Tester" } }))).toEqual({ id: "a2", name: "Kooti", role: "Tester" });
    expect(speakerOf(row({ speaker: { id: 1 } as never }))).toBeNull();
    expect(speakerOf(row({}))).toBeNull();
  });
  it("offers the button the server says, in words", () => {
    expect(offerLabel(row({ offer: "ask_host", speaker: { id: "a2", name: "Kooti", role: "Tester" } }), "Duuni")).toBe("Ask Duuni to make it a task");
    expect(offerLabel(row({ from: "weemuu", offer: "ask_host" }), "Duuni")).toBe("Ask Duuni instead");
    expect(offerLabel(row({ offer: "make_step", speaker: { id: "f", name: "Formi", role: "Industrial Designer" } }), "Duuni")).toBe("Make it a step for Formi");
    expect(offerLabel(row({ speaker: { id: "a2", name: "Kooti", role: "Tester" } }), "Duuni")).toBeNull();
  });
});

describe("who looks first from a note (Q8)", () => {
  const n = (id: string) => ({ type: "name", id });
  it("names anywhere, not the task's own agent, at most two", () => {
    expect(noteLookers([n("project:scan"), n("weemuu:formi"), n("weemuu:feeni"), n("weemuu:kooti"), n("weemuu:ordo")], "feeni")).toEqual(["weemuu:formi", "weemuu:kooti"]);
    expect(noteLookers([{ type: "maybe", id: "weemuu:formi" }], null)).toEqual([]);
  });
});
