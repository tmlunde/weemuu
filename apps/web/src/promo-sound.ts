// The commercial's sound (promo.html, `pnpm promo`): when each voice and sound plays, and the tune,
// all from the same timeline as the pictures (promo-view.ts), so a cue moved there moves its sound
// too. The voices, each one's own sound, the signature and the instruments are the UI kit's
// (packages/ui/src/sound.ts: the identities and the direction are written there).
//
// The music moves with the story: a hushed night, the groove growing as the team arrives, busy
// while they work, tender while they ask (a borrowed minor), joy and home at yes: the one ending. Then, under the logo,
// a surprise: Weemuu sings the signature itself, and giggles.
import { sound, type SoundMood, type SoundSyl } from "@workforce/ui";
import { ACTORS, ASK, CUES, END, PROMO_SECONDS, STEP_AT, type CastId } from "./promo-view.ts";

const { add1, ASKS, bandpass, bassNote, bell, GIGGLE, HMM, JOY, kalimba, midi, motif, NAMES, noise, pad, pluck, rng, servo, SING, singBed, SNORE, speak, sting, TAU, tone, WAKE, wavBytes, wood, YAWN } = sound;
export { wavBytes };

export type SoundKind = "voice" | "sting" | "motif" | "singbed" | "pop" | "whoosh" | "type" | "page" | "chime" | "tap" | "boing" | "sparkle" | "scratch" | "blip" | "flick" | "tick";
export interface SoundEvent {
  at: number;
  kind: SoundKind;
  who?: CastId;
  /** Left −1 to right 1: where the face stands. */
  pan: number;
  dur?: number;
  line?: readonly SoundSyl[];
  mood?: SoundMood;
  gain?: number;
}

const panOf = (id: CastId): number => (ACTORS.find((a) => a.id === id)!.slot - 2) * 0.32;
const voice = (at: number, who: CastId, line: readonly SoundSyl[], gain = 1): SoundEvent => ({ at, kind: "voice", who, pan: panOf(who), line, gain });

/** When each face's state ends (its next state cue), for the sounds that last a state: typing. */
function stateEnd(who: CastId, at: number): number {
  return CUES.find((c) => c.who === who && c.state && c.at > at)?.at ?? PROMO_SECONDS;
}

/** When the last of the team has arrived. */
const TEAM_WHOLE = Math.max(...ACTORS.map((a) => a.popAt)) + 0.5;
/** When Weemuu sings, once the logo is in. */
const SING_AT = END.at + 0.55;

/** Every sound in the film, from the timeline. */
export function soundEvents(): SoundEvent[] {
  const out: SoundEvent[] = [
    // Night: the brand Weemuu snores, wakes, hums its four notes sleepily, and the day breathes in.
    voice(0.05, "weemuu", SNORE, 0.5),
    voice(0.95, "weemuu", WAKE, 0.8),
    { at: 1.25, kind: "motif", pan: -0.05, mood: "sleepy" },
    { at: 1.6, kind: "whoosh", pan: 0, dur: 0.9, gain: 0.5 },
  ];
  // The team pops in: a soft pop, its own sound, its name.
  for (const a of ACTORS)
    if (a.popAt > 0) out.push({ at: a.popAt, kind: "pop", pan: panOf(a.id) }, { at: a.popAt + 0.02, kind: "sting", who: a.id, pan: panOf(a.id) }, voice(a.popAt + 0.14, a.id, NAMES[a.id]));
  out.push({ at: TEAM_WHOLE, kind: "motif", pan: 0.1, mood: "team" });
  for (const c of CUES) {
    if (c.who === "all") continue;
    const pan = panOf(c.who);
    if (c.gesture === "stretch" || c.gesture === "yawn") out.push(voice(c.at + 0.1, c.who, YAWN, c.gesture === "yawn" ? 0.55 : 0.85));
    if (c.gesture === "scratch") out.push({ at: c.at + 0.25, kind: "scratch", pan, dur: 0.55 });
    if (c.gesture === "double-take") out.push({ at: c.at + 0.05, kind: "blip", pan });
    if (c.gesture === "flick") out.push({ at: c.at + 0.05, kind: "flick", pan });
    if (c.gesture === "sway") out.push({ at: c.at, kind: "sparkle", pan, dur: 0.5, gain: 0.3 });
    if (c.state === "think") out.push(voice(c.at + 0.15, c.who, HMM[c.who], 0.7));
    if (c.state === "write") out.push({ at: c.at + 0.1, kind: "type", who: c.who, pan, dur: stateEnd(c.who, c.at) - c.at - 0.25, gain: 0.5 });
    if (c.state === "read") for (let t = c.at + 0.3; t < stateEnd(c.who, c.at) - 0.3; t += 1.2) out.push({ at: t, kind: "page", pan, gain: 0.55 });
    if (c.state === "needs") out.push(voice(c.at + 0.25, c.who, ASKS[c.who], 0.7));
    if (c.state === "happy") out.push(voice(c.at + 0.05, c.who, JOY[c.who], 0.85), { at: c.at, kind: "boing", pan, gain: 0.3 });
  }
  STEP_AT.forEach((at, i) => i < STEP_AT.length - 1 && out.push({ at, kind: "tick", pan: 0, gain: 0.45 }));
  out.push(
    { at: ASK.in + 0.05, kind: "chime", pan: 0 },
    { at: ASK.press, kind: "tap", pan: 0 },
    { at: ASK.press + 0.1, kind: "motif", pan: 0, mood: "yes" },
    { at: ASK.press + 0.2, kind: "sparkle", pan: 0, dur: 0.9, gain: 0.7 },
    // The surprise: Weemuu sings its signature, a kalimba softly under it, and giggles.
    voice(SING_AT, "weemuu", SING, 1),
    { at: SING_AT, kind: "singbed", pan: 0 },
    voice(SING_AT + SING.reduce((t, s) => t + s.d, 0) + 0.15, "weemuu", GIGGLE, 0.55),
  );
  return out.sort((a, b) => a.at - b.at);
}

