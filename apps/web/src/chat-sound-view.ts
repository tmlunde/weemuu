// Sound in chat, the decisions (pure, no DOM, no audio): whether it is on, which of a reply's
// sentences are still to be said as they stream in, and whether a reply that arrived whole is
// said. chat-sound.ts plays them. Off by default, per device; a reply is said once, at most about
// 3 s of it, and nothing from before the thread was opened.
import { spoken, spokenSentences, type SpokenSentence } from "@workforce/shared/spoken";

export const SOUND_KEY = "weemuu.sound";
/** On only when this device turned it on. */
export const soundOn = (stored: string | null): boolean => stored === "on";
export const soundStored = (on: boolean): string => (on ? "on" : "off");
/** The switch's words: what pressing it does, and what it is now. */
export const soundLabel = (on: boolean): string => (on ? "Sound on: Weemuus babble their replies. Turn off" : "Sound off. Turn on to hear Weemuus babble their replies");

/** The most of one reply that is said, in seconds (the UI kit's BABBLE_MAX_SECONDS). */
export const REPLY_SECONDS = 3.2;

/** One reply as it streams: how many of its sentences are said, and how many seconds are left. */
export interface ReplySaid {
  key: string;
  said: number;
  left: number;
}

/**
 * The live reply's sentences still to say: the finished ones after those said, while time is
 * left. A new reply (another key) starts again. `cost` is a sentence's length in seconds.
 */
export function nextToSay(prev: ReplySaid | null, key: string, sentences: unknown, cost: (s: SpokenSentence) => number): { say: SpokenSentence[]; now: ReplySaid } {
  const all = spokenSentences(sentences);
  const r = prev && prev.key === key ? { ...prev } : { key, said: 0, left: REPLY_SECONDS };
  const say: SpokenSentence[] = [];
  for (const s of all.slice(r.said)) {
    r.said++;
    if (r.left <= 0.3) continue;
    say.push(s);
    r.left -= cost(s);
  }
  return { say, now: r };
}

/** A reply's sentences as said: what the server kept, else read from its words (no tags: ? asks, ! is happy). */
export function sentencesOf(m: { text: string; voice?: unknown }): SpokenSentence[] {
  const kept = spokenSentences(m.voice);
  return kept.length ? kept : spoken(m.text).sentences;
}

/**
 * Whether a message that just came into the thread is said: a Weemuu's words (a reply, not a
 * stop, a note or a pass), new since the thread was opened, and not already said as it streamed.
 */
export function saysArrived(m: { author: string; kind: string; agent: { id: string } | null }, o: { fresh: boolean; streamedBy: string | null }): boolean {
  if (!o.fresh || m.author !== "agent" || !m.agent || m.kind !== "text") return false;
  return o.streamedBy !== m.agent.id;
}
