// The weemuu commercial (promo.html): about 14 seconds of the real creatures. The brand Weemuu
// wakes and stretches, the team pops in, each with its own gesture, they work, they ask you, you
// say yes, they cheer, and the name. Everything is drawn from the time alone (promo-view.ts), on
// requestAnimationFrame, so `pnpm promo` can step a fake clock and take each frame as it is.
// Opened by hand it plays in a loop; with ?capture it waits for window.promo.start().
import "@workforce/ui/styles.css";
import "./promo.css";
import { face, palette, setLiveMax, wordmarkSvg, type FaceElement } from "@workforce/ui";
import { renderSound, wavBytes } from "./promo-sound.ts";
import { ACTORS, ASK, backOut, CAPTIONS, cuesBetween, easeInOut, easeOut, END, layoutFor, PROMO_SECONDS, span, STEP_AT, STEPS, type CastId } from "./promo-view.ts";

const params = new URLSearchParams(location.search);
const capture = params.has("capture");

// The same random draws every time (blinks, glances, gestures), so every render is the same film.
let seed = 20261203;
Math.random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
// Five big faces, all live: a page with nothing else on it may draw more than the usual three.
setLiveMax(6);

function h(tag: string, className: string, text?: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

const W = innerWidth;
const H = innerHeight;
const L = layoutFor(W, H);
const stage = h("div", "promo");
stage.style.setProperty("--caption", `${L.caption}px`);
stage.style.setProperty("--small", `${L.small}px`);
document.body.append(stage);

// The faces: each a box with its face and its name. The brand Weemuu is drawn big (it starts alone
// and ends alone) and shrinks into the row.
const actors = ACTORS.map((a) => {
  const big = a.id === "weemuu";
  const box = h("div", "promo__actor");
  const f = face({ name: a.name, role: a.role, size: big ? L.big : L.face, decorative: true });
  const name = h("div", "promo__name", a.name);
  // The big one is drawn at twice the size and shrunk into the row: its name, too, so it matches.
  if (big) name.style.fontSize = `${L.small * 2}px`;
  box.append(f, name);
  stage.append(box);
  return { ...a, box, face: f, name, big };
});
const faceOf = (id: CastId): FaceElement => actors.find((a) => a.id === id)!.face;

const captions = CAPTIONS.map((c) => {
  const n = h("div", "promo__caption", c.text);
  stage.append(n);
  return { ...c, n };
});

const chips = h("div", "promo__chips");
const chipEls = STEPS.map((s, i) => {
  const c = h("span", `promo__chip${i === STEPS.length - 1 ? " promo__chip--ship" : ""}`, i === STEPS.length - 1 ? `${s} ✓` : s);
  chips.append(c);
  return c;
});
stage.append(chips);

const ask = h("div", "promo__ask");
const askHead = h("div", "promo__ask-head");
askHead.append(h("span", "promo__dot"), h("span", "", "Needs you"));
const askBody = h("div", "promo__ask-body");
askBody.append(face({ name: ASK.who, size: 40, decorative: true, state: "needs" }), h("span", "", ASK.text));
const yes = h("span", "promo__yes", ASK.yes);
ask.append(askHead, askBody, yes);
stage.append(ask);

const tap = h("div", "promo__tap");
stage.append(tap);

const end = h("div", "promo__end");
// The drawn wordmark, as the app's header draws it.
end.append(wordmarkSvg("promo__word"), h("div", "promo__line", END.line), h("div", "promo__url", END.url));
stage.append(end);

const mix = (a: string, b: string, k: number): string => {
  const p = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i]! - v) * k)).join(",")})`;
};
const NIGHT = "#0D110E";
const place = (n: HTMLElement, x: number, y: number, scale = 1, opacity = 1) => {
  n.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
  n.style.opacity = String(opacity);
};

/** One frame at time t (seconds). */
function draw(t: number): void {
  const day = easeInOut(span(t, 1.6, 2.3));
  stage.style.background = mix(NIGHT, palette.panel, day);
  stage.style.color = mix(palette.panel, palette.spruce, day);

  const endK = easeInOut(span(t, END.at, END.at + 0.7));
  for (const a of actors) {
    const x = L.slotX[a.slot]!;
    if (a.big) {
      // Alone and big, then into the row (half size), then back to the middle for the end.
      const shrink = easeInOut(span(t, 1.9, 2.5));
      const s = 1 - 0.5 * shrink + 0.5 * endK;
      const y = L.rowY - (H * 0.08) * endK;
      place(a.box, x, y, s, easeOut(span(t, 0, 0.5)));
      a.name.style.opacity = String(span(t, 2.5, 2.8) * (1 - endK));
    } else {
      const pop = span(t, a.popAt, a.popAt + 0.45);
      const s = (0.3 + 0.7 * backOut(pop)) * (1 - 0.2 * endK);
      place(a.box, x, L.rowY, s, Math.min(1, pop * 3) * (1 - endK));
      a.name.style.opacity = String(span(t, a.popAt + 0.3, a.popAt + 0.6));
    }
  }

  for (const c of captions) {
    const k = span(t, c.from, c.from + 0.4) * (1 - span(t, c.to - 0.3, c.to));
    place(c.n, W / 2, L.captionY + (1 - easeOut(span(t, c.from, c.from + 0.4))) * L.caption * 0.4, 1, k);
  }

  const chipsK = 1 - span(t, 11.8, 12.2);
  place(chips, W / 2, L.chipsY, 1, chipsK);
  chipEls.forEach((c, i) => {
    const k = easeOut(span(t, STEP_AT[i]!, STEP_AT[i]! + 0.35));
    c.style.opacity = String(k);
    c.style.transform = `translateY(${(1 - k) * 12}px)`;
    const latest = i === STEP_AT.findLastIndex((at) => t >= at);
    c.classList.toggle("promo__chip--on", latest);
  });

  const askIn = easeOut(span(t, ASK.in, ASK.in + 0.45));
  const askOut = span(t, ASK.out, ASK.out + 0.35);
  place(ask, W / 2, L.askY + (1 - askIn) * 80 + askOut * 40, 1, askIn * (1 - askOut));
  const pressed = t >= ASK.press && t < ASK.press + 0.18;
  yes.classList.toggle("promo__yes--pressed", pressed);
  yes.classList.toggle("promo__yes--done", t >= ASK.press + 0.18);

  // The tap: a finger's ring moves to Yes and presses it.
  const r = yes.getBoundingClientRect();
  const [bx, by] = [r.left + r.width / 2, r.top + r.height / 2];
  const move = easeInOut(span(t, ASK.press - 0.8, ASK.press - 0.05));
  const ring = span(t, ASK.press, ASK.press + 0.4);
  const tx = W * 0.82 + (bx - W * 0.82) * move;
  const ty = H * 0.97 + (by - H * 0.97) * move;
  place(tap, tx, ty, 1 + ring * 0.8, span(t, ASK.press - 0.8, ASK.press - 0.6) * (1 - span(t, ASK.press + 0.2, ASK.press + 0.5)));

  const endIn = easeOut(span(t, END.at + 0.4, END.at + 0.9));
  place(end, W / 2, L.rowY + L.big * 0.55 + (1 - endIn) * 30, 1, endIn);
}

// Opened by hand: a button turns the sound on (a browser plays nothing before a click), and the film
// starts again from the top with it. The video gets the same sound from pnpm promo.
let sound: { ctx: AudioContext; buf: AudioBuffer; src: AudioBufferSourceNode | null } | null = null;
function playSound(): void {
  if (!sound) return;
  sound.src?.stop();
  sound.src = sound.ctx.createBufferSource();
  sound.src.buffer = sound.buf;
  sound.src.connect(sound.ctx.destination);
  sound.src.start();
}
if (!capture) {
  const on = h("button", "promo__sound", "Sound on");
  on.addEventListener("click", () => {
    const ctx = new AudioContext();
    const s = renderSound(ctx.sampleRate);
    const buf = ctx.createBuffer(2, s.l.length, ctx.sampleRate);
    buf.copyToChannel(s.l, 0);
    buf.copyToChannel(s.r, 1);
    sound = { ctx, buf, src: null };
    on.remove();
    go();
  });
  document.body.append(on);
}

let start = 0;
let last = -1;
let running = false;
function frame(now: number): void {
  if (!running) return;
  let t = (now - start) / 1000;
  if (t > PROMO_SECONDS) {
    if (capture) t = PROMO_SECONDS;
    else {
      // Opened by hand: play again.
      start = now;
      t = 0;
      last = -1;
      playSound();
    }
  }
  // From the top (the first frame, a loop, or Sound on): everyone back to idle, then the cues at 0.
  if (last < 0) for (const a of ACTORS) faceOf(a.id).setState("idle");
  for (const c of cuesBetween(last, t)) {
    const who = c.who === "all" ? ACTORS.map((a) => a.id) : [c.who];
    for (const id of who) {
      if (c.state) faceOf(id).setState(c.state);
      if (c.gesture) faceOf(id).gesture(c.gesture);
    }
  }
  last = t;
  draw(t);
  requestAnimationFrame(frame);
}
function go(): void {
  const again = running;
  running = true;
  start = performance.now();
  last = -1;
  draw(0);
  playSound();
  // Already playing (the sound was turned on): the running loop picks up the new start.
  if (!again) requestAnimationFrame(frame);
}

draw(0);
/** The soundtrack as a WAV, base64, for pnpm promo to mux (`tune` false: your own music goes under it). */
function wav(tune: boolean): string {
  const b = wavBytes(renderSound(48000, { tune }), 48000);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
(window as unknown as { promo: { ready: boolean; seconds: number; start(): void; wav(tune: boolean): string } }).promo = { ready: true, seconds: PROMO_SECONDS, start: go, wav };
if (!capture) go();
