// How a Weemuu says its words: a mood for each sentence and the words that carry the weight, written
// by the Weemuu itself in its reply as small tags the owner never sees, and played as babble in its
// own voice when the owner turns sound on in a chat. Pure: the server strips the tags before a reply
// is stored or shown live, and keeps what they said; the page plays it.
//
//   ⟪happy⟫The map page ⟪^works⟫ now. ⟪ask⟫Shall I ⟪^ship⟫ it?
//
// A sentence with no mood keeps the one before it; a reply with none gets one from its punctuation
// (? asks, ! is happy, else calm). A tag it is still writing is held back, never shown half done.

/** The moods a sentence can have (the design library's Moods, and calm for a plain statement). */
export const SPOKEN_MOODS = ["calm", "happy", "think", "ask", "surprised", "grumpy", "nah", "oops", "sleepy", "laugh"] as const;
export type SpokenMood = (typeof SPOKEN_MOODS)[number];
export const isSpokenMood = (v: unknown): v is SpokenMood => (SPOKEN_MOODS as readonly unknown[]).includes(v);

/** One sentence as it is said: its words (as shown), its mood, and the words that carry the weight. */
export interface SpokenSentence {
  text: string;
  mood: SpokenMood;
  stress: string[];
}

/** At most this many sentences are kept with a reply, each cut to this length: babble is short. */
export const SPOKEN_MAX = 40;
const SENTENCE_MAX = 300;

/** The rule the chat instructions give the Weemuu (chat-reply.ts). */
export const SPOKEN_RULE =
  "Your words may be played as babble in your own voice. Start each sentence with its mood in a tag, one of ⟪calm⟫ ⟪happy⟫ ⟪think⟫ ⟪ask⟫ ⟪surprised⟫ ⟪grumpy⟫ ⟪nah⟫ ⟪oops⟫ ⟪sleepy⟫ ⟪laugh⟫, and wrap the one or two words that carry the sentence's weight as ⟪^word⟫, like: ⟪happy⟫The map page ⟪^works⟫ now. ⟪ask⟫Shall I ⟪^ship⟫ it? The owner never sees the tags. None inside code.";

const TAG = /⟪(\^?)([^⟪⟫\n]{0,40})⟫/g;

/**
 * The reply as shown (tags taken out) and its sentences as said. `live`: the text is still being
 * written, so a tag it has begun is held back and its last, unfinished sentence isn't said yet.
 */
export function spoken(raw: string, o: { live?: boolean } = {}): { text: string; sentences: SpokenSentence[] } {
  let src = raw;
  // A tag still being written ("⟪hap") waits for its end.
  const open = src.lastIndexOf("⟪");
  if (open >= 0 && src.indexOf("⟫", open) < 0) src = o.live ? src.slice(0, open) : src.slice(0, open) + src.slice(open + 1);
  const moods: { at: number; mood: SpokenMood }[] = [];
  const stress: { at: number; end: number }[] = [];
  let text = "", last = 0, tagged = false;
  for (const m of src.matchAll(TAG)) {
    text += src.slice(last, m.index);
    last = m.index + m[0].length;
    const word = m[2]!.trim();
    if (m[1]) {
      // A weighted word stays in the text.
      stress.push({ at: text.length, end: text.length + word.length });
      text += word;
    } else if (isSpokenMood(word.toLowerCase())) {
      moods.push({ at: text.length, mood: word.toLowerCase() as SpokenMood });
      tagged = true;
    }
    // Anything else in the brackets is dropped: never shown, never said. A tag taken out at a
    // line's start or after a space leaves no second space.
    if (!m[1] && src[last] === " " && (text === "" || /[ \n]$/.test(text))) last++;
  }
  text += src.slice(last);
  return { text, sentences: sentencesOf(text, moods, stress, tagged, !!o.live) };
}

/** Splits shown text into sentences, outside code; each takes its mood and weighted words. */
function sentencesOf(text: string, moods: { at: number; mood: SpokenMood }[], stress: { at: number; end: number }[], tagged: boolean, live: boolean): SpokenSentence[] {
  const out: SpokenSentence[] = [];
  // Code and links are never said, and their dots end no sentence.
  const blank = (m: string) => " ".repeat(m.length);
  const said = text.replace(/```[\s\S]*?(```|$)/g, blank).replace(/`[^`\n]*`/g, blank).replace(/https?:\/\/\S+/g, blank);
  const re = /[^.!?…\n]+(?:[.!?…]+|\n|$)/g;
  let mood: SpokenMood = "calm";
  for (const m of said.matchAll(re)) {
    const start = m.index, end = start + m[0].length;
    const words = m[0].replace(/`[^`]*`/g, " ").replace(/https?:\/\/\S+/g, " ").replace(/[*_#>|[\]()]/g, " ").replace(/\s+/g, " ").trim();
    const complete = /[.!?…\n]$/.test(m[0]) || !live || end < said.length;
    const own = moods.find((x) => x.at >= start && x.at < end) ?? null;
    if (own) mood = own.mood;
    if (!/\p{L}/u.test(words) || !complete) continue;
    const s = tagged ? mood : /\?\s*$/.test(words) ? "ask" : /!\s*$/.test(words) ? "happy" : "calm";
    out.push({ text: words.slice(0, SENTENCE_MAX), mood: s, stress: stress.filter((x) => x.at >= start && x.end <= end).map((x) => text.slice(x.at, x.end)).slice(0, 3) });
    if (out.length >= SPOKEN_MAX) break;
  }
  return out;
}

/** A stored reply's sentences, checked: what the database or the page was given, or nothing. */
export function spokenSentences(v: unknown): SpokenSentence[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((s): s is SpokenSentence => !!s && typeof s === "object" && typeof (s as SpokenSentence).text === "string" && isSpokenMood((s as SpokenSentence).mood) && Array.isArray((s as SpokenSentence).stress))
    .slice(0, SPOKEN_MAX)
    .map((s) => ({ text: s.text.slice(0, SENTENCE_MAX), mood: s.mood, stress: s.stress.filter((w) => typeof w === "string").slice(0, 3) }));
}

/** A Weemuu's voice as stored (agent.voice): pitch in Hz, throat, tilt, breath, rattle, chirp. */
export interface SpokenVoice {
  f0: number;
  throat: number;
  tilt: number;
  breath: number;
  rattle: number;
  chirp: number;
}
/** The ranges a voice is kept inside: still a Weemuu, never a whistle or a growl (the UI kit's babble.ts keeps the same). */
export const VOICE_RANGE: Record<keyof SpokenVoice, readonly [number, number]> = { f0: [150, 440], throat: [1, 1.45], tilt: [0.4, 1], breath: [0, 0.35], rattle: [0, 0.6], chirp: [0, 1] };

/** A voice from the browser, kept in range; null when it isn't one (a missing or non-number field). */
export function checkVoice(v: unknown): SpokenVoice | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>, out = {} as SpokenVoice;
  for (const k of Object.keys(VOICE_RANGE) as (keyof SpokenVoice)[]) {
    const x = o[k];
    if (typeof x !== "number" || !Number.isFinite(x)) return null;
    out[k] = +Math.min(VOICE_RANGE[k][1], Math.max(VOICE_RANGE[k][0], x)).toFixed(3);
  }
  return out;
}
