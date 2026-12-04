// The design library's Sound section: an item's sound (preview {kind: "sound", clip, who?, mood?}),
// as the shape its card draws and as the panel's Play. Synthesised on the page from the UI kit
// (packages/ui/src/sound.ts) and, for the music, from the commercial's score (promo-sound.ts):
// no audio files. It plays only when Play is pressed, and a new Play stops the last one. The
// samples are made in a worker (library-sound-worker.ts), so even the tune never stalls the page.
import { babble, isSoundWho, soundClip, voiceFor, type SoundClipSpec, type SoundMood, type Stereo } from "@workforce/ui";
import { SPOKEN_MOODS } from "@workforce/shared/spoken";
import { renderSound } from "./promo-sound.ts";

type SoundPreview = { kind: string } & Record<string, unknown>;
const MOODS: readonly SoundMood[] = ["sleepy", "team", "yes"];

/** The clip an item names, or null when its parameters name none (an unknown face, a typo). */
export function clipOf(p: SoundPreview): SoundClipSpec | "music" | { clip: "moods"; who: string } | null {
  const who = typeof p.who === "string" && isSoundWho(p.who) ? p.who : null;
  const mood = typeof p.mood === "string" && (MOODS as readonly string[]).includes(p.mood) ? (p.mood as SoundMood) : undefined;
  if (p.clip === "music") return "music";
  if (p.clip === "moods" && who) return { clip: "moods", who };
  if (p.clip === "sing") return { clip: "sing" };
  if (p.clip === "motif") return mood ? { clip: "motif", mood } : { clip: "motif" };
  if ((p.clip === "voice" || p.clip === "sting") && who) return { clip: p.clip, who };
  return null;
}

/** The item's samples at a rate, or null when it names no sound. */
export function samples(p: SoundPreview, sr: number): Stereo | null {
  const c = clipOf(p);
  if (!c) return null;
  if (c === "music") return renderSound(sr);
  if (c.clip === "moods") return moods(c.who, sr);
  return soundClip(c, sr);
}

/** The same line in each mood, in one Weemuu's voice: how a reply sounds in chat when sound is on. */
const MOOD_LINES: Record<string, string> = { calm: "It runs on the new server.", happy: "The map page works now!", think: "Let me look at that.", ask: "Shall I ship it?", surprised: "Oh, it was already fixed!", grumpy: "The build broke again.", nah: "No, not that one.", oops: "Oops, my mistake.", sleepy: "Time for a little rest.", laugh: "That is so funny." };
function moods(who: string, sr: number): Stereo {
  const l = new Float32Array(babble(SPOKEN_MOODS.map((mood) => ({ text: MOOD_LINES[mood]!, mood, stress: [] })), voiceFor({ name: who }), sr, 60));
  return { l, r: l.slice() };
}

const shapes = new Map<string, number[]>();
/** The sound's shape: `n` bars of its loudness, 0..1, from a quick low-rate render (kept per item). */
export function soundBars(p: SoundPreview, n: number): number[] {
  const key = `${JSON.stringify(p)}:${n}`;
  const known = shapes.get(key);
  if (known) return known;
  const s = samples(p, 6000);
  if (!s) return [];
  const per = Math.max(1, Math.floor(s.l.length / n)), out: number[] = [];
  for (let b = 0; b < n; b++) {
    let sum = 0;
    for (let i = b * per; i < (b + 1) * per && i < s.l.length; i++) sum += s.l[i]! * s.l[i]!;
    out.push(Math.sqrt(sum / per));
  }
  const top = Math.max(...out, 1e-6);
  const bars = out.map((v) => Math.min(1, v / top));
  shapes.set(key, bars);
  return bars;
}

let ctx: AudioContext | null = null;
let playing: AudioBufferSourceNode | null = null;
/** Presses so far: a sound plays only if no press came after its own. */
let pressed = 0;
let asked = 0;
let worker: Worker | null | undefined;
const waiting = new Map<number, (s: Stereo | null) => void>();
/** The samples, from the worker (or here, where a page has no workers). */
function made(p: SoundPreview, rate: number): Promise<Stereo | null> {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL("./library-sound-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (ev: MessageEvent<{ id: number; l: Float32Array<ArrayBuffer> | null; r: Float32Array<ArrayBuffer> | null }>) => {
        const { id, l, r } = ev.data;
        waiting.get(id)?.(l && r ? { l, r } : null);
        waiting.delete(id);
      };
    } catch {
      worker = null;
    }
  }
  if (!worker) return Promise.resolve(samples(p, rate));
  const id = ++asked;
  const w = worker;
  return new Promise((res) => {
    waiting.set(id, res);
    w.postMessage({ id, preview: p, rate });
  });
}

/**
 * Plays the item's sound (after a press: browsers play nothing before one, so the audio starts here,
 * in the press); a new one stops the last, and a press that comes before the last sound was ready wins.
 */
export function playSound(p: SoundPreview): boolean {
  if (!clipOf(p)) return false;
  ctx ??= new AudioContext();
  const audio = ctx;
  playing?.stop();
  playing = null;
  const mine = ++pressed;
  void made(p, audio.sampleRate).then((s) => {
    if (!s || mine !== pressed) return;
    start(audio, s);
  });
  return true;
}

function start(audio: AudioContext, s: Stereo): void {
  const buf = audio.createBuffer(2, s.l.length, audio.sampleRate);
  buf.copyToChannel(s.l, 0);
  buf.copyToChannel(s.r, 1);
  const src = audio.createBufferSource();
  src.buffer = buf;
  src.connect(audio.destination);
  src.start();
  playing = src;
}
