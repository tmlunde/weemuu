// Weemuu's sound (the design library's Sound section, and the commercial): each Weemuu's voice and
// its own sound, the signature, and the instruments the tune is played on. All synthesised, pure
// maths: no files, no services, the same samples every time, in Node and in the browser.
//
// The direction: Kazumi Totaka's warmth (gentle tunes, soft jazz chords, babble voices) with Ben
// Burtt's organic-mechanical life (voices and sounds half creature, half machine). Round and
// soft-edged, so it stays pleasant after hearing it hundreds of times. Never plays by itself: a
// browser plays nothing before a click, and nothing here asks it to.
//
// The identities (IDENTITIES): Weemuu gentle, rhythmic and thoughtful, the keeper of the pulse and
// of the signature (G C E D), which it sings at the very end; Feeni airy, curious, shimmering; Duuni confident, warm, resolving;
// Kooti inquisitive and slightly unpredictable; Formi tactile, grounded, mechanical-organic.

/** Who has a voice: the brand Weemuu and the four in the commercial. */
export type SoundWho = "weemuu" | "duuni" | "feeni" | "formi" | "kooti";
export const SOUND_CAST: readonly SoundWho[] = ["weemuu", "feeni", "duuni", "kooti", "formi"];
export const isSoundWho = (v: unknown): v is SoundWho => (SOUND_CAST as readonly unknown[]).includes(v);

/** Each one's sonic identity, in words: what the library says and the avatars repo documents. */
export const IDENTITIES: Record<SoundWho, { words: string; voice: string; own: string }> = {
  weemuu: { words: "Gentle, rhythmic, thoughtful", voice: "A soft middle voice, 300 Hz, a little air.", own: "Keeps the pulse, and owns the signature: G C E D on a kalimba, which it sings itself at the very end." },
  feeni: { words: "Airy, curious, shimmering", voice: "The highest, 390 Hz, breathy; phrases float up.", own: "Glass notes rising on a breath." },
  duuni: { words: "Confident, warm, resolving", voice: "The lowest, 175 Hz, round; phrases fall home to the root.", own: "A fifth that comes home, on kalimba and bass." },
  kooti: { words: "Inquisitive, slightly unpredictable", voice: "340 Hz, pure and chirpy, with little pitch jumps.", own: "Blips that wander and end on a question." },
  formi: { words: "Tactile, grounded, mechanical-organic", voice: "215 Hz, steady, with a soft mechanical flutter.", own: "Two wooden knocks and a small servo whirr." },
};

type Vowel = "a" | "e" | "i" | "o" | "u" | "m";
type Consonant = "w" | "y" | "m" | "n" | "d" | "t" | "k" | "f" | "h";
/** One syllable: a consonant onset, a vowel held `d` seconds, its pitch gliding from `p` to `p2` (× the voice's). */
export interface Syl {
  c?: Consonant;
  v: Vowel;
  d: number;
  p: number;
  p2?: number;
}

/** The four times the signature plays, each with its own feeling. */
export type MotifMood = "sleepy" | "team" | "yes";

/**
 * Each weemuu's voice: pitch (Hz), throat size (formants × this), tilt (higher is rounder, fewer
 * bright harmonics), breath (air in the voice), rattle (a mechanical flutter) and chirp (little
 * pitch jumps).
 */
export interface Voice {
  f0: number;
  throat: number;
  tilt: number;
  breath: number;
  rattle: number;
  chirp: number;
}
export const VOICES: Record<SoundWho, Voice> = {
  weemuu: { f0: 300, throat: 1.32, tilt: 0.6, breath: 0.05, rattle: 0, chirp: 0 },
  feeni: { f0: 390, throat: 1.38, tilt: 0.5, breath: 0.3, rattle: 0, chirp: 0 },
  duuni: { f0: 175, throat: 1.1, tilt: 0.85, breath: 0.02, rattle: 0, chirp: 0 },
  kooti: { f0: 340, throat: 1.3, tilt: 0.95, breath: 0, rattle: 0, chirp: 1 },
  formi: { f0: 215, throat: 1.15, tilt: 0.7, breath: 0.03, rattle: 0.5, chirp: 0 },
};

