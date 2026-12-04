// A Weemuu's voice, picked when hiring it (Who's next and Meet) and changed on its page: its own
// voice (from its way of thinking and its name, @workforce/ui babble.ts) and a few near it, each
// played saying the Weemuu's name when picked. The one shown is the one saved with the hire, so it
// sounds the same once it has an id. Plays only after a press.
import { sayName, voiceFor, voicesNear, type SoundVoice } from "@workforce/ui";
import "./voice-picker.css";
import { h } from "./work-parts.ts";

const SR = 24_000;
let ctx: AudioContext | null = null;
let last: AudioBufferSourceNode | null = null;

/** Plays a Weemuu saying its name in a voice (after a press: the press starts the audio). */
export function playName(name: string, voice: SoundVoice): void {
  ctx ??= new AudioContext();
  void ctx.resume();
  const s = sayName(name, voice, SR);
  const buf = ctx.createBuffer(1, s.length, SR);
  buf.copyToChannel(s as Float32Array<ArrayBuffer>, 0);
  last?.stop();
  last = ctx.createBufferSource();
  last.buffer = buf;
  last.connect(ctx.destination);
  last.start();
}

export interface VoicePicker {
  el: HTMLElement;
  /** The Weemuu it is for: a new name or way gives a new own voice; the pick stays (Higher stays higher). */
  set(o: { name: string; way: string | null; id?: string; voice?: unknown }): void;
  /** The voice picked now. */
  voice(): SoundVoice;
}

export function voicePicker(o: { name: string; way: string | null; id?: string; voice?: unknown; onPick?: (v: SoundVoice) => void; inRow?: boolean }): VoicePicker {
  let who = o;
  let pick = 0;
  // A saved voice that isn't its own is shown as its own: the row starts from it.
  const near = () => voicesNear(voiceFor({ name: who.name, way: who.way, ...(who.id ? { id: who.id } : {}), voice: who.voice }));
  const label = h("span", "voice-pick__label", ["Voice"]);
  label.id = `voice-pick-${Math.random().toString(36).slice(2, 8)}`;
  const row = h("div", "voice-pick__row");
  row.setAttribute("role", "group");
  row.setAttribute("aria-labelledby", label.id);
  // In a page's own Voice row the row names it already: the group keeps the name, no label shown.
  if (o.inRow) {
    row.removeAttribute("aria-labelledby");
    row.setAttribute("aria-label", "Voice");
  }
  const el = h("div", o.inRow ? "voice-pick voice-pick--start" : "voice-pick", o.inRow ? [row] : [label, row]);

  const draw = () => {
    const all = near();
    row.replaceChildren(
      ...all.map((n, i) => {
        // A voice picked before is the row's start: "Now", not "Its own".
        const word = i === 0 && who.voice ? "Now" : n.label;
        const b = h("button", "voice-pick__chip", [word]) as HTMLButtonElement;
        b.type = "button";
        b.setAttribute("aria-pressed", String(i === pick));
        b.setAttribute("aria-label", `${word}: hear ${who.name} say their name`);
        b.addEventListener("click", () => {
          pick = i;
          draw();
          row.querySelectorAll<HTMLButtonElement>("button")[i]?.focus();
          playName(who.name, n.voice);
          o.onPick?.(n.voice);
        });
        return b;
      }),
    );
  };
  draw();
  return {
    el,
    set(next) {
      who = { ...who, ...next };
      draw();
    },
    voice: () => near()[pick]!.voice,
  };
}
