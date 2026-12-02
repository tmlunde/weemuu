import { describe, expect, it } from "vitest";
import { chosenText, isQuestionItem, isQuestionView, metaParts, optionNote, questionChatHref, questionError, questionOf, touchHref, touchState, waitWords, type QuestionView } from "./question-view.ts";

const NOW = Date.parse("2026-11-28T09:35:00Z");
const q: QuestionView = {
  itemId: "11111111-1111-4111-8111-111111111111",
  status: "waiting",
  asker: { id: "feeni", name: "Feeni" },
  name: "WEE-16.1",
  work: "WEE-16",
  taskTitle: "Build photon-camera design library",
  taskId: "t1",
  project: { id: "wee", name: "Weemuu" },
  askedAt: "2026-11-27T18:20:00Z",
  question: "How should Feeni read photon-camera?",
  why: "I need its theme files to match the app.",
  structured: true,
  options: [
    { label: "Give Feeni read access", detail: "read only, this repo", action: "connect_read", target: "example-org/photon-camera", suggested: true },
    { label: "Go without it", detail: "the library without matching the app", action: "go_without" },
  ],
  suggestedBy: "Duuni",
  touches: [
    { kind: "repo", ref: "example-org/photon-camera", state: "cant_read", projectId: "camera" },
    { kind: "repo", ref: "someone/else", state: "cant_read", projectId: null },
    { kind: "task", ref: "WEE-16.1", state: null, projectId: null, title: "Build photon-camera design library" },
    { kind: "server", ref: "eu-a-1", state: null, projectId: null },
  ],
  answer: null,
  confirm: null,
  lead: { id: "lead", name: "Duuni" },
};

describe("a question's card, pure parts", () => {
  it("reads the server's card and refuses anything else", () => {
    expect(isQuestionView(q)).toBe(true);
    expect(questionOf({ question: q })).toEqual(q);
    expect(questionOf({ question: { ...q, options: [{}] } })).toBeNull();
    expect(questionOf({ question: { ...q, status: "maybe" } })).toBeNull();
    expect(questionOf(null)).toBeNull();
  });

  it("knows an agent's question by its source, not its title", () => {
    expect(isQuestionItem({ kind: "always_ask", sourceId: "ask_owner:x" })).toBe(true);
    expect(isQuestionItem({ kind: "always_ask", sourceId: "gate:run1" })).toBe(false);
    expect(isQuestionItem({ kind: "plan", sourceId: "ask_owner:x" })).toBe(false);
  });

  it("says how long it waits, and once answered when it was asked", () => {
    expect(waitWords(q, NOW)).toBe("waiting 15 h");
    expect(waitWords({ ...q, status: "answered" }, NOW)).toBe("asked 15 h ago");
    expect(waitWords({ ...q, askedAt: new Date(NOW).toISOString() }, NOW)).toBe("waiting since just now");
    expect(metaParts(q, NOW)).toEqual({ name: "WEE-16.1", rest: "Weemuu · waiting 15 h" });
  });

  it("folds to what the owner chose, or their own words", () => {
    const at = new Date(2026, 10, 28, 9, 35).toISOString();
    expect(chosenText({ ...q, answer: { option: 0, label: "Give Feeni read access", action: "connect_read", text: "", at, undoUntil: at, undoable: true } })).toBe("You chose: give Feeni read access · 09:35");
    expect(chosenText({ ...q, answer: { option: null, label: "Use the colours", action: "text", text: "", at, undoUntil: at, undoable: false } })).toBe("You answered: “Use the colours” · 09:35");
  });

  it("links each chip: a task to its record, a known repo to where read access is given", () => {
    expect(q.touches.map(touchHref)).toEqual(["/chat.html?project=camera#give", "/connections.html", "/n.html?WEE-16.1", null]);
    expect(q.touches.map((t) => touchState(t)?.words ?? null)).toEqual(["can't read", "can't read", null, null]);
    expect(touchState({ ...q.touches[0]!, state: "reads" })).toEqual({ mark: "✓", words: "reads" });
    // Connected on GitHub but no project yet: said plainly, and no link to Connections.
    const connected = { kind: "repo" as const, ref: "example-org/photon-camera", state: "cant_read" as const, projectId: null, connected: true as const };
    expect(touchHref(connected)).toBeNull();
    expect(touchState(connected)?.words).toBe("connected, not a Weemuu project yet");
  });

  it("opens the card in its project's chat, else the owner's chat with the Tech Lead, else the record", () => {
    expect(questionChatHref(q)).toBe(`/chat.html?project=wee&q=${q.itemId}`);
    // A task with no project (live bug, rc.56): the lead's chat, from the card and from Needs you's item.
    expect(questionChatHref({ ...q, project: null, chat: { kind: "lead", agentId: "lead 1", name: "Duuni" } })).toBe(`/chat.html?agent=lead%201&q=${q.itemId}`);
    expect(questionChatHref({ ...q, project: null, chat: { kind: "agent", id: "lead", name: "Duuni" } })).toBe(`/chat.html?agent=lead&q=${q.itemId}`);
    expect(questionChatHref({ ...q, project: null, chat: { kind: "setup" } })).toBe("/n.html?WEE-16.1");
    expect(questionChatHref({ ...q, project: null })).toBe("/n.html?WEE-16.1");
    // Live 28 Nov: WEE-16 moved into photon-camera after the question; its name still says WEE (no
    // project), and Needs you's item says the project chat. n.html's Open in chat looped back to itself.
    expect(questionChatHref({ ...q, project: null, chat: { kind: "project", id: "photon-camera", name: "Photon camera" } })).toBe(`/chat.html?project=photon-camera&q=${q.itemId}`);
    expect(questionChatHref({ ...q, project: { id: "wee", name: "Weemuu" }, chat: { kind: "project", id: "photon-camera", name: "Photon camera" } })).toBe(`/chat.html?project=photon-camera&q=${q.itemId}`);
  });

  it("says who suggests the suggested option, then its line", () => {
    expect(optionNote(q, q.options[0]!)).toBe("Duuni suggests · read only, this repo");
    expect(optionNote(q, q.options[1]!)).toBe("the library without matching the app");
  });

  it("says a refusal in the server's words when it sent some", () => {
    expect(questionError(409, { error: "started", message: "Feeni has started." })).toBe("Feeni has started.");
    expect(questionError(0, null)).toContain("can't be reached");
  });
});