/** Each says its name, in its own way: Duuni falls home, Feeni floats up, Kooti asks. */
export const NAMES: Record<SoundWho, readonly Syl[]> = {
  duuni: [{ c: "d", v: "u", d: 0.15, p: 1.15 }, { c: "n", v: "i", d: 0.26, p: 1.05, p2: 0.88 }],
  feeni: [{ c: "f", v: "e", d: 0.14, p: 1.05 }, { c: "n", v: "i", d: 0.26, p: 1.25, p2: 1.5 }],
  formi: [{ c: "f", v: "o", d: 0.18, p: 1 }, { c: "m", v: "i", d: 0.24, p: 1, p2: 1.02 }],
  kooti: [{ c: "k", v: "o", d: 0.12, p: 1.1 }, { c: "t", v: "i", d: 0.22, p: 1.3, p2: 1.6 }],
  weemuu: [{ c: "w", v: "i", d: 0.2, p: 1.15, p2: 1.25 }, { c: "m", v: "u", d: 0.44, p: 1.05, p2: 0.84 }],
};
export const SNORE: readonly Syl[] = [{ c: "h", v: "m", d: 0.5, p: 0.55, p2: 0.5 }];
export const WAKE: readonly Syl[] = [{ c: "m", v: "m", d: 0.16, p: 0.9 }, { v: "e", d: 0.2, p: 1, p2: 1.35 }];
export const YAWN: readonly Syl[] = [{ c: "h", v: "a", d: 0.45, p: 1.3, p2: 1.05 }, { v: "o", d: 0.45, p: 1, p2: 0.72 }];
/** Thinking, each its way. */
export const HMM: Record<SoundWho, readonly Syl[]> = {
  duuni: [{ c: "h", v: "m", d: 0.55, p: 1.05, p2: 0.92 }],
  kooti: [{ c: "h", v: "m", d: 0.2, p: 1 }, { v: "m", d: 0.18, p: 1.3 }, { v: "e", d: 0.16, p: 1.1, p2: 1.5 }],
  feeni: [{ c: "h", v: "m", d: 0.5, p: 1, p2: 1.2 }],
  formi: [{ c: "h", v: "m", d: 0.5, p: 1, p2: 0.98 }],
  weemuu: [{ c: "h", v: "m", d: 0.5, p: 1, p2: 0.9 }],
};
/** Asking you. */
export const ASKS: Record<SoundWho, readonly Syl[]> = {
  duuni: [{ v: "m", d: 0.12, p: 1 }, { v: "e", d: 0.2, p: 1.05, p2: 1.25 }],
  feeni: [{ c: "h", v: "e", d: 0.28, p: 1, p2: 1.55 }],
  kooti: [{ v: "e", d: 0.1, p: 1.1 }, { v: "e", d: 0.18, p: 1.3, p2: 1.7 }],
  formi: [{ c: "m", v: "m", d: 0.24, p: 1, p2: 1.2 }],
  weemuu: [{ v: "e", d: 0.24, p: 1, p2: 1.45 }],
};
/** Joy, each its way: Duuni warm and settled, Feeni floating, Kooti a burst, Formi a grounded "ho!". */
export const JOY: Record<SoundWho, readonly Syl[]> = {
  duuni: [{ c: "y", v: "e", d: 0.18, p: 1.3 }, { v: "a", d: 0.24, p: 1.15, p2: 0.95 }],
  feeni: [{ c: "y", v: "a", d: 0.38, p: 1.25, p2: 1.55 }],
  kooti: [{ c: "y", v: "i", d: 0.09, p: 1.3 }, { c: "y", v: "i", d: 0.09, p: 1.5 }, { c: "y", v: "a", d: 0.22, p: 1.6, p2: 1.3 }],
  formi: [{ c: "h", v: "o", d: 0.3, p: 1.2, p2: 1.05 }],
  weemuu: [{ c: "y", v: "a", d: 0.34, p: 1.35, p2: 1.05 }],
};


