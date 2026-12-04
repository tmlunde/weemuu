// The Weemuus' voices as the owner approved them in the Sound design (the canvas "Weemuu design
// library: Sound"): small clean instruments, not speech. Each sung syllable is one oscillator
// (sine, triangle or sawtooth) through a soft lowpass, with what makes the Weemuu itself: Feeni a
// shimmer an octave up and a little breath, Duuni a sub an octave down, Kooti little pitch jumps,
// Formi a 27 Hz flutter. A phrase ends on its own mark (Weemuu a kalimba, Feeni a glass ping, Duuni
// the bass home, Kooti a question, Formi a knock). This renders offline what the canvas played with
// Web Audio nodes (the same envelopes, ramps and filters), so the app sounds like the design.
// Seeded: the same input gives the same samples. Pure: no DOM, no AudioContext.
import { rng, type SoundWho } from "./sound.ts";

export type Wave = "sine" | "triangle" | "sawtooth" | "square";

/** A Weemuu's instrument: its wave, its throat (the lowpass, Hz), breath, flutter, chirps, a sub and a shimmer, and its mark. */
export interface Instrument {
  type: Wave;
  lp: number;
  breath: number;
  rattle: number;
  chirp: number;
  sub: number;
  shimmer: number;
  mark: SoundWho;
}

/** The cast's instruments and pitches, exactly as designed. */
export const INSTRUMENTS: Record<SoundWho, Instrument> = {
  weemuu: { type: "triangle", lp: 1900, breath: 0.04, rattle: 0, chirp: 0, sub: 0, shimmer: 0, mark: "weemuu" },
  feeni: { type: "sine", lp: 3600, breath: 0.22, rattle: 0, chirp: 0, sub: 0, shimmer: 1, mark: "feeni" },
  duuni: { type: "triangle", lp: 750, breath: 0, rattle: 0, chirp: 0, sub: 1, shimmer: 0, mark: "duuni" },
  kooti: { type: "sine", lp: 4000, breath: 0, rattle: 0, chirp: 1, sub: 0, shimmer: 0, mark: "kooti" },
  formi: { type: "sawtooth", lp: 1000, breath: 0, rattle: 0.55, chirp: 0, sub: 0, shimmer: 0, mark: "formi" },
};
export const CAST_HZ: Record<SoundWho, number> = { weemuu: 300, feeni: 390, duuni: 175, kooti: 340, formi: 215 };

const TAU = Math.PI * 2;
const FLOOR = 0.0008;

/** One sample of a wave at phase p (0..1), starting at 0 like Web Audio's; dt smooths the jumps. */
function wave(type: Wave, p: number, dt: number): number {
  if (type === "sine") return Math.sin(TAU * p);
  if (type === "triangle") return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
  const blep = (t: number) => (t < dt ? ((t /= dt), t + t - t * t - 1) : t > 1 - dt ? ((t = (t - 1) / dt), t * t + t + t + 1) : 0);
  if (type === "sawtooth") {
    const q = (p + 0.5) % 1;
    return 2 * q - 1 - blep(q);
  }
  return (p < 0.5 ? 1 : -1) + blep(p) - blep((p + 0.5) % 1);
}

