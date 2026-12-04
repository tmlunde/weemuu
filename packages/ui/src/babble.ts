// A Weemuu's words as babble: each sentence in its mood, the weighted words higher and longer, in
// the Weemuu's own voice (sound.ts speak). Not speech: the words only set the syllables' count and
// sounds, so it feels like the sentence without saying it. Pure and seeded: the same reply sounds
// the same every time. Also every Weemuu's voice: the cast's own, anyone else's from its way of
// thinking and its id (like its temperament), or the one the owner picked when hiring it.
import { faceWay, lookFor } from "./face.ts";
import { seeded, type Way } from "./creature/temperament.ts";
import { GIGGLE, VOICES, isSoundWho, speak, type Syl, type Voice } from "./sound.ts";

/** A sentence as the server keeps it (@workforce/shared spoken.ts SpokenSentence). */
export interface BabbleLine {
  text: string;
  mood: string;
  stress: readonly string[];
}

/** The most a reply babbles, in seconds: the gist, not the whole reply. */
export const BABBLE_MAX_SECONDS = 3.2;
const SYL_MAX = 11;

/** The voice ranges a stored voice is kept inside: still a Weemuu, never a whistle or a growl. */
export const VOICE_RANGE: Record<keyof Voice, [number, number]> = { f0: [150, 440], throat: [1, 1.45], tilt: [0.4, 1], breath: [0, 0.35], rattle: [0, 0.6], chirp: [0, 1] };
/** A voice for each way of thinking: an explorer light and lifting, a maker bouncy, a finisher steady, a skeptic low and dry. */
const WAY_VOICE: Record<Way, Voice> = {
  explorer: { f0: 330, throat: 1.3, tilt: 0.6, breath: 0.04, rattle: 0, chirp: 0.35 },
  maker: { f0: 275, throat: 1.25, tilt: 0.65, breath: 0.02, rattle: 0.15, chirp: 0.15 },
  finisher: { f0: 225, throat: 1.15, tilt: 0.8, breath: 0.02, rattle: 0, chirp: 0 },
  skeptic: { f0: 200, throat: 1.1, tilt: 0.9, breath: 0, rattle: 0, chirp: 0 },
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
  if (isSoundWho(key)) return VOICES[key];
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

type Vowel = Syl["v"];
type Onset = NonNullable<Syl["c"]>;
const VOWELS: Record<string, Vowel> = { a: "a", e: "e", i: "i", y: "i", o: "o", u: "u", æ: "a", ä: "a", ø: "o", ö: "o", å: "o", é: "e", ü: "u" };
const ONSETS: Record<string, Onset> = { w: "w", v: "w", y: "y", j: "y", m: "m", n: "n", l: "n", d: "d", b: "d", t: "t", p: "t", k: "k", c: "k", g: "k", q: "k", x: "k", f: "f", s: "f", z: "f", h: "h", r: "h" };

/** Vowel pairs that sound as one: "ee" an i, "oo" a u. */
const PAIRS: Record<string, Vowel> = { ee: "i", ea: "i", ie: "i", oo: "u", ou: "u", ue: "u", ai: "e", ay: "e", ei: "e", au: "o", oa: "o" };

/** A word's syllables: one per run of vowels, each with the consonant before it. */
export function syllablesOf(word: string): { c?: Onset; v: Vowel }[] {
  const w = word.toLowerCase().normalize("NFC");
  const out: { c?: Onset; v: Vowel }[] = [];
  let onset: Onset | undefined, run = "";
  const close = () => {
    if (!run) return;
    const v = PAIRS[run.slice(0, 2)] ?? VOWELS[run[0]!]!;
    out.push(onset ? { c: onset, v } : { v });
    onset = undefined;
    run = "";
  };
  for (const ch of w) {
    if (VOWELS[ch]) run += ch;
    else {
      close();
      onset ??= ONSETS[ch];
    }
  }
  close();
  // "hmm", "nth": a hum.
  if (!out.length && /\p{L}/u.test(w)) out.push(onset ? { c: onset, v: "m" } : { v: "m" });
  return out;
}

/** How a mood shapes a sentence: its pitch from start to end, how fast, and what it ends on. */
const SHAPE: Record<string, { from: number; to: number; pace: number; bounce: number; end?: number }> = {
  calm: { from: 1.05, to: 0.9, pace: 1, bounce: 0.03 },
  happy: { from: 1.15, to: 1.3, pace: 0.9, bounce: 0.12, end: 1.45 },
  think: { from: 0.88, to: 0.84, pace: 1.25, bounce: 0.02 },
  ask: { from: 1, to: 1.08, pace: 1, bounce: 0.04, end: 1.5 },
  surprised: { from: 1.45, to: 1.25, pace: 0.9, bounce: 0.08, end: 1.7 },
  grumpy: { from: 0.74, to: 0.6, pace: 0.85, bounce: 0.02 },
  nah: { from: 1.15, to: 0.82, pace: 1, bounce: 0.03 },
  oops: { from: 1.3, to: 0.8, pace: 0.9, bounce: 0.04 },
  sleepy: { from: 0.85, to: 0.62, pace: 1.45, bounce: 0.01 },
  laugh: { from: 1.3, to: 1.15, pace: 0.85, bounce: 0.1 },
};

/** One sentence as syllables: its words' sounds, shaped by its mood, the weighted words lifted. */
export function lineOf(s: BabbleLine): Syl[] {
  const shape = SHAPE[s.mood] ?? SHAPE.calm!;
  const stressed = new Set(s.stress.map((w) => w.toLowerCase()));
  const words = (s.text.match(/[\p{L}']+/gu) ?? []).map((w) => ({ w, syl: syllablesOf(w), hit: stressed.has(w.toLowerCase()) }));
  // None marked: the longest word carries it.
  if (!stressed.size && words.length) words.reduce((a, b) => (b.w.length > a.w.length ? b : a)).hit = true;
  let syl = words.flatMap((x) => x.syl.map((y, i) => ({ ...y, hit: x.hit, last: i === x.syl.length - 1 })));
  // A long sentence keeps its start, its weighted words and its end: the gist.
  if (syl.length > SYL_MAX) {
    const keep = new Set<number>([0, 1, 2, 3, syl.length - 3, syl.length - 2, syl.length - 1]);
    syl.forEach((x, i) => x.hit && keep.size < SYL_MAX && keep.add(i));
    syl = syl.filter((_, i) => keep.has(i));
  }
  const line: Syl[] = [];
  if (s.mood === "think") line.push({ c: "h", v: "m", d: 0.32, p: shape.from * 0.95, p2: shape.from });
  syl.forEach((x, i) => {
    const u = syl.length > 1 ? i / (syl.length - 1) : 0;
    let p = shape.from + (shape.to - shape.from) * u + (i % 2 ? -shape.bounce : shape.bounce);
    let d = (x.last ? 0.13 : 0.1) * shape.pace;
    if (x.hit) {
      p *= 1.14;
      d *= 1.45;
    }
    const end = i === syl.length - 1;
    line.push({ ...(x.c ? { c: x.c } : {}), v: x.v, d: end ? d * 1.5 : d, p, ...(end && shape.end ? { p2: shape.end } : end ? { p2: p * 0.94 } : {}) });
  });
  if (s.mood === "laugh" || s.mood === "oops") line.push(...GIGGLE.map((g) => ({ ...g, p: g.p * 0.55, p2: (g.p2 ?? g.p) * 0.55 })));
  return line;
}

/** A reply as babble: its sentences in order until about 3 s, a question at the end always kept. */
export function babble(lines: readonly BabbleLine[], voice: Voice, sr: number, maxSeconds = BABBLE_MAX_SECONDS): Float32Array {
  const said = lines.filter((l) => /\p{L}/u.test(l.text));
  if (!said.length) return new Float32Array(0);
  const last = said[said.length - 1]!;
  const picks: Syl[][] = [];
  let total = 0;
  const len = (l: Syl[]) => l.reduce((s, x) => s + x.d, 0) + 0.2;
  const ending = last.mood === "ask" && said.length > 1 ? lineOf(last) : null;
  const room = maxSeconds - (ending ? len(ending) : 0);
  for (const l of ending ? said.slice(0, -1) : said) {
    const line = lineOf(l);
    if (picks.length && total + len(line) > room) break;
    picks.push(line);
    total += len(line);
    if (total >= room) break;
  }
  if (ending) picks.push(ending);
  const parts = picks.map((l, i) => speak(l, voice, sr, seedOf(said[i]?.text ?? "") + i));
  const gap = Math.round(0.2 * sr);
  const n = Math.min(Math.round((maxSeconds + 0.6) * sr), parts.reduce((s, p) => s + p.length + gap, 0));
  const out = new Float32Array(n);
  let at = 0, peak = 0;
  for (const p of parts) {
    for (let i = 0; i < p.length && at + i < n; i++) out[at + i] = p[i]!;
    at += p.length + gap;
  }
  // Fade the end if it was cut, and bring it to a calm level (peak 0.6).
  const fade = Math.round(0.08 * sr);
  for (let i = 0; i < fade && i < n; i++) out[n - 1 - i]! *= i / fade;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) for (let i = 0; i < n; i++) out[i]! *= 0.6 / peak;
  return out;
}

/** A Weemuu saying its name, for the voice picker. */
export function sayName(name: string, voice: Voice, sr: number): Float32Array {
  return babble([{ text: name, mood: "happy", stress: [name] }], voice, sr, 1.4);
}

const seedOf = (s: string): number => {
  let a = 2166136261;
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 16777619);
  return a >>> 0;
};