/** A seeded random, so the noise is the same every time. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const TAU = Math.PI * 2;
export const midi = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/** A resonant band-pass (RBJ biquad), its centre moving with `fc(i)`, recomputed every 32 samples. */
export function bandpass(x: Float32Array, sr: number, fc: (i: number) => number, q: number): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0 = 0, b2 = 0, a1 = 0, a2 = 0;
  for (let i = 0; i < x.length; i++) {
    if (i % 32 === 0) {
      const w = (TAU * Math.min(fc(i), sr * 0.45)) / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al;
      b0 = al / a0; b2 = -al / a0; a1 = (-2 * Math.cos(w)) / a0; a2 = (1 - al) / a0;
    }
    const v = b0 * x[i]! + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]!; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
export const noise = (n: number, seed: number): Float32Array => {
  const r = rng(seed), o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = r() * 2 - 1;
  return o;
};

/** The formants of each vowel (Hz) and how loud each is; "m" is a closed-mouth hum. */
const VOWEL: Record<Vowel, { f: [number, number, number]; a: [number, number, number] }> = {
  a: { f: [780, 1250, 2550], a: [1, 0.55, 0.22] },
  e: { f: [480, 1950, 2650], a: [1, 0.5, 0.25] },
  i: { f: [300, 2300, 3050], a: [1, 0.35, 0.22] },
  o: { f: [500, 880, 2450], a: [1, 0.6, 0.15] },
  u: { f: [340, 820, 2300], a: [1, 0.35, 0.1] },
  m: { f: [270, 1150, 2300], a: [1, 0.08, 0.03] },
};
const GLIDE: Partial<Record<Consonant, Vowel>> = { w: "u", y: "i", m: "m", n: "m" };
/** Kooti's little jumps, in semitones: mostly small, now and then a leap. */
const CHIRPS = [0, 0, 2, 4, 7, -3, 5, 12, -2] as const;