/** Web Audio's lowpass (its Q in dB) and bandpass (Q as is), as one biquad run over a buffer. */
function biquad(x: Float32Array, sr: number, kind: "lowpass" | "bandpass", f: number, q: number): Float32Array {
  const w0 = (TAU * Math.min(f, sr * 0.49)) / sr, cs = Math.cos(w0), sn = Math.sin(w0);
  let b0: number, b1: number, b2: number;
  const alpha = kind === "lowpass" ? sn / (2 * Math.pow(10, q / 20)) : sn / (2 * q);
  if (kind === "lowpass") {
    b0 = (1 - cs) / 2;
    b1 = 1 - cs;
    b2 = (1 - cs) / 2;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha, a1 = -2 * cs, a2 = 1 - alpha;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i]! + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x[i]!;
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** An exponential ramp from a to b over d seconds, at τ (held after). */
const ramp = (a: number, b: number, d: number, t: number): number => a * Math.pow(b / a, Math.min(1, Math.max(0, t / d)));

/** A track that sounds are laid onto at times in seconds; it grows as they come. */
export class Tape {
  private buf: Float32Array;
  private end = 0;
  private noiseBuf: Float32Array | null = null;
  /** The vowel's colour on the next syllable: the lowpass × this. */
  vowel = 1;
  readonly sr: number;
  private readonly seed: number;
  constructor(sr: number, seed = 1) {
    this.sr = sr;
    this.seed = seed;
    this.buf = new Float32Array(sr * 2);
  }

  private lay(s: Float32Array, at: number): void {
    const i0 = Math.max(0, Math.round(at * this.sr));
    if (i0 + s.length > this.buf.length) {
      const b = new Float32Array(Math.max(this.buf.length * 2, i0 + s.length));
      b.set(this.buf);
      this.buf = b;
    }
    for (let i = 0; i < s.length; i++) this.buf[i0 + i]! += s[i]!;
    this.end = Math.max(this.end, i0 + s.length);
  }

  /** An oscillator whose frequency at τ is f(τ), n samples long. */
  private osc(type: Wave, f: (t: number) => number, n: number): Float32Array {
    const out = new Float32Array(n);
    let p = 0;
    for (let i = 0; i < n; i++) {
      const dt = f(i / this.sr) / this.sr;
      out[i] = wave(type, p, dt);
      p = (p + dt) % 1;
    }
    return out;
  }

  private noise(): Float32Array {
    if (!this.noiseBuf) {
      const r = rng(this.seed * 7919 + 13), b = new Float32Array(this.sr);
      for (let i = 0; i < b.length; i++) b[i] = r() * 2 - 1;
      this.noiseBuf = b;
    }
    return this.noiseBuf;
  }

  /** A soft note: a quick rise (20 ms) and a long fall to nothing at `dur`. */
  note(f: number, at: number, dur: number, vol: number, type: Wave = "sine"): void {
    const n = Math.round((dur + 0.05) * this.sr), s = this.osc(type, () => f, n);
    for (let i = 0; i < n; i++) {
      const t = i / this.sr;
      s[i]! *= t < 0.02 ? (vol * t) / 0.02 : t < dur ? vol * Math.pow(FLOOR / vol, (t - 0.02) / (dur - 0.02)) : FLOOR;
    }
    this.lay(s, at);
  }

  /** A triangle sliding from f0 to f1. */
  glide(f0: number, f1: number, at: number, dur: number, vol: number): void {
    const n = Math.round((dur + 0.05) * this.sr), s = this.osc("triangle", (t) => ramp(f0, f1, dur, t), n);
    for (let i = 0; i < n; i++) {
      const t = i / this.sr;
      s[i]! *= t < 0.03 ? (vol * t) / 0.03 : t < dur ? vol * Math.pow(FLOOR / vol, (t - 0.03) / (dur - 0.03)) : FLOOR;
    }
    this.lay(s, at);
  }

  /** One sung syllable in an instrument, its pitch sliding from f0 to f1. */
  syl(I: Instrument, f0: number, f1: number, at: number, dur: number, vol: number): void {
    const sr = this.sr, n = Math.round((dur + 0.05) * sr);
    let pitch = (t: number) => ramp(f0, f1, dur, t);
    if (I.chirp) {
      // Little jumps every 70 ms, each reached with a 12 ms glide; the last stretch ramps to f1.
      const J = [0, 3, -2, 5, 1, 7, -1, 4], at: number[] = [], to: number[] = [];
      for (let k = 1; k * 0.07 < dur; k++) {
        at.push(k * 0.07);
        to.push(f0 * Math.pow(f1 / f0, (k * 0.07) / dur) * Math.pow(2, J[k % J.length]! / 12));
      }
      if (at.length) {
        const from: number[] = [];
        let v = f0;
        for (let k = 0; k < at.length - 1; k++) {
          from.push(v);
          v = to[k]! + (v - to[k]!) * Math.exp(-(at[k + 1]! - at[k]!) / 0.012);
        }
        const lastAt = at[at.length - 1]!;
        pitch = (t) => {
          if (t < at[0]!) return f0;
          if (t >= lastAt) return ramp(v, f1, dur - lastAt, t - lastAt);
          let k = 0;
          while (t >= at[k + 1]!) k++;
          return to[k]! + (from[k]! - to[k]!) * Math.exp(-(t - at[k]!) / 0.012);
        };
      }
    }
    let s = this.osc(I.type, pitch, n);
    if (I.rattle) for (let i = 0; i < n; i++) s[i]! *= 1 - I.rattle * 0.5 + I.rattle * 0.5 * Math.sin((TAU * 27 * i) / sr);
    s = biquad(s, sr, "lowpass", I.lp * this.vowel, 0.7);
    if (I.shimmer) {
      const o = this.osc("sine", (t) => ramp(f0 * 2, f1 * 2, dur, t), n);
      for (let i = 0; i < n; i++) s[i]! += o[i]! * 0.18;
    }
    if (I.sub) {
      const o = this.osc("sine", (t) => ramp(f0 / 2, f1 / 2, dur, t), n);
      for (let i = 0; i < n; i++) s[i]! += o[i]! * 0.6;
    }
    if (I.breath) {
      const nb = this.noise(), m = Math.min(n, nb.length), x = new Float32Array(n);
      x.set(nb.subarray(0, m));
      const b = biquad(x, sr, "bandpass", Math.min(2500, f0 * 4), 3);
      for (let i = 0; i < n; i++) s[i]! += b[i]! * I.breath * 0.7;
    }
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      s[i]! *= t < 0.025 ? (vol * t) / 0.025 : t < dur * 0.6 ? vol : t < dur ? vol * Math.pow(FLOOR / vol, (t - dur * 0.6) / (dur * 0.4)) : FLOOR;
    }
    this.lay(s, at);
  }

  /** Its own mark at the end of a phrase (Formi's knock comes at the start). */
  mark(I: Instrument, f: number, at: number): void {
    if (I.mark === "weemuu") {
      this.note(f, at, 0.7, 0.07);
      this.note(f * 3.01, at, 0.15, 0.02);
    } else if (I.mark === "feeni") this.note(f * 4, at + 0.05, 1.1, 0.03);
    else if (I.mark === "duuni") this.note(65.41, at, 0.9, 0.16, "triangle");
    else if (I.mark === "kooti") this.syl(I, f * 1.2, f * 1.6, at + 0.04, 0.12, 0.08);
    else {
      this.note(190, 0, 0.09, 0.22, "triangle");
      this.note(1400, 0, 0.02, 0.05, "square");
    }
  }

  /** A phrase: [from, to, start, length] in multiples of its pitch, then its mark. */
  say(I: Instrument, hz: number, segs: readonly (readonly [number, number, number, number])[], vol = 0.13, marked = true): void {
    let end = 0, last = 1;
    for (const s of segs) {
      this.syl(I, hz * s[0], hz * s[1], s[2], s[3], vol);
      if (s[2] + s[3] > end) {
        end = s[2] + s[3];
        last = s[1];
      }
    }
    if (marked) this.mark(I, hz * last, end);
  }

  /** What was laid, at a calm level when `peak` is given (its loudest sample). */
  samples(peak?: number): Float32Array<ArrayBuffer> {
    const out = this.buf.slice(0, this.end);
    if (peak) {
      let top = 0;
      for (let i = 0; i < out.length; i++) top = Math.max(top, Math.abs(out[i]!));
      if (top > 0) for (let i = 0; i < out.length; i++) out[i]! *= peak / top;
    }
    return out;
  }
}

