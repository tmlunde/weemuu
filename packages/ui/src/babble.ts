// A Weemuu's words as babble: each sentence in its mood, the weighted words higher and longer, in
// the Weemuu's own voice, on the design's instruments (voices.ts). Not speech: the words only set the syllables' count and
// sounds, so it feels like the sentence without saying it. Pure and seeded: the same reply sounds
// the same every time. Also every Weemuu's voice: the cast's own, anyone else's from its way of
// thinking and its id (like its temperament), or the one the owner picked when hiring it.
import { faceWay, lookFor } from "./face.ts";
import { seeded, type Way } from "./creature/temperament.ts";
import { isSoundWho, SOUND_CAST, type SoundWho, type Voice } from "./sound.ts";
import { CAST_HZ, INSTRUMENTS, sing, type Instrument } from "./voices.ts";

/** A sentence as the server keeps it (@workforce/shared spoken.ts SpokenSentence). */
export interface BabbleLine {
  text: string;
  mood: string;
  stress: readonly string[];
}

/** The most a reply babbles, in seconds: the gist, not the whole reply. */
export const BABBLE_MAX_SECONDS = 3.2;

/** The voice ranges a stored voice is kept inside: still a Weemuu, never a whistle or a growl. */
export const VOICE_RANGE: Record<keyof Voice, [number, number]> = { f0: [150, 440], throat: [1, 1.45], tilt: [0.4, 1], breath: [0, 0.35], rattle: [0, 0.6], chirp: [0, 1] };
/**
 * The cast's voices, set so each is exactly its instrument in the design (voices.ts): pitch, throat
 * (the lowpass: 1 bright, 1.45 dark), tilt (round sine, triangle, or a sawtooth's edge), breath,
 * flutter and chirps.
 */
export const CAST_VOICE: Record<SoundWho, Voice> = {
  weemuu: { f0: 300, throat: 1.291, tilt: 0.7, breath: 0.04, rattle: 0, chirp: 0 },
  feeni: { f0: 390, throat: 1.055, tilt: 0.95, breath: 0.22, rattle: 0, chirp: 0 },
  duuni: { f0: 175, throat: 1.45, tilt: 0.7, breath: 0, rattle: 0, chirp: 0 },
  kooti: { f0: 340, throat: 1, tilt: 0.95, breath: 0, rattle: 0, chirp: 1 },
  formi: { f0: 215, throat: 1.415, tilt: 0.45, breath: 0, rattle: 0.55, chirp: 0 },
};
/** A voice for each way of thinking: an explorer light and lifting, a maker bouncy, a finisher steady, a skeptic low and dry. */
const WAY_VOICE: Record<Way, Voice> = {
  explorer: { f0: 330, throat: 1.12, tilt: 0.9, breath: 0.06, rattle: 0, chirp: 0 },
  maker: { f0: 275, throat: 1.25, tilt: 0.68, breath: 0.03, rattle: 0.15, chirp: 0 },
  finisher: { f0: 225, throat: 1.32, tilt: 0.7, breath: 0, rattle: 0, chirp: 0 },
  skeptic: { f0: 205, throat: 1.38, tilt: 0.5, breath: 0, rattle: 0, chirp: 0 },
};
const WAYS = Object.keys(WAY_VOICE) as Way[];

/** A stored voice, checked and kept in range; null when it isn't one. */
export function voiceOf(v: unknown): Voice | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>, out = {} as Voice;
  for (const k of Object.keys(VOICE_RANGE) as (keyof Voice)[]) {
    const x = o[k];
    if (typeof x !== "number" || !Number.isFinite(x)) return null;
    out[k] = +Math.min(VOICE_RANGE[k][1], Math.max(VOICE_RANGE[k][0], x)).toFixed(3);
  }
  return out;
}

const picked = new Map<string, Voice>();
/** The voices picked for Weemuus (GET /api/shell's team), by agent id: every voice after uses them. */
export function setVoices(voices: Record<string, unknown>): void {
  picked.clear();
  for (const [id, v] of Object.entries(voices)) {
    const ok = voiceOf(v);
    if (ok) picked.set(id, ok);
  }
}
/** One Weemuu's voice changed (its page, or a hire): null gives it back its own. */
export function setVoice(id: string, v: unknown): void {
  const ok = voiceOf(v);
  if (ok) picked.set(id, ok);
  else picked.delete(id);
}