/** A babbled line: harmonics shaped by moving formants, with the voice's own air, rattle and chirps. */
export function speak(line: readonly Syl[], who: SoundWho | Voice, sr: number, seed: number): Float32Array {
  const V = typeof who === "string" ? VOICES[who] : who;
  const total = line.reduce((s, l) => s + l.d, 0) + 0.08;
  const n = Math.ceil(total * sr), out = new Float32Array(n), env = new Float32Array(n), r = rng(seed);
  const starts: number[] = [];
  line.reduce((t, l) => (starts.push(t), t + l.d), 0);
  const amps: number[] = [];
  const jit = r() * 10;
  let phase = 0, k = 0, chirpAt = -1, chirpTo = 1, chirp = 1;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = line.length - 1;
    while (s > 0 && t < starts[s]!) s--;
    const l = line[s]!, u = Math.min(1, (t - starts[s]!) / l.d);
    const plosive = l.c === "d" || l.c === "t" || l.c === "k";
    const onset = plosive ? 0.035 : 0;
    // Kooti's chirps: a new small jump every 70 ms, slid into quickly.
    if (V.chirp > 0 && Math.floor(t / 0.07) !== chirpAt) {
      chirpAt = Math.floor(t / 0.07);
      chirpTo = Math.pow(2, (CHIRPS[Math.floor(r() * CHIRPS.length)]! * V.chirp) / 12);
    }
    chirp += (chirpTo - chirp) * Math.min(1, 1 / (0.012 * sr));
    const p = V.f0 * (l.p + ((l.p2 ?? l.p) - l.p) * u) * (V.chirp > 0 ? chirp : 1) * (1 + 0.018 * Math.sin(TAU * 5.5 * t + jit) + 0.008 * Math.sin(TAU * 1.7 * t));
    phase += (TAU * p) / sr;
    if (i % 32 === 0) {
      // The mouth: from the glide's shape into the vowel, over 60 ms.
      const v = VOWEL[l.v], g = l.c && GLIDE[l.c] ? VOWEL[GLIDE[l.c]!] : null;
      const m = g ? Math.min(1, (t - starts[s]!) / 0.06) : 1;
      const F = v.f.map((f, j) => (g ? g.f[j]! + (f - g.f[j]!) * m : f) * V.throat);
      const A = v.a.map((a, j) => (g ? g.a[j]! + (a - g.a[j]!) * m : a));
      k = Math.min(40, Math.floor(7000 / p));
      amps.length = 0;
      for (let h = 1; h <= k; h++) {
        const fh = h * p;
        let a = 0;
        for (let j = 0; j < 3; j++) {
          const bw = (70 + 40 * j) * V.throat;
          a += A[j]! / (1 + ((fh - F[j]!) / bw) ** 2);
        }
        amps.push(a / Math.pow(h, V.tilt));
      }
    }
    let v = 0;
    for (let h = 0; h < k; h++) v += amps[h]! * Math.sin((h + 1) * phase);
    // Loudness: in at the start, a dip between syllables, out at the end.
    const ts = t - starts[s]!, te = total - 0.08 - t;
    let e = Math.min(1, Math.max(0, (ts - onset) / 0.02)) * Math.min(1, Math.max(0, te / 0.07));
    if (s > 0 && !plosive) e *= 0.45 + 0.55 * Math.min(1, ts / 0.05);
    if (l.v === "m") e *= 0.7;
    // Formi's rattle: a soft mechanical flutter in the voice.
    if (V.rattle > 0) e *= 1 - V.rattle * 0.5 * (1 - Math.abs(Math.sin(Math.PI * 46 * t)));
    env[i] = e;
    out[i] = v * e * 0.12 * (1 - 0.35 * V.breath);
  }
  // Air in the voice (Feeni's most): noise through the mouth, following the voice.
  if (V.breath > 0) {
    const air = bandpass(noise(n, seed + 3), sr, () => 1900 * V.throat, 0.7);
    for (let i = 0; i < n; i++) out[i]! += air[i]! * env[i]! * V.breath * 0.25;
  }
  // Consonants: a puff of noise (f, h) or a click (d, t, k).
  line.forEach((l, si) => {
    if (!l.c || GLIDE[l.c]) return;
    const fric = l.c === "f" || l.c === "h";
    const len = Math.round((fric ? 0.07 : 0.014) * sr), at = Math.round((starts[si]! + (fric ? 0 : 0.025)) * sr);
    const nz = bandpass(noise(len, seed + si * 7), sr, () => (l.c === "f" ? 5200 : l.c === "h" ? 1600 : l.c === "k" ? 2600 : 3800), fric ? 1.2 : 2);
    for (let i = 0; i < len && at + i < n; i++) out[at + i]! += nz[i]! * Math.sin((Math.PI * i) / len) * (fric ? 0.35 : 0.8);
  });
  return out;
}