// ---- sentences ---------------------------------------------------------------------------------

/** A sentence as the server keeps it (@workforce/shared spoken.ts SpokenSentence). */
export interface SungLine {
  text: string;
  mood: string;
  stress: readonly string[];
}

const V: Record<string, string> = { a: "a", e: "e", i: "i", y: "i", o: "o", u: "u", æ: "a", ä: "a", ø: "o", ö: "o", å: "o", é: "e", ü: "u" };
const P: Record<string, string> = { ee: "i", ea: "i", ie: "i", oo: "u", ou: "u", ai: "e", ay: "e", ei: "e" };
/** A word's vowels, one per syllable ("m" for a hum). */
export function vowelsOf(word: string): string[] {
  const out: string[] = [];
  let run = "";
  const close = () => {
    if (run) out.push(P[run.slice(0, 2)] ?? V[run[0]!]!);
    run = "";
  };
  for (const ch of word.toLowerCase().normalize("NFC")) {
    if (V[ch]) run += ch;
    else close();
  }
  close();
  return out.length ? out : ["m"];
}

/** How a mood shapes a sentence: pitch from, to, pace, bounce, and what its last syllable reaches. */
const SHAPE: Record<string, [number, number, number, number, number?]> = {
  calm: [1.05, 0.9, 1, 0.03],
  happy: [1.15, 1.3, 0.9, 0.12, 1.45],
  think: [0.88, 0.84, 1.25, 0.02],
  ask: [1, 1.08, 1, 0.04, 1.5],
  surprised: [1.45, 1.25, 0.9, 0.08, 1.7],
  grumpy: [0.74, 0.6, 0.85, 0.02],
  nah: [1.15, 0.82, 1, 0.03],
  oops: [1.3, 0.8, 0.9, 0.04],
  sleepy: [0.85, 0.62, 1.45, 0.01],
  laugh: [1.3, 1.15, 0.85, 0.1],
};
/** The lowpass's colour per vowel: i bright, u dark, a hum darkest. */
const VOWEL_LP: Record<string, number> = { a: 1.5, e: 1.9, i: 2.4, o: 0.9, u: 0.75, m: 0.5 };

