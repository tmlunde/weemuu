import { describe, expect, it } from "vitest";
import { nextToSay, REPLY_SECONDS, saysArrived, sentencesOf, soundLabel, soundOn, soundStored } from "./chat-sound-view.ts";

const s = (text: string, mood = "calm") => ({ text, mood, stress: [] });

describe("sound in chat", () => {
  it("is off until this device turns it on", () => {
    expect(soundOn(null)).toBe(false);
    expect(soundOn("off")).toBe(false);
    expect(soundOn(soundStored(true))).toBe(true);
    expect(soundLabel(true)).toMatch(/^Sound on/);
    expect(soundLabel(false)).toMatch(/^Sound off/);
  });

  it("says each finished sentence of a live reply once, until the reply's time is used", () => {
    const one = nextToSay(null, "r1", [s("It works.", "happy")], () => 1);
    expect(one.say.map((x) => x.text)).toEqual(["It works."]);
    const two = nextToSay(one.now, "r1", [s("It works.", "happy"), s("I checked it.")], () => 1);
    expect(two.say.map((x) => x.text)).toEqual(["I checked it."]);
    const more = nextToSay(two.now, "r1", [s("It works."), s("I checked it."), s("Twice."), s("Ship it?", "ask")], () => 1);
    // 3.2 s: three sentences of a second each, then no more.
    expect(more.say.map((x) => x.text)).toEqual(["Twice."]);
    expect(more.now.left).toBeLessThan(REPLY_SECONDS - 2.5);
    // A new reply starts again; a bad record says nothing.
    expect(nextToSay(more.now, "r2", [s("Hi.")], () => 1).say).toHaveLength(1);
    expect(nextToSay(null, "r3", "nope", () => 1).say).toEqual([]);
  });

  it("a reply's sentences: what the server kept, else from its words", () => {
    expect(sentencesOf({ text: "Done. Ship it?", voice: [s("Done.", "happy")] })).toEqual([s("Done.", "happy")]);
    expect(sentencesOf({ text: "Done. Ship it?" }).map((x) => x.mood)).toEqual(["calm", "ask"]);
  });

  it("says a Weemuu's reply that arrived whole, never history, a stop, or one it said as it streamed", () => {
    const reply = { author: "agent", kind: "text", agent: { id: "d" } };
    expect(saysArrived(reply, { fresh: true, streamedBy: null })).toBe(true);
    expect(saysArrived(reply, { fresh: false, streamedBy: null })).toBe(false);
    expect(saysArrived(reply, { fresh: true, streamedBy: "d" })).toBe(false);
    expect(saysArrived({ ...reply, kind: "stop" }, { fresh: true, streamedBy: null })).toBe(false);
    expect(saysArrived({ author: "owner", kind: "text", agent: null }, { fresh: true, streamedBy: null })).toBe(false);
  });
});