/** A struck bell: a few inharmonic partials, ringing down. */
export function bell(freq: number, dur: number, sr: number, bright = 1): Float32Array {
  const n = Math.round(dur * sr), o = new Float32Array(n);
  const parts: [number, number, number][] = [[1, 1, dur * 0.5], [2.76, 0.35 * bright, dur * 0.18], [5.4, 0.15 * bright, dur * 0.08], [2, 0.2, dur * 0.3]];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = 0;
    for (const [m, a, d] of parts) v += a * Math.exp(-t / d) * Math.sin(TAU * freq * m * t);
    o[i] = v * Math.min(1, t / 0.002) * 0.35;
  }
  return o;
}
/** A plucked string (Karplus-Strong): the groove's soft guitar. Lower `bright` is rounder. */
export function pluck(freq: number, dur: number, sr: number, seed: number, bright = 0.5): Float32Array {
  const n = Math.round(dur * sr), o = new Float32Array(n), len = Math.max(2, Math.round(sr / freq));
  const buf = noise(len, seed);
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i < len; i++) buf[i] = buf[i - 1]! * (1 - bright) + buf[i]! * bright;
  let j = 0;
  for (let i = 0; i < n; i++) {
    const a = buf[j]!, b = buf[(j + 1) % len]!;
    o[i] = a * Math.min(1, i / (0.003 * sr)) * Math.min(1, (n - i) / (0.05 * sr));
    buf[j] = 0.497 * (a + b);
    j = (j + 1) % len;
  }
  return o;
}
/** A kalimba: a round note with a short woody overtone, and a little buzz of the tine. */
export function kalimba(freq: number, dur: number, sr: number, ring = 0.6): Float32Array {
  const n = Math.round(dur * sr), o = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const v = Math.sin(TAU * freq * t) * Math.exp(-t / ring) + 0.18 * Math.sin(TAU * freq * 5.4 * t) * Math.exp(-t / 0.04) + 0.05 * Math.sin(TAU * freq * 2 * t) * Math.exp(-t / (ring * 0.5));
    o[i] = v * Math.min(1, t / 0.003) * Math.min(1, (n - i) / (0.04 * sr));
  }
  return o;
}
/** A warm pad: three slightly detuned voices and an octave, swelling in and out slowly. */
export function pad(freqs: readonly number[], dur: number, sr: number, attack = 0.7, release = 0.9): Float32Array {
  const n = Math.round(dur * sr), o = new Float32Array(n);
  for (const f of freqs)
    for (const [m, g] of [[0.996, 0.33], [1, 0.33], [1.004, 0.33], [2, 0.08]] as const) {
      const w = (TAU * f * m) / sr;
      for (let i = 0; i < n; i++) o[i]! += Math.sin(w * i) * g;
    }
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const a = Math.min(1, t / attack), rel = Math.min(1, (dur - t) / release);
    o[i]! *= (a * a * (3 - 2 * a) * rel * rel * (3 - 2 * rel) * (0.9 + 0.1 * Math.sin(TAU * 0.6 * t))) / freqs.length;
  }
  return o;
}
export function tone(n: number, sr: number, f: (t: number) => number, env: (t: number) => number): Float32Array {
  const o = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    ph += (TAU * f(t)) / sr;
    o[i] = Math.sin(ph) * env(t);
  }
  return o;
}
/** A round bass note. */
export const bassNote = (freq: number, dur: number, sr: number): Float32Array =>
  tone(Math.round(dur * sr), sr, () => freq, (t) => Math.min(1, t / 0.012) * (0.45 + 0.55 * Math.exp(-t / 0.2)) * Math.min(1, (dur - t) / 0.08) * (1 + 0.25 * Math.sin(TAU * freq * 2 * t)));
/** A hollow wooden knock (Formi's hands). */
export const wood = (freq: number, sr: number): Float32Array => {
  const a = tone(Math.round(0.09 * sr), sr, () => freq, (t) => Math.exp(-t / 0.022) * 0.7);
  const b = tone(Math.round(0.09 * sr), sr, () => freq * 2.3, (t) => Math.exp(-t / 0.01) * 0.3);
  return a.map((v, i) => v + b[i]!);
};
/** A small servo whirr: a hum gliding up, with a mechanical flutter. */
export const servo = (dur: number, from: number, to: number, sr: number): Float32Array =>
  tone(Math.round(dur * sr), sr, (t) => from + (to - from) * (t / dur), (t) => Math.sin((Math.PI * t) / dur) * (0.6 + 0.4 * Math.abs(Math.sin(TAU * 31 * t))) * 0.3);

