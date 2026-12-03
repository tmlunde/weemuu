import { describe, expect, it } from "vitest";
import { clip, IDENTITIES, SING, SOUND_CAST, speak, VOICES, wavBytes } from "./sound.ts";

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

describe("Weemuu's sound", () => {
  it("every voice has an identity and a clip, the same every time, never clipping", () => {
    for (const who of SOUND_CAST) {
      expect(IDENTITIES[who].words.length).toBeGreaterThan(5);
      const a = clip({ clip: "voice", who }, 8000);
      expect(rms(a.l), who).toBeGreaterThan(0.02);
      expect(Math.max(...a.l.map(Math.abs))).toBeLessThanOrEqual(0.7 + 1e-6);
      expect(Buffer.from(wavBytes(a, 8000)).equals(Buffer.from(wavBytes(clip({ clip: "voice", who }, 8000), 8000)))).toBe(true);
    }
  });

  it("the voices are told apart: Duuni lowest, Feeni highest, Kooti jumps, Feeni breathes, Formi rattles", () => {
    const f0 = SOUND_CAST.map((w) => VOICES[w].f0);
    expect(Math.min(...f0)).toBe(VOICES.duuni.f0);
    expect(Math.max(...f0)).toBe(VOICES.feeni.f0);
    expect(VOICES.kooti.chirp).toBeGreaterThan(0);
    expect(VOICES.feeni.breath).toBeGreaterThan(VOICES.duuni.breath);
    expect(VOICES.formi.rattle).toBeGreaterThan(0);
  });

  it("Weemuu sings the signature: G C E D, home to C", () => {
    const notes = SING.map((s) => Math.round(12 * Math.log2((s.p * VOICES.weemuu.f0) / 440)) + 69);
    expect(notes).toEqual([67, 72, 76, 74, 72]);
    expect(rms(speak(SING, "weemuu", 8000, 1))).toBeGreaterThan(0.01);
    expect(clip({ clip: "sing" }, 8000).l.length).toBeGreaterThan(8000);
  });

  it("each of the team arrives with its own sound, and the signature plays in three moods", () => {
    for (const who of SOUND_CAST.filter((w) => w !== "weemuu")) expect(rms(clip({ clip: "sting", who }, 8000).l), who).toBeGreaterThan(0.01);
    const all = clip({ clip: "motif" }, 8000), one = clip({ clip: "motif", mood: "yes" }, 8000);
    expect(all.l.length).toBeGreaterThan(one.l.length * 2.5);
  });
});
