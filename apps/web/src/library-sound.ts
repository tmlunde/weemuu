// The design library's Sound section: an item's sound (preview {kind: "sound", clip, who?, mood?}),
// as the shape its card draws and as the panel's Play. Synthesised on the page from the UI kit
// (packages/ui/src/sound.ts) and, for the music, from the commercial's score (promo-sound.ts):
// no audio files. It plays only when Play is pressed, and a new Play stops the last one.
import { isSoundWho, soundClip, type SoundClipSpec, type SoundMood, type Stereo } from "@workforce/ui";
import { renderSound } from "./promo-sound.ts";

type SoundPreview = { kind: string } & Record<string, unknown>;
const MOODS: readonly SoundMood[] = ["sleepy", "team", "yes"];

/** The clip an item names, or null when its parameters name none (an unknown face, a typo). */
export function clipOf(p: SoundPreview): SoundClipSpec | "music" | null {
  const who = typeof p.who === "string" && isSoundWho(p.who) ? p.who : null;
  const mood = typeof p.mood === "string" && (MOODS as readonly string[]).includes(p.mood) ? (p.mood as SoundMood) : undefined;
  if (p.clip === "music") return "music";
  if (p.clip === "sing") return { clip: "sing" };
  if (p.clip === "motif") return mood ? { clip: "motif", mood } : { clip: "motif" };
  if ((p.clip === "voice" || p.clip === "sting") && who) return { clip: p.clip, who };
  return null;
}

function samples(p: SoundPreview, sr: number): Stereo | null {
  const c = clipOf(p);
  if (!c) return null;
  return c === "music" ? renderSound(sr) : soundClip(c, sr);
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
/** Plays the item's sound (after a press: browsers play nothing before one); a new one stops the last. */
export function playSound(p: SoundPreview): boolean {
  ctx ??= new AudioContext();
  const s = samples(p, ctx.sampleRate);
  if (!s) return false;
  playing?.stop();
  const buf = ctx.createBuffer(2, s.l.length, ctx.sampleRate);
  buf.copyToChannel(s.l, 0);
  buf.copyToChannel(s.r, 1);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  playing = src;
  return true;
}