/** A Weemuu's voice: the one picked for it, else the cast member's own, else from its way and id. */
export function voiceFor(o: { name: string; id?: string | undefined; way?: string | null | undefined; voice?: unknown }): Voice {
  const chosen = voiceOf(o.voice) ?? (o.id ? picked.get(o.id) : undefined);
  if (chosen) return chosen;
  const way = o.way ?? faceWay(o.id);
  const key = lookFor({ name: o.name, id: o.id }).key;
  if (isSoundWho(key)) return CAST_VOICE[key];
  const r = seeded(`${o.id ?? o.name}:voice`);
  const w = (WAYS as string[]).includes(way ?? "") ? (way as Way) : WAYS[Math.floor(r() * WAYS.length)]!;
  const b = WAY_VOICE[w], j = (v: number, amt: number) => v * (1 + (r() * 2 - 1) * amt);
  return voiceOf({ ...b, f0: j(b.f0, 0.14), throat: j(b.throat, 0.05), tilt: j(b.tilt, 0.1) })!;
}

/** Voices near one, to pick from when hiring: its own first, then higher, lower, brighter, rounder, chirpier, with a flutter. */
export function voicesNear(v: Voice): { label: string; voice: Voice }[] {
  const k = (p: Partial<Voice>) => voiceOf({ ...v, ...p })!;
  return [
    { label: "Its own", voice: v },
    { label: "Higher", voice: k({ f0: v.f0 * 1.18, throat: v.throat * 1.04 }) },
    { label: "Lower", voice: k({ f0: v.f0 * 0.84, throat: v.throat * 0.96 }) },
    { label: "Brighter", voice: k({ tilt: v.tilt - 0.2 }) },
    { label: "Rounder", voice: k({ tilt: v.tilt + 0.2 }) },
    { label: "Chirpy", voice: k({ chirp: Math.max(0.6, v.chirp), rattle: 0 }) },
    { label: "Flutter", voice: k({ rattle: Math.max(0.4, v.rattle), chirp: 0 }) },
  ];
}

/** A voice as one of the design's instruments (voices.ts): the cast's own exactly, anyone else's near them. */
export function instrumentOf(v: Voice): { I: Instrument; hz: number } {
  for (const k of SOUND_CAST) if (sameVoice(v, CAST_VOICE[k])) return { I: INSTRUMENTS[k], hz: CAST_HZ[k] };
  const chirp = v.chirp >= 0.5 ? 1 : 0, rattle = v.rattle >= 0.1 ? v.rattle : 0, sub = v.f0 < 200 ? 1 : 0, shimmer = v.breath >= 0.15 ? 1 : 0;
  const type = chirp || v.tilt >= 0.85 ? "sine" : v.tilt < 0.55 ? "sawtooth" : "triangle";
  const lp = Math.min(4000, Math.max(750, 4000 - ((v.throat - 1) / 0.45) * 3250));
  const mark = chirp ? "kooti" : rattle >= 0.3 ? "formi" : sub ? "duuni" : shimmer ? "feeni" : "weemuu";
  return { I: { type, lp, breath: Math.min(0.22, v.breath), rattle, chirp, sub, shimmer, mark }, hz: v.f0 };
}
const sameVoice = (a: Voice, b: Voice) => (Object.keys(VOICE_RANGE) as (keyof Voice)[]).every((k) => Math.abs(a[k] - b[k]) < 1e-3);

/** A reply as babble: its sentences in order, each started within about 3 s, then the Weemuu's mark. */
export function babble(lines: readonly BabbleLine[], voice: Voice, sr: number, maxSeconds = BABBLE_MAX_SECONDS, mark = true): Float32Array<ArrayBuffer> {
  const { I, hz } = instrumentOf(voice);
  return sing(lines, I, hz, sr, { maxSeconds, mark, seed: seedOf(lines.map((l) => l.text).join(" ")) });
}

/** A Weemuu saying its name, happy, for the voice picker and when sound is turned on. */
export function sayName(name: string, voice: Voice, sr: number): Float32Array<ArrayBuffer> {
  return babble([{ text: name, mood: "happy", stress: [name] }], voice, sr, 1.4);
}

const seedOf = (s: string): number => {
  let a = 2166136261;
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 16777619);
  return a >>> 0;
};