export function add1(o: Float32Array, s: Float32Array, at: number, g = 1): void {
  for (let i = 0; i < s.length && at + i < o.length; i++) if (at + i >= 0) o[at + i]! += s[i]! * g;
}

/** The signature: G C E D, each note [beats, MIDI]; at home it resolves to C. */
export const MOTIF: [number, number][] = [[0, 67], [0.5, 72], [1, 76], [2, 74]];
/**
 * The surprise at the very end: Weemuu sings the signature itself, "wee-muu-wee-muu~", G C E D and
 * home to C, then a small happy giggle. The tune heard all along turns out to be Weemuu saying hello.
 */
const note = (m: number) => midi(m) / VOICES.weemuu.f0;
export const SING: readonly Syl[] = [
  { c: "w", v: "i", d: 0.17, p: note(67) },
  { c: "m", v: "u", d: 0.17, p: note(72) },
  { c: "w", v: "i", d: 0.17, p: note(76) },
  { c: "m", v: "u", d: 0.26, p: note(74) },
  { v: "u", d: 0.6, p: note(72), p2: note(72) * 0.99 },
];
export const GIGGLE: readonly Syl[] = [{ c: "h", v: "i", d: 0.08, p: 2.3, p2: 2.45 }, { c: "h", v: "i", d: 0.11, p: 2.5, p2: 2.2 }];
/** A soft kalimba under the singing, an octave down, on each sung note. */
export function singBed(sr: number): Float32Array {
  const o = new Float32Array(Math.round(2 * sr));
  let at = 0;
  for (const s of SING) {
    add1(o, kalimba(midi(Math.round(12 * Math.log2((s.p * VOICES.weemuu.f0) / 440)) + 69 - 12), s.d + 0.6, sr, 0.5), Math.round(at * sr), 0.5);
    at += s.d;
  }
  return o;
}
export function motif(mood: MotifMood, sr: number): Float32Array {
  const o = new Float32Array(Math.round(4.2 * sr));
  // How each telling feels: tempo (seconds a beat), loudness, octave, bells over it, resolved.
  const how = { sleepy: [0.36, 0.45, -12, false, false], team: [0.2, 0.4, 12, true, false], yes: [0.17, 0.85, 0, true, true] } as const;
  const [beat, g, oct, bells, home] = how[mood];
  const notes: [number, number][] = home ? [...MOTIF, [3.2, 72]] : MOTIF;
  for (const [b, m] of notes) {
    const at = Math.round(b * beat * sr), last = b === notes[notes.length - 1]![0];
    if (mood !== "team") add1(o, kalimba(midi(m + oct), last ? 2.2 : 1, sr, last ? 0.9 : 0.5), at, g);
    if (bells) add1(o, bell(midi(m + oct + 12), last ? 1.6 : 0.9, sr, 0.25), at + Math.round(0.012 * sr), g * (mood === "team" ? 0.9 : 0.35));
  }
  return o;
}

