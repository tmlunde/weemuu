// Sound in chat: Weemuus babble their replies in their own voices, each sentence in its mood (the
// tags they write, crew-server chat-reply.ts SPOKEN_RULE), when the owner turns it on with the
// speaker in the thread's head. Off by default, kept per device. A live reply is said sentence by
// sentence as each one finishes; a reply that arrives whole is said when it comes; at most about
// 3 s of either, never history, never while the page is hidden. The samples are made here
// (@workforce/ui babble.ts, a few milliseconds a sentence) and played through one AudioContext,
// which the press that turns sound on starts (browsers play nothing before a press).
import { babble, LINE_ICONS, sayName, voiceFor } from "@workforce/ui";
import type { SpokenSentence } from "@workforce/shared/spoken";
import { nextToSay, saysArrived, sentencesOf, SOUND_KEY, soundLabel, soundOn, soundStored, type ReplySaid } from "./chat-sound-view.ts";
import { h } from "./work-parts.ts";

const SR = 24_000;
type Speaker = { id: string; name: string };

function read(): string | null {
  try {
    return localStorage.getItem(SOUND_KEY);
  } catch {
    return null;
  }
}
function write(v: string): void {
  try {
    localStorage.setItem(SOUND_KEY, v);
  } catch {
    // A private window: it is off again next time.
  }
}

function speaker(on: boolean): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  for (const d of LINE_ICONS[on ? "sound" : "mute"]) {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d);
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "1.6");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    svg.append(p);
  }
  return svg;
}

export interface ChatSound {
  /** The speaker for a thread's head: `first` is who says hello when it is turned on. */
  button(first: Speaker | null): HTMLButtonElement;
  /** A live reply's state: its finished sentences are said as they come. */
  live(who: Speaker, startedAt: string, voice: unknown): void;
  /** The thread's messages: those new since it was opened are said, unless said as they streamed. */
  arrived(threadId: string, messages: readonly { id: string; author: string; kind: string; text: string; voice?: unknown; agent: Speaker | null }[]): void;
}

export function chatSound(): ChatSound {
  let on = soundOn(read());
  let ctx: AudioContext | null = null;
  let nextAt = 0;
  let playing: AudioBufferSourceNode[] = [];
  let reply: ReplySaid | null = null;
  /** Who streamed a reply lately, and until when that counts (its stored copy isn't said again). */
  let streamed: { id: string; until: number } | null = null;
  const known = new Map<string, Set<string>>();
  const buttons = new Set<HTMLButtonElement>();

  const stop = () => {
    for (const p of playing) p.stop();
    playing = [];
    nextAt = 0;
  };
  const play = (samples: Float32Array) => {
    if (!on || !ctx || !samples.length || document.hidden) return;
    const buf = ctx.createBuffer(1, samples.length, SR);
    buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const at = Math.max(ctx.currentTime + 0.02, nextAt);
    src.start(at);
    nextAt = at + buf.duration + 0.12;
    playing.push(src);
    src.onended = () => (playing = playing.filter((p) => p !== src));
  };
  const draw = (b: HTMLButtonElement) => {
    b.replaceChildren(speaker(on));
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", soundLabel(on));
    b.title = soundLabel(on);
  };
  document.addEventListener("visibilitychange", () => document.hidden && stop());

  return {
    button(first) {
      const b = h("button", "chat-head__sound");
      b.type = "button";
      draw(b);
      buttons.add(b);
      b.addEventListener("click", () => {
        on = !on;
        write(soundStored(on));
        // Every speaker on the page says the same; one drawn away is forgotten.
        for (const x of [...buttons]) {
          if (x.isConnected || x === b) draw(x);
          else buttons.delete(x);
        }
        if (!on) return stop();
        // The press starts the audio; the thread's Weemuu says its name, so you know it works.
        ctx ??= new AudioContext();
        void ctx.resume();
        if (first) play(sayName(first.name, voiceFor(first), SR));
      });
      return b;
    },

    live(who, startedAt, voice) {
      if (!on || !ctx) return;
      const lines = new Map<SpokenSentence, Float32Array>();
      const said = nextToSay(reply, `${who.id}@${startedAt}`, voice, (s) => {
        // Sentence by sentence as it is written: its mark only on a whole reply.
        const b = babble([s], voiceFor(who), SR, 2, false);
        lines.set(s, b);
        return b.length / SR;
      });
      if (said.now.key !== reply?.key) stop();
      reply = said.now;
      streamed = { id: who.id, until: Date.now() + 120_000 };
      for (const s of said.say) play(lines.get(s) ?? new Float32Array(0));
    },

    arrived(threadId, messages) {
      const seen = known.get(threadId);
      known.set(threadId, new Set(messages.map((m) => m.id)));
      // The thread as it was opened is history: nothing of it is said.
      if (!seen) return;
      for (const m of messages) {
        if (seen.has(m.id)) continue;
        const by = streamed && streamed.until > Date.now() ? streamed.id : null;
        if (!saysArrived(m, { fresh: true, streamedBy: by }) || !on || !ctx) continue;
        stop();
        play(babble(sentencesOf(m), voiceFor(m.agent!), SR));
      }
      // The streamed reply is stored now: the next one from the same Weemuu is new.
      if (messages.some((m) => m.author === "agent" && m.agent?.id === streamed?.id && !seen.has(m.id))) streamed = null;
    },
  };
}