/** One sentence sung from `at`: the mood's shape, weighted words higher and longer. Returns when it ends. */
export function sayLine(tape: Tape, I: Instrument, hz: number, s: SungLine, at: number): number {
  const sh = SHAPE[s.mood] ?? SHAPE.calm!;
  const hit = new Set(s.stress.map((w) => w.toLowerCase()));
  const words = s.text.match(/[\p{L}']+/gu) ?? [];
  if (!s.stress.length && words.length) hit.add(words.reduce((a, b) => (b.length > a.length ? b : a)).toLowerCase());
  let syl = words.flatMap((w) => {
    const v = vowelsOf(w);
    return v.map((x, i) => ({ v: x, hit: hit.has(w.toLowerCase()), last: i === v.length - 1 }));
  });
  // A long sentence keeps its start, its weighted words and its end: the gist.
  if (syl.length > 11) syl = [...syl.slice(0, 4), ...syl.slice(4, -3).filter((x) => x.hit).slice(0, 4), ...syl.slice(-3)];
  let t = at;
  if (s.mood === "think") {
    tape.syl(I, hz * 0.84, hz * 0.88, t, 0.32, 0.1);
    t += 0.32;
  }
  syl.forEach((x, i) => {
    const u = syl.length > 1 ? i / (syl.length - 1) : 0;
    let p = sh[0] + (sh[1] - sh[0]) * u + (i % 2 ? -sh[3] : sh[3]);
    let d = (x.last ? 0.13 : 0.1) * sh[2];
    if (x.hit) {
      p *= 1.14;
      d *= 1.45;
    }
    const end = i === syl.length - 1, p2 = end ? (sh[4] ?? p * 0.94) : p;
    if (end) d *= 1.5;
    tape.vowel = VOWEL_LP[x.v] ?? 1;
    tape.syl(I, hz * p, hz * p2, t, d, x.hit ? 0.15 : 0.12);
    t += d;
  });
  tape.vowel = 1;
  if (s.mood === "laugh" || s.mood === "oops") {
    [1.3, 1.2, 1.35].forEach((m, i) => tape.syl(I, hz * m, hz * m * 0.88, t + 0.05 + i * 0.1, 0.08, 0.08));
    t += 0.35;
  }
  return t;
}

/** Sentences sung one after another, each started while under `maxSeconds`, then its mark. */
export function sing(lines: readonly SungLine[], I: Instrument, hz: number, sr: number, o: { maxSeconds?: number; mark?: boolean; seed?: number; peak?: number } = {}): Float32Array<ArrayBuffer> {
  const said = lines.filter((l) => /\p{L}/u.test(l.text));
  if (!said.length) return new Float32Array(0);
  const tape = new Tape(sr, o.seed ?? 1), max = o.maxSeconds ?? 3.2;
  let t = 0;
  for (const l of said) if (t < max) t = sayLine(tape, I, hz, l, t) + 0.2;
  if (o.mark !== false) tape.mark(I, hz, t);
  return tape.samples(o.peak ?? 0.6);
}

// ---- the library's sounds ----------------------------------------------------------------------

const G4 = 392, C5 = 523.25, E5 = 659.25, D5 = 587.33, C4 = 261.63;
type Seg = readonly [number, number, number, number];

/** Each one's own phrase, as in "The voices": Duuni falls home, Feeni floats up, Kooti jumps. */
const PHRASE: Record<SoundWho, number[]> = { weemuu: [1, 1.12, 1, 0.94, 1.06], feeni: [1, 1.1, 1.2, 1.3, 1.45], duuni: [1.5, 1.33, 1.2, 1.12, 1], kooti: [1, 1.4, 0.9, 1.5, 1.25], formi: [1, 1, 1.06, 1, 1] };

/** The moods every Weemuu has, in the shared shape, and where one feels it its own way, its own. */
export const FEELINGS = ["happy", "think", "ask", "surprised", "grumpy", "nah", "oops", "sleepy", "laugh"] as const;
export type Feeling = (typeof FEELINGS)[number];
const giggle = (top: number, n: number, at: number): Seg[] => Array.from({ length: n }, (_, i) => {
  const m = top - i * 0.04 + (i % 2) * 0.06;
  return [m, m * 0.86, at + i * 0.1, 0.08] as const;
});
const BASE: Record<Feeling, Seg[]> = {
  happy: [[1, 1.06, 0, 0.12], [1.25, 1.3, 0.12, 0.12], [1.5, 1.56, 0.24, 0.12], [2, 2.1, 0.36, 0.4]],
  think: [[0.8, 0.85, 0, 0.3], [0.85, 0.8, 0.3, 0.3], [0.8, 0.77, 0.6, 0.4]],
  ask: [[1, 1.05, 0, 0.18], [1.12, 1.5, 0.24, 0.42]],
  surprised: [[0.9, 1.9, 0, 0.22], [1.9, 1.85, 0.22, 0.4]],
  grumpy: [[0.62, 0.5, 0, 0.32], [0.58, 0.45, 0.42, 0.5]],
  nah: [[1.2, 1.15, 0, 0.18], [0.95, 0.85, 0.26, 0.3]],
  oops: [[1.35, 0.7, 0, 0.34], ...giggle(1.3, 3, 0.5)],
  sleepy: [[1.1, 0.5, 0, 1.2]],
  laugh: giggle(1.4, 6, 0),
};
const OWN: Partial<Record<SoundWho, Partial<Record<Feeling, Seg[]>>>> = {
  weemuu: { happy: [[1, 1.12, 0, 0.18], [1.33, 1.33, 0.24, 0.18], [1.5, 1.5, 0.48, 0.18], [2, 2, 0.72, 0.45]], think: [[0.9, 0.9, 0, 0.22], [0.9, 0.9, 0.3, 0.22], [1, 0.95, 0.6, 0.35]], sleepy: [[1, 1.3, 0, 0.5], [1.3, 0.55, 0.5, 1]] },
  feeni: { happy: [[1, 1.5, 0, 0.3], [1.5, 2.2, 0.3, 0.6]], grumpy: [[1.1, 0.9, 0, 0.3], [1.15, 0.85, 0.38, 0.5]], nah: [[1.3, 1.45, 0, 0.16], [1.1, 1.02, 0.22, 0.4]], sleepy: [[1.2, 1.4, 0, 0.5], [1.4, 0.9, 0.5, 1]] },
  duuni: { happy: [[1, 1, 0, 0.14], [1.5, 1.5, 0.16, 0.14], [1.33, 1.33, 0.32, 0.14], [1, 1, 0.48, 0.6]], grumpy: [[0.6, 0.56, 0, 0.9]], nah: [[1.1, 0.75, 0, 0.55]], think: [[0.75, 0.75, 0, 1.1]] },
  kooti: { ask: [[1, 1.2, 0, 0.12], [1.1, 1.35, 0.16, 0.12], [1.3, 1.9, 0.32, 0.32]], nah: [[1.2, 1.4, 0, 0.12], [0.9, 1.3, 0.16, 0.12], [1.1, 0.8, 0.32, 0.25]], oops: [[1.4, 0.8, 0, 0.25], ...giggle(1.5, 5, 0.32)], think: [[0.9, 1.2, 0, 0.2], [1.1, 0.9, 0.3, 0.2], [1, 1.3, 0.6, 0.3]] },
  formi: { happy: [[1, 1, 0, 0.1], [1.25, 1.25, 0.14, 0.1], [1.5, 1.5, 0.28, 0.1], [2, 2, 0.42, 0.35]], think: [[0.8, 0.8, 0, 0.9]], grumpy: [[0.75, 0.42, 0, 0.9]], surprised: [[0.9, 1.9, 0, 0.4]] },
};
export const isFeeling = (v: unknown): v is Feeling => (FEELINGS as readonly unknown[]).includes(v);

/** The design's sounds, by name, at a calm level (peak 0.7). */
export type VoiceClip = { clip: "voice"; who: SoundWho } | { clip: "sting"; who: SoundWho } | { clip: "motif"; mood?: "sleepy" | "team" | "yes" } | { clip: "sing" } | { clip: "feeling"; who: SoundWho; mood: Feeling };
export function voiceClip(c: VoiceClip, sr: number): Float32Array<ArrayBuffer> {
  const t = new Tape(sr, 3);
  const sig = (k: number, vol: number) =>
    [G4, C5, E5, D5, C5].forEach((f, i) => {
      t.note(f * k, i * 0.26, i === 4 ? 1.4 : 0.6, vol);
      t.note(f * k * 2, i * 0.26, 0.3, vol * 0.15);
    });
  if (c.clip === "voice") t.say(INSTRUMENTS[c.who], CAST_HZ[c.who], PHRASE[c.who].map((m, i) => [m, m * 0.95, i * 0.17, 0.16] as const), 0.13, false);
  else if (c.clip === "feeling") t.say(INSTRUMENTS[c.who], CAST_HZ[c.who], OWN[c.who]?.[c.mood] ?? BASE[c.mood]);
  else if (c.clip === "sing") {
    [G4, C5, E5, D5, C5].forEach((f, i) => {
      t.glide(f * 0.75, f * 0.72, i * 0.32, 0.3, 0.12);
      t.note(f, i * 0.32, 0.5, 0.05);
    });
    [1, 1.2, 1.1, 1.3].forEach((m, i) => t.glide(500 * m, 420 * m, 1.75 + i * 0.08, 0.07, 0.07));
  } else if (c.clip === "motif") {
    const m = { sleepy: [0.5, 0.12], team: [1, 0.1], yes: [2, 0.07] } as const;
    const [k, vol] = c.mood ? m[c.mood] : [1, 0.12];
    sig(k, vol);
  } else if (c.who === "feeni") [C5, E5, 783.99, 1046.5].forEach((f, i) => t.note(f * 1.5, i * 0.09, 0.9, 0.08));
  else if (c.who === "duuni") {
    t.note(G4, 0, 0.5, 0.14);
    t.note(C4, 0.22, 1.1, 0.16);
    t.note(65.4, 0.22, 1.1, 0.18, "triangle");
  } else if (c.who === "kooti") [880, 740, 988, 830, 1175].forEach((f, i) => t.note(f, i * 0.1, 0.12, 0.08, "square"));
  else if (c.who === "formi") {
    t.note(180, 0, 0.12, 0.25, "triangle");
    t.note(150, 0.16, 0.12, 0.25, "triangle");
    t.glide(300, 520, 0.36, 0.35, 0.05);
  } else t.say(INSTRUMENTS.weemuu, CAST_HZ.weemuu, PHRASE.weemuu.map((m, i) => [m, m * 0.95, i * 0.17, 0.16] as const));
  return t.samples(0.7);
}
