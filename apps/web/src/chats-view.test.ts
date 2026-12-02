import { describe, expect, it } from "vitest";
import {
  agentIdFrom,
  chatHref,
  chatsError,
  checkDraft,
  isChatList,
  isChatThread,
  itemState,
  MAX_MESSAGE,
  previewText,
  replyAction,
  replyErrorText,
  sendAction,
  sendError,
  splitChats,
  stampText,
  timeText,
  whoText,
  writingText,
  type ChatSummary,
} from "./chats-view.ts";

const chat = (over: Partial<ChatSummary> = {}): ChatSummary => ({
  agentId: "a1",
  name: "Sol",
  role: "Designer",
  lastMessage: { from: "agent", text: "Ready once you approve.", at: "2026-11-18T09:21:00Z" },
  waiting: 0,
  ...over,
});

describe("chat list", () => {
  it("accepts only the contract's shape", () => {
    expect(isChatList({ chats: [chat(), chat({ lastMessage: null })] })).toBe(true);
    expect(isChatList({ chats: [{ agentId: "a1" }] })).toBe(false);
    expect(isChatList({ chats: [chat({ waiting: "2" as unknown as number })] })).toBe(false);
    expect(isChatList(null)).toBe(false);
  });

  it("puts chats with something waiting first, keeping the server's order in each group", () => {
    const a = chat({ agentId: "a", waiting: 0 });
    const b = chat({ agentId: "b", waiting: 2 });
    const c = chat({ agentId: "c", waiting: 0 });
    const d = chat({ agentId: "d", waiting: 1 });
    expect(splitChats([a, b, c, d])).toEqual({ waiting: [b, d], rest: [a, c] });
  });

  it("previews what waits, else the last message, else an invitation", () => {
    expect(previewText(chat({ waiting: 1 }))).toBe("1 thing waits for you");
    expect(previewText(chat({ waiting: 3 }))).toBe("3 things wait for you");
    expect(previewText(chat())).toBe("Ready once you approve.");
    expect(previewText(chat({ lastMessage: { from: "owner", text: "Thanks", at: "2026-11-18T09:00:00Z" } }))).toBe("You: Thanks");
    expect(previewText(chat({ lastMessage: null }))).toBe("No messages yet");
  });

  it("links to one chat by agent id", () => {
    expect(chatHref("a 1/x")).toBe("/chat.html?agent=a%201%2Fx");
    expect(agentIdFrom("?agent=a%201%2Fx")).toBe("a 1/x");
    expect(agentIdFrom("")).toBe("");
  });
});

describe("times", () => {
  const now = Date.parse("2026-11-18T12:00:00Z");
  it("shows the time today, the weekday this week, and the date before", () => {
    expect(timeText("2026-11-18T09:21:00Z", now, "UTC")).toBe("09:21");
    expect(timeText("2026-11-14T18:10:00Z", now, "UTC")).toBe("Sat");
    expect(timeText("2026-11-02T18:10:00Z", now, "UTC")).toBe("2 Nov");
    expect(timeText("nonsense", now, "UTC")).toBe("");
  });
  it("gives a message in the chat its date when it isn't from today", () => {
    expect(stampText("2026-11-18T09:21:00Z", now, "UTC")).toBe("09:21");
    expect(stampText("2026-11-17T18:10:00Z", now, "UTC")).toBe("Yesterday, 18:10");
    expect(stampText("2026-11-12T14:05:00Z", now, "UTC")).toBe("12 Nov, 14:05");
    expect(stampText("2025-12-30T08:00:00Z", now, "UTC")).toBe("30 Dec 2025, 08:00");
    expect(stampText("nonsense", now, "UTC")).toBe("");
  });
  it("names who wrote each message", () => {
    expect(whoText("owner", "Sol")).toBe("You");
    expect(whoText("agent", "Sol")).toBe("Sol");
  });
});

describe("one chat", () => {
  const thread = {
    agent: { id: "a1", name: "Sol", role: "Designer" },
    messages: [
      { id: "m1", from: "agent", text: "Hi", at: "2026-11-18T09:00:00Z", item: null },
      { id: "m2", from: "agent", text: "Can I?", at: "2026-11-18T09:01:00Z", item: { id: "i1", kind: "proposal", title: "Tidy docs", status: "waiting" } },
    ],
    replying: false,
  };
  it("accepts only the contract's shape", () => {
    expect(isChatThread(thread)).toBe(true);
    expect(isChatThread({ ...thread, replying: "no" })).toBe(false);
    expect(isChatThread({ ...thread, replyError: "reply_failed" })).toBe(true);
    expect(isChatThread({ ...thread, replyError: null })).toBe(true);
    expect(isChatThread({ ...thread, replyError: 3 })).toBe(false);
    expect(isChatThread({ ...thread, messages: [{ id: "m1", from: "bot", text: "x", at: "", item: null }] })).toBe(false);
    expect(isChatThread({ ...thread, messages: [{ ...thread.messages[1], item: { id: "i1" } }] })).toBe(false);
  });

  it("says who is writing, and when a reply didn't come", () => {
    expect(writingText("Sol")).toBe("Sol is writing…");
    expect(replyErrorText({ ...thread, replyError: "reply_timeout" })).toBe("Sol's reply didn't come. Try again.");
    expect(replyErrorText({ ...thread, replyError: "reply_failed", replying: true })).toBeNull();
    expect(replyErrorText({ ...thread, replyError: null })).toBeNull();
    expect(replyAction({ ...thread, replyError: "reply_failed" })).toBeNull();
  });

  it("says a reply couldn't come because Claude isn't signed in, with the way to connect it", () => {
    const t = { ...thread, replyError: "claude_signed_out" };
    expect(replyErrorText(t)).toBe("Sol couldn't reply: Claude isn't signed in on this server. Your message is kept; send it again once Claude is connected.");
    expect(replyAction(t)).toEqual({ label: "Connect Claude", href: "/setup.html#claude" });
    expect(replyAction({ ...t, replying: true })).toBeNull();
  });

  it("an item in the chat is waiting, or says what was decided", () => {
    expect(itemState("waiting")).toEqual({ waiting: true, text: "Waiting for you" });
    expect(itemState("approved")).toEqual({ waiting: false, text: "Approved" });
    expect(itemState("sent_back")).toEqual({ waiting: false, text: "Sent back" });
    expect(itemState("dropped")).toEqual({ waiting: false, text: "Dropped" });
    expect(itemState("weird")).toEqual({ waiting: false, text: "Answered" });
  });
});