// ---- synthesis ----

/** One sound's samples. */
function effect(e: SoundEvent, sr: number, seed: number): Float32Array {
  const n = (s: number) => Math.round(s * sr);
  switch (e.kind) {
    case "voice":
      return speak(e.line!, e.who!, sr, seed);
    case "sting":
      return sting(e.who!, sr, seed);
    case "singbed":
      return singBed(sr);
    case "motif":
      return motif(e.mood ?? "yes", sr);
    case "pop":
      // A soft mouth pop, rounder than a beep.
      return tone(n(0.16), sr, (t) => 220 + 520 * (1 - Math.exp(-t / 0.03)), (t) => Math.min(1, t / 0.006) * Math.exp(-t / 0.05) * 0.6);
    case "boing":
      return tone(n(0.5), sr, (t) => 200 * (1 + 0.3 * t) * (1 + 0.25 * Math.sin(TAU * 11 * t) * Math.exp(-t * 6)), (t) => Math.min(1, t / 0.006) * Math.exp(-t / 0.16) * 0.5);
    case "blip":
      // A double-take: two little rising whistles.
      return tone(n(0.32), sr, (t) => (t < 0.12 ? 600 + 4000 * t : 650 + 5000 * (t - 0.16)), (t) => (t < 0.12 || t > 0.16 ? 0.3 : 0) * Math.min(1, (0.32 - t) / 0.03) * Math.min(1, t / 0.005));
    case "tick":
      return wood(1500, sr).map((v) => v * 0.5);
    case "tap":
      return tone(n(0.12), sr, (t) => 150 - 300 * t, (t) => Math.min(1, t / 0.002) * Math.exp(-t / 0.03) * 0.7);
    case "chime": {
      // The ask arrives: two soft kalimba notes, a question (an open fifth up).
      const o = new Float32Array(n(1.6));
      add1(o, kalimba(midi(79), 1.2, sr, 0.5), 0, 0.6);
      add1(o, kalimba(midi(86), 1.4, sr, 0.6), n(0.16), 0.55);
      return o;
    }
    case "sparkle": {
      const d = e.dur ?? 0.8, o = new Float32Array(n(d + 0.3)), r = rng(seed);
      const PENTA = [84, 86, 88, 91, 93, 96];
      for (let i = 0; i < Math.round(d * 12); i++) add1(o, bell(midi(PENTA[Math.floor(r() * PENTA.length)]!), 0.3, sr, 0.2), n(r() * d), 0.2 + r() * 0.15);
      return o;
    }
    case "whoosh": {
      // Daybreak: a long soft breath in.
      const d = e.dur ?? 0.6, len = n(d);
      const o = bandpass(noise(len, seed), sr, (i) => 250 * Math.pow(8, i / len), 0.9);
      for (let i = 0; i < len; i++) o[i]! *= Math.sin((Math.PI * i) / len) ** 2 * 0.7;
      return o;
    }
    case "page": {
      const len = n(0.3);
      const o = bandpass(noise(len, seed), sr, (i) => 1500 + 1500 * (i / len), 0.8);
      for (let i = 0; i < len; i++) o[i]! *= Math.sin((Math.PI * i) / len) ** 3 * 0.55;
      return o;
    }
    case "scratch": {
      const d = e.dur ?? 0.5, len = n(d);
      const o = bandpass(noise(len, seed), sr, () => 2800, 1.5);
      for (let i = 0; i < len; i++) o[i]! *= (0.5 + 0.5 * Math.sin((TAU * 16 * i) / sr)) * Math.sin((Math.PI * i) / len) * 0.45;
      return o;
    }
    case "flick": {
      const len = n(0.09);
      const o = bandpass(noise(len, seed), sr, (i) => 5000 - 3000 * (i / len), 2);
      for (let i = 0; i < len; i++) o[i]! *= Math.exp(-i / sr / 0.025) * 0.7;
      return o;
    }
    case "type": {
      // Work, each its way: Feeni's light, airy taps; Formi's wooden clicks with a servo now and then.
      const d = Math.max(0, e.dur ?? 1), o = new Float32Array(n(d + 0.4)), r = rng(seed);
      const formi = e.who === "formi";
      let next = 0.6;
      for (let t = 0; t < d; t += 0.08 + r() * 0.09 + (r() < 0.08 ? 0.35 : 0)) {
        if (formi) add1(o, wood(1100 + r() * 500, sr), n(t), 0.35 + r() * 0.25);
        else add1(o, bandpass(noise(n(0.01), seed + Math.round(t * 1000)), sr, () => 4200 + r() * 1500, 2.5), n(t), 0.35 + r() * 0.35);
        if (formi && t > next) {
          add1(o, servo(0.22, 300 + r() * 80, 420 + r() * 120, sr), n(t + 0.05), 0.45);
          next = t + 1 + r();
        }
      }
      return o;
    }
  }
}

