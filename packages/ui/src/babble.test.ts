import { describe, expect, it } from "vitest";
import { BABBLE_MAX_SECONDS, babble, lineOf, sayName, syllablesOf, voiceFor, voiceOf, voicesNear } from "./babble.ts";
import { VOICES } from "./sound.ts";

const SR = 8000;

describe("voices", () => {
  it("the cast keep their own voice; a picked one wins; anyone else's comes from way and id", () => {
    expect(voiceFor({ name: "Duuni" })).toEqual(VOICES.duuni);
    const picked = { f0: 260, throat: 1.2, tilt: 0.7, breath: 0, rattle: 0, chirp: 0.2 };
    expect(voiceFor({ name: "Duuni", voice: picked })).toEqual(picked);
    const a = voiceFor({ name: "Lena", id: "a1", way: "skeptic" }), b = voiceFor({ name: "Pia", id: "b2", way: "skeptic" });
    expect(a).toEqual(voiceFor({ name: "Lena", id: "a1", way: "skeptic" }));
    expect(a).not.toEqual(b);
    expect(voiceFor({ name: "Pia", id: "b2", way: "explorer" }).f0).toBeGreaterThan(b.f0);
  });

  it("keeps a stored voice in range and refuses one that isn't", () => {
    expect(voiceOf({ f0: 9000, throat: 1, tilt: 0.5, breath: 2, rattle: 0, chirp: 0 })).toMatchObject({ f0: 440, breath: 0.35 });
    expect(voiceOf({ f0: "high" })).toBeNull();
    expect(voiceOf(null)).toBeNull();
  });

  it("offers nearby voices, its own first, all in range", () => {
    const near = voicesNear(VOICES.weemuu);
    expect(near[0]).toEqual({ label: "Its own", voice: VOICES.weemuu });
    expect(near.map((n) => n.label)).toEqual(["Its own", "Higher", "Lower", "Brighter", "Rounder", "Chirpy", "Flutter"]);
    for (const n of near) expect(voiceOf(n.voice)).toEqual(n.voice);
  });
});

describe("babble", () => {
  it("a word's syllables follow its vowels", () => {
    expect(syllablesOf("Weemuu")).toEqual([{ c: "w", v: "i" }, { c: "m", v: "u" }]);
    expect(syllablesOf("ship")).toEqual([{ c: "f", v: "i" }]);
    expect(syllablesOf("hmm")).toEqual([{ c: "h", v: "m" }]);
  });

  it("a mood shapes the sentence: a question ends up, grumpy sits low, a weighted word is lifted and longer", () => {
    const ask = lineOf({ text: "Shall I ship it?", mood: "ask", stress: [] });
    expect(ask[ask.length - 1]!.p2).toBeGreaterThan(1.4);
    const grumpy = lineOf({ text: "It broke again.", mood: "grumpy", stress: [] });
    expect(Math.max(...grumpy.map((s) => s.p))).toBeLessThan(0.95);
    const plain = lineOf({ text: "It works now.", mood: "calm", stress: ["now"] });
    const hit = lineOf({ text: "It works now.", mood: "calm", stress: ["works"] });
    expect(hit[1]!.p).toBeGreaterThan(plain[1]!.p);
    expect(hit[1]!.d).toBeGreaterThan(plain[1]!.d);
  });

  it("keeps a long sentence to its gist", () => {
    expect(lineOf({ text: "This is a very long sentence about the deployment pipeline and its many configuration options.", mood: "calm", stress: [] }).length).toBeLessThanOrEqual(11);
  });

  it("is the same every time, at most about 3 s however long the reply, and nothing for no words", () => {
    const lines = Array.from({ length: 20 }, (_, i) => ({ text: `Sentence number ${i} says a few more words here.`, mood: "calm", stress: [] }));
    const a = babble(lines, VOICES.feeni, SR), b = babble(lines, VOICES.feeni, SR);
    expect(a).toEqual(b);
    expect(a.length / SR).toBeLessThanOrEqual(BABBLE_MAX_SECONDS + 0.6);
    expect(Math.max(...a.map(Math.abs))).toBeCloseTo(0.6, 2);
    expect(babble([{ text: "```", mood: "calm", stress: [] }], VOICES.feeni, SR)).toHaveLength(0);
  });

  it("keeps a closing question even when the reply is long", () => {
    const lines = [...Array.from({ length: 8 }, () => ({ text: "Here are some words that go on for a while.", mood: "calm", stress: [] })), { text: "Ship it?", mood: "ask", stress: [] }];
    const withQ = babble(lines, VOICES.kooti, SR), without = babble(lines.slice(0, -1), VOICES.kooti, SR);
    expect(withQ).not.toEqual(without);
  });

  it("says a name", () => {
    expect(sayName("Lena", voiceFor({ name: "Lena", id: "x" }), SR).length).toBeGreaterThan(0);
  });
});
