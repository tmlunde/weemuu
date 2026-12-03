import { describe, expect, it } from "vitest";
import { ACTORS, ASK, END, PROMO_SECONDS } from "./promo-view.ts";
import { renderSound, soundEvents, wavBytes } from "./promo-sound.ts";

describe("the commercial's sound", () => {
  it("every sound is inside the film, and each of the team says its name as it pops in", () => {
    const ev = soundEvents();
    for (const e of ev) {
      expect(e.at).toBeGreaterThanOrEqual(0);
      expect(e.at).toBeLessThan(PROMO_SECONDS);
      expect(Math.abs(e.pan)).toBeLessThanOrEqual(1);
    }
    for (const a of ACTORS.filter((x) => x.popAt > 0)) {
      expect(ev.some((e) => e.kind === "pop" && e.at === a.popAt)).toBe(true);
      expect(ev.some((e) => e.kind === "voice" && e.who === a.id && Math.abs(e.at - a.popAt) < 0.3)).toBe(true);
    }
    expect(ev.some((e) => e.kind === "tap" && e.at === ASK.press)).toBe(true);
  });

  it("each arrival has its own sound, and the signature comes back three times, Weemuu singing it at the end", () => {
    const ev = soundEvents();
    for (const a of ACTORS.filter((x) => x.popAt > 0)) expect(ev.filter((e) => e.kind === "sting" && e.who === a.id)).toHaveLength(1);
    expect(ev.filter((e) => e.kind === "motif").map((e) => e.mood)).toEqual(["sleepy", "team", "yes"]);
    // One ending (the yes); at the logo the surprise: Weemuu sings, and it is all over before the film ends.
    const last = ev.filter((e) => e.kind === "voice" && e.who === "weemuu").at(-1)!;
    expect(last.at).toBeGreaterThan(END.at);
    expect(last.at + last.line!.reduce((t, s) => t + s.d, 0)).toBeLessThan(PROMO_SECONDS - 0.2);
  });

  it("renders the whole film, the same every time, loud but never clipping", () => {
    const sr = 8000;
    const a = renderSound(sr);
    expect(a.l.length).toBe(PROMO_SECONDS * sr);
    let peak = 0;
    for (let i = 0; i < a.l.length; i++) peak = Math.max(peak, Math.abs(a.l[i]!), Math.abs(a.r[i]!));
    expect(peak).toBeGreaterThan(0.3);
    expect(peak).toBeLessThanOrEqual(0.9 + 1e-6);
    const b = renderSound(sr);
    expect(Buffer.from(wavBytes(a, sr)).equals(Buffer.from(wavBytes(b, sr)))).toBe(true);
    // Without the tune (your own music goes under it), still the voices.
    const quiet = renderSound(sr, { tune: false });
    expect(Buffer.from(wavBytes(quiet, sr)).equals(Buffer.from(wavBytes(a, sr)))).toBe(false);
  });

  it("writes a playable WAV header", () => {
    const w = wavBytes({ l: new Float32Array(10), r: new Float32Array(10) }, 48000);
    expect(new TextDecoder().decode(w.slice(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(w.slice(8, 12))).toBe("WAVE");
    expect(w.length).toBe(44 + 40);
  });
});