/** How loud each kind sits in the mix. */
const LEVEL: Record<SoundKind, number> = { voice: 1, sting: 0.5, motif: 0.6, singbed: 0.14, pop: 0.22, whoosh: 0.25, type: 0.3, page: 0.3, chime: 0.45, tap: 0.5, boing: 0.45, sparkle: 0.3, scratch: 0.25, blip: 0.35, flick: 0.3, tick: 0.3 };

type Chord = { root: number; tones: readonly number[] };
// Soft jazz colours: sevenths and ninths. While they ask, a borrowed minor (F minor 6): tender.
const CHORD = {
  night: { root: 33, tones: [57, 59, 60, 64] },
  Cmaj7: { root: 36, tones: [64, 67, 71] },
  Am9: { root: 33, tones: [60, 64, 67, 71] },
  Fmaj7: { root: 29, tones: [57, 60, 64] },
  G9sus: { root: 31, tones: [57, 62, 65] },
  Fm6: { root: 29, tones: [56, 60, 62] },
  Cmaj9: { root: 36, tones: [64, 67, 71, 74] },
} as const satisfies Record<string, Chord>;
/** The groove's grid: from daybreak, half a second a beat. */
const DAY = 2;
const BEAT = 0.5;
/** The harmony through the film; neighbours overlap a little, so each mood melts into the next. */
function chordSegments(): { from: number; to: number; ch: Chord; pad: number }[] {
  return [
    { from: 0, to: DAY, ch: CHORD.night, pad: 0.05 },
    { from: DAY, to: 4, ch: CHORD.Cmaj7, pad: 0.02 },
    { from: 4, to: 6, ch: CHORD.Am9, pad: 0.022 },
    { from: 6, to: 8, ch: CHORD.Fmaj7, pad: 0.022 },
    { from: 8, to: ASK.in, ch: CHORD.G9sus, pad: 0.026 },
    { from: ASK.in, to: ASK.press + 0.1, ch: CHORD.Fm6, pad: 0.06 },
    { from: ASK.press + 0.1, to: PROMO_SECONDS, ch: CHORD.Cmaj9, pad: 0.04 },
  ];
}
/** How loud the groove is: it grows as the team arrives, melts away while they ask, back with joy, out for the logo. */
function grooveLevel(t: number): number {
  const ramp = (a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  const smooth = (x: number) => x * x * (3 - 2 * x);
  const teamIn = smooth(ramp(DAY + 0.2, TEAM_WHOLE));
  const askOut = 1 - smooth(ramp(ASK.in - 0.3, ASK.in + 0.5));
  const yesIn = smooth(ramp(ASK.press + 0.05, ASK.press + 0.25));
  const endOut = 1 - smooth(ramp(END.at + 0.1, END.at + 0.9));
  return t < ASK.press ? 0.25 + 0.75 * teamIn * askOut - 0.25 * (1 - askOut) : 1.1 * yesIn * endOut;
}

/** The tune: the groove, the bass, the pad under it all and the heartbeat while they ask. */
function music(l: Float32Array, r: Float32Array, sr: number): void {
  const put = (s: Float32Array, at: number, g: number, pan: number) => {
    const a = Math.round(at * sr), gl = Math.cos(((pan + 1) * Math.PI) / 4) * g, gr = Math.sin(((pan + 1) * Math.PI) / 4) * g;
    for (let i = 0; i < s.length && a + i < l.length; i++) {
      l[a + i]! += s[i]! * gl;
      r[a + i]! += s[i]! * gr;
    }
  };
  const segs = chordSegments();
  const chordAt = (t: number): Chord => segs.find((s) => t >= s.from && t < s.to)?.ch ?? CHORD.Cmaj9;
  const duuniIn = ACTORS.find((a) => a.id === "duuni")!.popAt;
  let seed = 100;
  // The pad, under everything, each chord melting into the next.
  for (const s of segs) put(pad(s.ch.tones.map(midi), s.to - s.from + 0.9, sr, s.from === 0 ? 1.2 : 0.7, 0.9), Math.max(0, s.from - 0.35), s.pad, -0.25);
  // The groove: soft plucks (a lilting swing) and the bass, on the beat grid.
  const ARP = [0, 1, 2, 3, 1, 2, 0, 3];
  for (let k = 0; ; k++) {
    const t = DAY + k * (BEAT / 2);
    if (t >= PROMO_SECONDS) break;
    const g = grooveLevel(t);
    if (g <= 0.01) continue;
    const ch = chordAt(t), notes = [...ch.tones, ch.tones[0]! + 12];
    const swing = k % 2 ? 0.035 : 0;
    put(pluck(midi(notes[ARP[k % 8]! % notes.length]!), 0.7, sr, seed++, 0.4), t + swing, 0.13 * g * (k % 2 ? 0.7 : 1), k % 2 ? 0.3 : -0.3);
    // Weemuu's pulse: the bass, once Duuni (who resolves) has come.
    if (k % 4 === 0 && t >= duuniIn) put(bassNote(midi(ch.root + 12), 0.9, sr), t, 0.17 * Math.min(1, g), 0);
  }
  // While they ask: a heartbeat, softly.
  for (let t = ASK.in + 0.3; t < ASK.press - 0.2; t += 1) {
    put(bassNote(midi(CHORD.Fm6.root + 12), 0.35, sr), t, 0.1, 0);
    put(bassNote(midi(CHORD.Fm6.root + 12), 0.3, sr), t + 0.22, 0.06, 0);
  }
  // Yes: a soft strum, home.
  CHORD.Cmaj9.tones.forEach((m, i) => put(pluck(midi(m - 12), 1.4, sr, seed++, 0.45), ASK.press + 0.1 + i * 0.03, 0.12, (i - 1.5) * 0.15));
}

/** The whole soundtrack, stereo, `PROMO_SECONDS` long, peaks under 1; without the tune when your own music goes under it, or the tune alone (`events: false`). */
export function renderSound(sr: number, o: { tune?: boolean; events?: boolean } = {}): { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> } {
  const n = Math.round(PROMO_SECONDS * sr), l = new Float32Array(n), r = new Float32Array(n);
  if (o.tune !== false) music(l, r, sr);
  (o.events === false ? [] : soundEvents()).forEach((e, i) => {
    const s = effect(e, sr, 1000 + i * 31);
    const g = LEVEL[e.kind] * (e.gain ?? 1), at = Math.round(e.at * sr);
    const gl = Math.cos(((e.pan + 1) * Math.PI) / 4) * g * Math.SQRT2, gr = Math.sin(((e.pan + 1) * Math.PI) / 4) * g * Math.SQRT2;
    for (let j = 0; j < s.length && at + j < n; j++) {
      l[at + j]! += s[j]! * gl;
      r[at + j]! += s[j]! * gr;
    }
  });
  // A gentle limiter, then the level: a calm average (about −15 LUFS, peaks near −4 dB:
  // the library's "Level and manners"), never past 0.9, and out at the end.
  let peak = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    l[i] = Math.tanh(l[i]! * 1.3);
    r[i] = Math.tanh(r[i]! * 1.3);
    peak = Math.max(peak, Math.abs(l[i]!), Math.abs(r[i]!));
    sum += l[i]! * l[i]! + r[i]! * r[i]!;
  }
  const rms = Math.sqrt(sum / (2 * n));
  const k = peak > 0 ? Math.min(0.9 / peak, 0.12 / rms) : 1, fade = Math.round(0.6 * sr);
  for (let i = 0; i < n; i++) {
    const f = Math.min(1, (n - i) / fade);
    l[i]! *= k * f;
    r[i]! *= k * f;
  }
  return { l, r };
}