/** Each one's own sound as it arrives. */
export function sting(who: SoundWho, sr: number, seed: number): Float32Array {
  const o = new Float32Array(Math.round(1.4 * sr)), n = (s: number) => Math.round(s * sr);
  if (who === "feeni") {
    // Airy and shimmering: glass notes floating up, on a breath.
    [84, 86, 88, 91, 93].forEach((m, i) => add1(o, bell(midi(m), 0.7, sr, 0.15), n(i * 0.05), 0.35));
    const air = bandpass(noise(n(0.5), seed), sr, (i) => 4000 + i * 0.1, 0.8);
    for (let i = 0; i < air.length; i++) o[i]! += air[i]! * Math.sin((Math.PI * i) / air.length) ** 2 * 0.12;
  } else if (who === "duuni") {
    // Confident and resolving: a fifth that comes home.
    add1(o, kalimba(midi(55), 0.5, sr, 0.3), 0, 0.5);
    add1(o, bassNote(midi(43), 0.3, sr), 0, 0.5);
    add1(o, kalimba(midi(60), 0.9, sr, 0.5), n(0.16), 0.55);
    add1(o, bassNote(midi(36), 0.7, sr), n(0.16), 0.6);
  } else if (who === "formi") {
    // Tactile, mechanical-organic: two knocks and a little servo.
    add1(o, wood(620, sr), 0);
    add1(o, wood(820, sr), n(0.09), 0.8);
    add1(o, servo(0.28, 260, 430, sr), n(0.2));
  } else if (who === "kooti") {
    // Inquisitive, a bit unpredictable: blips that wander and end on a question.
    const r = rng(seed);
    let at = 0;
    for (let i = 0; i < 4; i++) {
      const f0 = 900 + r() * 1100, f1 = i === 3 ? f0 * 1.6 : 700 + r() * 1400, d = i === 3 ? 0.14 : 0.05 + r() * 0.04;
      add1(o, tone(n(d), sr, (t) => f0 + (f1 - f0) * (t / d), (t) => Math.min(1, t / 0.004) * Math.min(1, (d - t) / 0.01) * 0.3), n(at));
      at += d + 0.015;
    }
  }
  return o;
}


/** The soundtrack as a 16-bit stereo WAV file. */
export function wavBytes(s: { l: Float32Array; r: Float32Array }, sr: number): Uint8Array {
  const n = s.l.length, b = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (o: number, x: string) => [...x].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); b.setUint32(4, 36 + n * 4, true); str(8, "WAVE"); str(12, "fmt ");
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, sr, true);
  b.setUint32(28, sr * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); str(36, "data"); b.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    b.setInt16(44 + i * 4, Math.round(Math.max(-1, Math.min(1, s.l[i]!)) * 32767), true);
    b.setInt16(46 + i * 4, Math.round(Math.max(-1, Math.min(1, s.r[i]!)) * 32767), true);
  }
  return new Uint8Array(b.buffer);
}


/** Stereo samples. */
export type Stereo = { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> };

/** What the library plays: one's voice (name, thinking, asking, joy), its own sound, or the signature (one mood, or all four). */
export type ClipSpec = { clip: "voice"; who: SoundWho } | { clip: "sting"; who: SoundWho } | { clip: "motif"; mood?: MotifMood } | { clip: "sing" };

/** A short clip, centred, at a calm level (peak 0.7), for the library's Play. */
export function clip(spec: ClipSpec, sr: number): Stereo {
  const parts: Float32Array[] = [];
  const gap = (s: number) => parts.push(new Float32Array(Math.round(s * sr)));
  if (spec.clip === "voice") {
    const w = spec.who;
    [NAMES[w], HMM[w], ASKS[w], JOY[w]].forEach((line, i) => {
      parts.push(speak(line, w, sr, 7 + i));
      gap(0.35);
    });
  } else if (spec.clip === "sting") parts.push(sting(spec.who, sr, 11));
  else if (spec.clip === "sing") {
    const sung = speak(SING, "weemuu", sr, 5), bed = singBed(sr), both = new Float32Array(Math.max(sung.length, bed.length));
    add1(both, sung, 0);
    add1(both, bed, 0, 0.25);
    parts.push(both);
    gap(0.1);
    parts.push(speak(GIGGLE, "weemuu", sr, 6));
  }
  else
    for (const mood of spec.mood ? [spec.mood] : (["sleepy", "team", "yes"] as const)) {
      parts.push(motif(mood, sr));
      if (!spec.mood) gap(0.1);
    }
  const n = parts.reduce((s, p) => s + p.length, 0), l = new Float32Array(n);
  let at = 0, peak = 0;
  for (const p of parts) {
    l.set(p, at);
    at += p.length;
  }
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(l[i]!));
  const k = peak > 0 ? 0.7 / peak : 1;
  for (let i = 0; i < n; i++) l[i]! *= k;
  return { l, r: l.slice() };
}
