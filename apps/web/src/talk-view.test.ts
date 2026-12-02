import { describe, expect, it } from "vitest";
import { aboutText, talkHref, talkWhere, tellBody, threadAbout, toldThread } from "./talk-view.ts";
import type { ChatMessage } from "./chats-view.ts";

const m = (id: string, from: "owner" | "agent", text: string): ChatMessage => ({ id, from, text, at: "2026-11-26T10:00:00Z", item: null });

describe("talk", () => {
  it("goes to the chat you are in", () => {
    const p = { project: { id: "scan", name: "Photon Scan" } };
    const a = { agent: { id: "lead", name: "Duuni" } };
    expect([talkHref(p), talkWhere(p)]).toEqual(["/chat.html?project=scan", "in a conversation about Photon Scan"]);
    expect([talkHref(a), talkWhere(a)]).toEqual(["/chat.html?agent=lead", "in a conversation with Duuni"]);
    expect(tellBody(p, "lead", "Fix it")).toEqual({ members: ["lead"], projectId: "scan", text: "Fix it" });
    expect(tellBody(a, "lead", "Hi")).toEqual({ members: ["lead"], text: "Hi" });
    expect(toldThread({ thread: { id: "t1" } })).toBe("t1");
    expect(toldThread(null)).toBeNull();
  });
  it("names the record in the question once", () => {
    expect(aboutText("PHO-12", "why is it slow?")).toBe("PHO-12: why is it slow?");
    expect(aboutText("PHO-12", "Is PHO-12 done?")).toBe("Is PHO-12 done?");
    expect(aboutText("PHO-12.2", "and pho-12.2?")).toBe("and pho-12.2?");
  });
  it("picks the record's thread out of the chat: questions naming it and their replies", () => {
    const msgs = [m("1", "owner", "Hello"), m("2", "agent", "Hi"), m("3", "owner", "PHO-12: cost?"), m("4", "agent", "$4.10 so far."), m("5", "agent", "And step 2 is on."), m("6", "owner", "PHO-120 now"), m("7", "agent", "OK"), m("8", "agent", "PHO-12 is done."), m("9", "owner", "PHO-12.2 too?")];
    expect(threadAbout(msgs, "PHO-12").map((x) => x.id)).toEqual(["3", "4", "5", "8"]);
    expect(threadAbout(msgs, "PHO-12.2").map((x) => x.id)).toEqual(["9"]);
  });
});
