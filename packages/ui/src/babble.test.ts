import { describe, expect, it } from "vitest";
import { BABBLE_MAX_SECONDS, babble, CAST_VOICE, instrumentOf, sayName, voiceFor, voiceOf, voicesNear } from "./babble.ts";
import { SOUND_CAST } from "./sound.ts";
import { CAST_HZ, FEELINGS, INSTRUMENTS, voiceClip, vowelsOf, type VoiceClip } from "./voices.ts";

const SR = 8000;

describe("voices", () => {
  it("the cast keep their own voice; a picked one wins; anyone else's comes from way and id", () => {
    expect(voiceFor({ name: "Duuni" })).toEqual(CAST_VOICE.duuni);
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
    const near = voicesNear(CAST_VOICE.weemuu);
    expect(near[0]).toEqual({ label: "Its own", voice: CAST_VOICE.weemuu });
    expect(near.map((n) => n.label)).toEqual(["Its own", "Higher", "Lower", "Brighter", "Rounder", "Chirpy", "Flutter"]);
    for (const n of near) expect(voiceOf(n.voice)).toEqual(n.voice);
  });
});

describe("babble", () => {
  it("the cast sing on exactly the design's instruments; only Feeni and Weemuu have breath", () => {
    for (const k of SOUND_CAST) expect(instrumentOf(CAST_VOICE[k])).toEqual({ I: INSTRUMENTS[k], hz: CAST_HZ[k] });
    expect(SOUND_CAST.filter((k) => INSTRUMENTS[k].breath > 0)).toEqual(["weemuu", "feeni"]);
    // Anyone else lands on one of the same instruments, with a mark of the cast's.
    const lena = instrumentOf(voiceFor({ name: "Lena", id: "a1", way: "explorer" }));
    expect(["sine", "triangle", "sawtooth"]).toContain(lena.I.type);
    expect(lena.I.breath).toBeLessThanOrEqual(0.22);
  });

  it("a word's syllables follow its vowels", () => {
    expect(vowelsOf("Weemuu")).toEqual(["i", "u"]);
    expect(vowelsOf("ship")).toEqual(["i"]);
    expect(vowelsOf("hmm")).toEqual(["m"]);
  });

  it("is the same every time, at a calm level, stops starting sentences after about 3 s, and is nothing for no words", () => {
    const lines = Array.from({ length: 20 }, (_, i) => ({ text: `Sentence number ${i} says a few more words here.`, mood: "calm", stress: [] }));
    const a = babble(lines, CAST_VOICE.feeni, SR), b = babble(lines, CAST_VOICE.feeni, SR);
    expect(a).toEqual(b);
    expect(a.length / SR).toBeLessThanOrEqual(BABBLE_MAX_SECONDS + 3);
    let peak = 0;
    for (const x of a) peak = Math.max(peak, Math.abs(x));
    expect(peak).toBeCloseTo(0.6, 2);
    expect(babble([{ text: "```", mood: "calm", stress: [] }], CAST_VOICE.feeni, SR)).toHaveLength(0);
  });

  it("a mood and a weighted word change how it sounds", () => {
    const say = (mood: string, stress: string[] = []) => babble([{ text: "It works now.", mood, stress }], CAST_VOICE.duuni, SR, 3.2, false);
    expect(say("happy")).not.toEqual(say("grumpy"));
    expect(say("calm", ["works"])).not.toEqual(say("calm", ["now"]));
  });

  it("says a name", () => {
    expect(sayName("Lena", voiceFor({ name: "Lena", id: "x" }), SR).length).toBeGreaterThan(0);
  });
});

describe("the design's sounds", () => {
  it("every voice, arrival, signature, sing and mood plays, at a calm level", () => {
    const clips: VoiceClip[] = [{ clip: "sing" }, { clip: "motif" }, { clip: "motif", mood: "yes" }];
    for (const who of SOUND_CAST) {
      clips.push({ clip: "voice", who }, { clip: "sting", who });
      for (const mood of FEELINGS) clips.push({ clip: "feeling", who, mood });
    }
    for (const c of clips) {
      const s = voiceClip(c, SR);
      expect(s.length, JSON.stringify(c)).toBeGreaterThan(SR * 0.2);
      expect(s.every(Number.isFinite), JSON.stringify(c)).toBe(true);
    }
  });

  it("has no hiss: a Weemuu voice keeps almost nothing above 6 kHz", () => {
    const sr = 32000, x = voiceClip({ clip: "voice", who: "weemuu" }, sr);
    // A first difference is a crude high-pass: the share of energy in fast changes.
    let all = 0, fast = 0;
    for (let i = 1; i < x.length; i++) {
      all += x[i]! * x[i]!;
      fast += (x[i]! - x[i - 1]!) ** 2;
    }
    expect(fast / all).toBeLessThan(0.15);
  });
});