describe("sending", () => {
  it("needs some text, at most 4000 characters", () => {
    expect(checkDraft("  hello  ")).toEqual({ ok: true, text: "hello" });
    expect(checkDraft("   ")).toEqual({ ok: false, message: "Write a message first." });
    expect(checkDraft("x".repeat(MAX_MESSAGE + 1))).toEqual({ ok: false, message: "Keep it under 4000 characters." });
  });

  it("says plainly why a message didn't go", () => {
    expect(sendError(409, { error: "replying" }, "Sol")).toBe("Sol is still writing. Send yours when the reply is in.");
    expect(sendError(429, { error: "chat_limit" }, "Sol")).toBe("You've reached today's chat limit. Chats open again tomorrow.");
    expect(sendError(429, { error: "budget_stopped" }, "Sol")).toBe("Chat is stopped: this month's limit is reached. It opens again when the month resets, or raise the monthly limit in Set up, under Your company and goals.");
    expect(sendError(401, { error: "signed_out" }, "Sol")).toBe("You're signed out. Sign in and send it again.");
    expect(sendError(404, { error: "not_found" }, "Sol")).toBe("Sol isn't on your team any more.");
    expect(sendError(503, { error: "chats_off" }, "Sol")).toContain("Chats are off");
    expect(sendError(403, { error: "origin_not_allowed" }, "Sol")).toContain("usual address");
    expect(sendError(0, null, "Sol")).toBe("Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.");
    expect(sendError(500, null, "Sol")).toBe("Your message didn't go. Try again.");
    expect(sendError(409, { error: "agent_paused" }, "Sol")).toBe("Sol is paused, so Sol can't chat right now. Open Now to see why, and to resume.");
    expect(sendAction({ error: "agent_paused" })).toEqual({ label: "Needs you", href: "/queue.html" });
    expect(sendError(409, { error: "claude_signed_out" }, "Feeni")).toBe("Claude isn't signed in on this server, so Feeni can't reply. Your message is still here: connect Claude, then send it.");
    expect(sendAction({ error: "claude_signed_out" })).toEqual({ label: "Connect Claude", href: "/setup.html#claude" });
    expect(sendError(409, { error: "agent_setting_up" }, "Feeni")).toBe("Feeni is still being set up. Send it again in a moment.");
    expect(sendAction({ error: "agent_setting_up" })).toBeNull();
    expect(sendAction({ error: "replying" })).toBeNull();
    expect(sendError(502, { error: "paperclip_unreachable" }, "Sol")).toBe("Weemuu couldn't answer just now. Try again in a moment. Your message is still here.");
  });

  it("says why a list or chat couldn't load", () => {
    expect(chatsError(401, null)).toEqual({ text: "You're signed out.", signIn: true });
    expect(chatsError(503, { error: "chats_off" }).text).toContain("Chats are off");
    expect(chatsError(404, { error: "not_found" })).toEqual({ text: "This conversation isn't here. The link may be wrong.", signIn: false, action: { label: "Open Chat", href: "/chat.html" } });
    expect(chatsError(0, null).text).toBe("Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.");
    expect(chatsError(500, null).text).toBe("Something went wrong. Try again.");
    expect(chatsError(502, { error: "paperclip_unreachable" }).text).toBe("Weemuu couldn't answer just now. Try again in a moment.");
  });
});

describe("chats off", () => {
  it("says crew-server's reason and offers the one thing to do", () => {
    expect(chatsError(503, { error: "chats_off", reason: "claude_too_old", message: "Claude Code is too old for chat (2.1.179; needs 2.1.327)." })).toEqual({
      text: "Claude Code is too old for chat (2.1.179; needs 2.1.327).",
      signIn: false,
      action: { label: "Update Claude", href: "/setup.html#claude" },
    });
    expect(chatsError(503, { error: "chats_off", reason: "no_company", message: "Chats start once setup has made your company." }).action).toEqual({ label: "Finish setup", href: "/setup.html" });
    expect(chatsError(503, { error: "chats_off", reason: "no_database", message: "Weemuu can't reach its database." })).toEqual({ text: "Weemuu can't reach its database.", signIn: false });
    expect(chatsError(503, {}).text).toBe("Chats are off until setup is finished. Finish it in Set up.");
    expect(sendError(503, { error: "chats_off", reason: "claude_missing", message: "Claude isn't installed on this server." }, "Feeni")).toBe("Claude isn't installed on this server.");
  });
});
