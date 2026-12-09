// The Weemuu creature's brain (pass 3, approved 26 Nov; ported from scratchpad
// creature/weemuu-creature.html). Each Weemuu's look, and per frame the springs that squash the
// body, move the tufts, arms, lids, brows and mouth, and aim the eyes, per state. Pure maths, no
// DOM: renderer.ts feeds its uniforms to the shader.
import type { Ears, FaceState } from "../face.ts";
import { GESTURE_SECONDS, pickGesture, plainTemperament, WORK_GESTURES, type GestureKind, type Temperament } from "./temperament.ts";

export type CreatureState = "idle" | "thinking" | "reading" | "writing" | "happy" | "surprised" | "needs-you" | "asleep";

/** face()'s states as the creature's. */
export const CREATURE_STATE: Record<FaceState, CreatureState> = { idle: "idle", think: "thinking", read: "reading", write: "writing", happy: "happy", surprised: "surprised", needs: "needs-you", asleep: "asleep" };

export interface CreatureDef {
  id: string;
  color: string;
  eyes: [number, number];
  tuft: { len: number; spread: number; bend: number; thick: number };
  flop: [number, number];
  /** rest: 0 none, 1 one tooth, 2 crooked pair; row: 0 none, 1 uneven, 2 with a gap, 3 neat. */
  teeth: { rest: number; slot: number; row: number };
  coat: { seed: number; amt: number; scale: number; shade: string; tint: string };
  brow: [number, number, number, number];
  lid: [number, number];
  lidTilt: number;
  energy: number;
  calm: number;
  mouthW: number;
}

export const DEFS: Record<string, CreatureDef> = {
  weemuu: { id: "weemuu", color: "#FFD60A", eyes: [1.04, 1.0], tuft: { len: 0.36, spread: 0.62, bend: -1.6, thick: 0.095 }, flop: [0, 0], teeth: { rest: 0, slot: 0, row: 1 }, coat: { seed: 3.1, amt: 0.55, scale: 1.6, shade: "#F0A500", tint: "#FFF27A" }, brow: [0.45, 0.45, 0.04, 0.04], lid: [1.1, 1.1], lidTilt: 0, energy: 1.0, calm: 1.0, mouthW: 1.0 },
  duuni: { id: "duuni", color: "#2E4FA3", eyes: [1.1, 0.94], tuft: { len: 0.32, spread: 0.55, bend: -1.3, thick: 0.09 }, flop: [0, 0], teeth: { rest: 0, slot: 0, row: 1 }, coat: { seed: 11.7, amt: 0.8, scale: 1.8, shade: "#1E2F7A", tint: "#5A86D6" }, brow: [0.3, 0.3, 0.05, 0.05], lid: [0.98, 1.0], lidTilt: 0, energy: 0.55, calm: 1.7, mouthW: 0.95 },
  feeni: { id: "feeni", color: "#8E3A86", eyes: [0.98, 1.06], tuft: { len: 0.48, spread: 0.75, bend: -1.9, thick: 0.09 }, flop: [0, 0], teeth: { rest: 1, slot: 0, row: 2 }, coat: { seed: 23.3, amt: 1.0, scale: 2.6, shade: "#5F1F66", tint: "#C266A8" }, brow: [0.6, 0.5, 0.02, 0], lid: [1.15, 1.15], lidTilt: -0.04, energy: 1.35, calm: 0.7, mouthW: 1.08 },
  formi: { id: "formi", color: "#A0522D", eyes: [1.0, 1.0], tuft: { len: 0.13, spread: 0.55, bend: 0, thick: 0.1 }, flop: [0, 0], teeth: { rest: 0, slot: 0, row: 3 }, coat: { seed: 37.9, amt: 0.7, scale: 1.5, shade: "#73351A", tint: "#CB8650" }, brow: [0.05, 0.05, 0.06, 0.06], lid: [0.74, 0.74], lidTilt: 0.03, energy: 0.4, calm: 1.4, mouthW: 0.88 },
  kooti: { id: "kooti", color: "#4F6B2E", eyes: [1.0, 1.02], tuft: { len: 0.34, spread: 0.55, bend: -1.3, thick: 0.09 }, flop: [0, 0.75], teeth: { rest: 2, slot: 0, row: 1 }, coat: { seed: 51.2, amt: 0.95, scale: 2.4, shade: "#34491C", tint: "#8AA84E" }, brow: [0.05, 0.85, 0.22, -0.04], lid: [1.05, 0.62], lidTilt: 0, energy: 0.75, calm: 1.0, mouthW: 0.92 },
};

/** Which cast member's ears each ear shape borrows. */
const EAR_DEF: Record<Ears, string> = { tuft: "duuni", long: "feeni", nub: "formi", flop: "kooti" };

const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.replace("#", "").slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const mixc = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
const toLin = (c: number[]) => c.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))) as [number, number, number];

/**
 * A creature for a face: the cast member's own when it is one (key), with the face's colour and
 * ears (the owner's face editor), its coat shades taken from that colour. Anyone else gets a
 * stable seed from its key.
 */
export function defFor(o: { key: string; colour: string; ears: Ears; seed?: string }): CreatureDef {
  const base = DEFS[o.key] ?? DEFS[EAR_DEF[o.ears]]!;
  const ear = DEFS[EAR_DEF[o.ears]]!;
  const own = o.colour.toUpperCase() === base.color.toUpperCase();
  const c = hexRgb(o.colour);
  let seed = base.coat.seed;
  if (!DEFS[o.key]) for (const ch of o.seed ?? o.colour) seed = (seed * 31 + ch.charCodeAt(0)) % 97;
  return {
    ...base,
    id: o.key || "other",
    color: o.colour,
    tuft: o.key && DEFS[o.key] && EAR_DEF[o.ears] === o.key ? base.tuft : ear.tuft,
    flop: ear.flop,
    coat: own ? base.coat : { ...base.coat, seed, shade: toHex(mixc(c, [0, 0, 0], 0.32)), tint: toHex(mixc(c, [1, 1, 1], 0.3)) },
  };
}

export interface Palette {
  base: number[];
  belly: number[];
  cheek: number[];
  coatA: number[];
  coatB: number[];
}
export function paletteOf(def: CreatureDef): Palette {
  const s = hexRgb(def.color);
  const belly = mixc(s, [1, 1, 0.97], 0.55);
  const cheek = mixc(mixc(s, [1, 0.42, 0.45], 0.38), [1, 1, 1], 0.12);
  return { base: toLin(s), belly: toLin(belly), cheek: toLin(cheek), coatA: toLin(hexRgb(def.coat.shade)), coatB: toLin(hexRgb(def.coat.tint)) };
}

class Spring {
  x: number;
  v = 0;
  t: number;
  constructor(x = 0) {
    this.x = x;
    this.t = x;
  }
  step(dt: number, k: number, z: number): void {
    const c = 2 * z * Math.sqrt(k);
    const a = k * (this.t - this.x) - c * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
  }
}

/** The random source: Math.random by default, a seeded one in tests. */
export type Rand = () => number;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
// Face placement: the real (smooth-blended) body surface found on the CPU, so the shader doesn't have to.
function ellD(x: number, y: number, z: number, r: number[]) {
  const k0 = Math.hypot(x / r[0]!, y / r[1]!, z / r[2]!);
  const k1 = Math.hypot(x / (r[0]! * r[0]!), y / (r[1]! * r[1]!), z / (r[2]! * r[2]!));
  return (k0 * (k0 - 1)) / Math.max(k1, 1e-5);
}
function sminJ(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const bodyD = (x: number, y: number, z: number, rn: number) =>
  sminJ(ellD(x, y - 0.54, z, [lerp(0.57, 0.66, rn), 0.55, lerp(0.52, 0.58, rn)]), ellD(x, y - 1.03, z - 0.02, [lerp(0.45, 0.55, rn), 0.5, lerp(0.44, 0.48, rn)]), lerp(0.2, 0.45, rn));
function surfZ(x: number, y: number, rn: number) {
  let z = 1.3;
  for (let i = 0; i < 40; i++) {
    const d = bodyD(x, y, z, rn);
    z -= d;
    if (Math.abs(d) < 1e-5) break;
  }
  return z;
}
type V4 = [number, number, number, number];
function faceGeom(rn: number, rL0: number, rR0: number, small: number, mouth: V4, mouth2: V4, brow: V4): V4[] {
  const es = 1 + 0.3 * small;
  const rL = rL0 * es;
  const rR = rR0 * es;
  const ey = 1.03 + 0.02 * small;
  const xl = -rL * 0.86;
  const xr = rR * 0.86;
  const eL: V4 = [xl, ey, surfZ(xl * 0.75, ey, rn) - rL * 0.36, rL];
  const eR: V4 = [xr, ey, surfZ(xr * 0.75, ey, rn) - rR * 0.36, rR];
  const ny = ey - Math.max(rL, rR) * 0.88;
  const nose: V4 = [0, ny, surfZ(0, ny, rn) + 0.006, 0];
  const mt = ny - 0.072;
  const ms = surfZ(0, mt - 0.05, rn);
  const rb = ms - (0.045 + 0.13 * mouth[3]);
  const [, h, off] = mouth;
  const [cy, cut] = mouth2;
  const lip = Math.min(Math.min(cy - h + off, cut), cy + h);
  const browAt = (e: V4, raise: number, tilt: number, side: number): V4 => {
    const r = e[3];
    const a = 0.4 - 0.16 * raise;
    const dx = side * 0.12;
    const dy = Math.cos(a);
    const dz = Math.sin(a);
    const l = Math.hypot(dx, dy, dz);
    return [e[0] + (dx / l) * r * 1.09, e[1] + (dy / l) * r * 1.09, e[2] - r * 0.28 + (dz / l) * r * 1.09, -tilt * side];
  };
  return [eL, eR, nose, [mt, rb, lip, ms], browAt(eL, brow[0], brow[2], -1), browAt(eR, brow[1], brow[3], 1)];
}
const TUNE = { round: 0.5, eye: 1, stiff: 1, fuzz: 0.6, coat: 0.6 };

export interface Uniforms {
  time: number;
  pal: Palette;
  body: V4;
  pose: V4;
  look: number[];
  eye: V4;
  lid: V4;
  lidTilt: number;
  mouth: V4;
  mouth2: V4;
  teeth: V4;
  brow: V4;
  face: V4;
  coat: V4;
  tuft: V4;
  tuftA: V4;
  arm: V4;
  fx: V4;
  frame: V4;
  g: V4[];
}

/** One creature: its springs and what it is doing. */
export class Creature {
  readonly def: CreatureDef;
  readonly pal: Palette;
  private readonly rand: Rand;
  private sy = new Spring(1);
  private shx = new Spring(0);
  private shz = new Spring(0);
  private tilt = new Spring(0);
  private yaw = new Spring(0);
  private tL = new Spring(0);
  private tR = new Spring(0);
  private aL = new Spring(0);
  private aR = new Spring(0);
  private fL = new Spring(0);
  private fR = new Spring(0);
  private mw = new Spring(0.24);
  private mh = new Spring(0.075);
  private mo = new Spring(0.034);
  private mopen = new Spring(0);
  private mcy = new Spring(0);
  private mcut = new Spring(0);
  private mk = new Spring(1.25);
  private chk = new Spring(0.35);
  private llip = new Spring(1);
  private bL: Spring;
  private bR: Spring;
  private btL: Spring;
  private btR: Spring;
  private lidT: Spring;
  private lidT2: Spring;
  private lidB = new Spring(1.15);
  private pup = new Spring(0.3);
  private spark = new Spring(0);
  look = [0, 1.2, 5];
  private lookT = [0, 1.2, 5];
  private nextGlance = 0;
  private saccadeRate = 26;
  private blinkT: number;
  private blinkDur = 0;
  private doubleBlink = false;
  private lidClose = 0;
  private lift = 0;
  private liftV = 0;
  private hop: { phase: "antic" | "air" | "land" | "wave" | "attend" | "lean"; t: number } | null = null;
  /** How it moves (temperament.ts): live faces only. */
  temper: Temperament;
  /** A gesture under way (a "moment"), and when the next may come. */
  private moment: { kind: GestureKind; t: number; dur: number; kicked: boolean } | null = null;
  private nextMoment = Infinity;
  /**
   * How long after its next update the next gesture may come. Counted from that update, because the
   * renderer's clock is the page's (seconds since it loaded), never this face's: a face made late
   * must not gesture on its first frame.
   */
  private momentIn: number | null = null;
  /** Set by staticPose: the plain key pose, no variants or moments (stills and sprites). */
  private still = false;
  private cheered = false;
  state: CreatureState = "idle";
  private stateTime = 0;
  /** The pointer, in -1..1 of the creature's box, and when it last moved. */
  pointer: [number, number] | null = null;
  pointerT = -99;
  /** Until when a sip holds the eyes down (the coffee room): the pointer and a look target wait. */
  private sipUntil = -1;
  private time = 0;
  /** How long a face that needs the owner attends between waves, in seconds: 8 by default; small faces on a board wait longer (renderer.ts), so a page left open stays calm. */
  attendFor = 8;

  constructor(def: CreatureDef, rand: Rand = Math.random, temper?: Temperament) {
    this.def = def;
    this.temper = temper ?? plainTemperament(def);
    this.pal = paletteOf(def);
    this.rand = rand;
    this.bL = new Spring(def.brow[0]);
    this.bR = new Spring(def.brow[1]);
    this.btL = new Spring(def.brow[2]);
    this.btR = new Spring(def.brow[3]);
    this.lidT = new Spring(def.lid[0]);
    this.lidT2 = new Spring(def.lid[1]);
    this.blinkT = this.between(1, 3);
    this.momentIn = this.between(3, 8) / this.temper.fidget;
  }

  private between(a: number, b: number): number {
    return a + this.rand() * (b - a);
  }

  /** A new state starts with a squash (F1: every change of state starts with one). */
  setState(s: CreatureState): void {
    if (s === this.state && s !== "needs-you") return;
    this.state = s;
    this.stateTime = 0;
    this.nextGlance = 0;
    this.hop = s === "needs-you" ? { phase: this.temper.needs === "lean" && !this.still ? "lean" : "antic", t: 0 } : null;
    this.moment = null;
    this.cheered = false;
    this.momentIn = this.between(2, 6) / this.temper.fidget;
    this.sy.v -= 1.6;
  }

  /** A new way of thinking (the owner changed it): how it moves from now on, its pose kept. */
  setTemper(t: Temperament): void {
    this.temper = t;
  }

  /** A sip (the coffee room, C4): a small squash, a glance down at the mug, a slow blink. */
  sip(): void {
    this.sy.v -= 0.9;
    this.shz.v -= 0.4;
    this.sipUntil = this.time + 1.1;
    this.lookT = [0.9, -0.6, 4];
    this.nextGlance = this.time + 1.1;
    this.blinkT = Math.min(this.blinkT, 0.35);
  }

  /** A poke: a squash, the tufts flick, and a giggle. */
  poke(px = 0): void {
    this.sy.v -= 3.2 * (0.7 + 0.3 * this.rand());
    this.shx.v += (px || this.between(-1, 1)) * 2.2;
    this.shz.v -= 1.2;
    this.tL.v += this.between(6, 10);
    this.tR.v -= this.between(6, 10);
  }

  /** A gesture now (the gallery, the commercial); none while asleep or asking for you. */
  gesture(kind: GestureKind): boolean {
    if (this.state === "asleep" || this.state === "needs-you") return false;
    this.moment = { kind, t: 0, dur: GESTURE_SECONDS[kind], kicked: false };
    return true;
  }

  /** The gesture under way, if any (tests, the gallery). */
  get gestureNow(): GestureKind | null {
    return this.moment?.kind ?? null;
  }

  update(dt: number, t: number): void {
    this.time = t;
    if (this.momentIn !== null) {
      this.nextMoment = t + this.momentIn;
      this.momentIn = null;
    }
    this.stateTime += dt;
    const d = this.def;
    const tp = this.temper;
    // Stills and sprites keep the plain key pose: the def's own energy and calm, no variants.
    const live = !this.still;
    const e = live ? tp.energy : d.energy;
    const calm = live ? tp.calm : d.calm;
    const bounce = live ? tp.bounce : 1;
    const curious = live ? tp.curiosity : 1;
    const st = this.state;
    const T = this.stateTime;
    let syT = 1 + 0.014 * Math.sin((t * 2.1) / calm);
    let shxT = 0;
    let shzT = 0;
    let tiltT = 0;
    let yawT = 0;
    let aLT = 0;
    let aRT = 0;
    let fLT = 0;
    let fRT = 0;
    let mw = 0.22 * d.mouthW;
    let mh = 0.07;
    let mo = 0.034;
    let mopen = 0;
    let mcy = 0;
    let mcut = 0;
    let mk = 1.25;
    let chk = 0.35;
    let llip = 1;
    let [bL, bR, btL, btR] = d.brow;
    let lidT = d.lid[0];
    let lidT2 = d.lid[1];
    let lidB = 1.15;
    let pup = 0.37;
    let spark = 0;
    let glance: (() => number[]) | null = null;
    const ahead = [0, 1.4, 5];
    if (st === "idle") {
      glance = () => (this.rand() < 0.6 / curious ? ahead.slice() : [this.between(-1.8, 1.8) * e * curious, this.between(1, 2.4), 4]);
      const bob = (t * 3.3 * (0.75 + 0.25 * e)) / Math.sqrt(calm);
      syT = 1 + 0.022 * Math.sin(bob) * (0.6 + 0.4 * e) * bounce;
      // The skeptic's one brow up, on the side it leans.
      if (live && tp.brow) {
        if (tp.side > 0) bR += tp.brow;
        else bL += tp.brow;
      }
      tiltT = 0.03 * Math.sin(bob * 0.5);
      shxT = 0.012 * Math.sin(bob * 0.5 + 0.6);
      if (d.id === "kooti") lidT2 = 0.38;
    } else if (st === "asleep") {
      lidT = -0.6;
      lidT2 = -0.6;
      lidB = 0.3;
      syT = 1 + 0.02 * Math.sin(t * 1.1);
      tiltT = 0.06;
      mw = 0.15;
      mh = 0.04;
      chk = 0.2;
      bL = 0;
      bR = 0;
      this.lookT = [0, 0.6, 5];
    } else if (st === "thinking") {
      const side = live ? tp.side : d.id === "duuni" ? -1 : 1;
      this.lookT = [side * (1.8 + 0.3 * Math.sin(t * 0.5)), 3.6 + 0.3 * Math.sin(t * 0.8), 3.2];
      tiltT = side * (0.1 + 0.04 * Math.sin(t * 0.6));
      yawT = side * 0.16;
      lidT = Math.max(0.55, d.lid[0] - 0.05);
      lidT2 = Math.max(0.55, d.lid[1] - 0.05);
      lidB = 0.82;
      mw = 0.15;
      mh = 0.035;
      mo = 0.022;
      mk = 0.7;
      chk = 0.1;
      if (side > 0) [bR, btL, bL] = [0.85, 0.18, -0.15];
      else [bL, btR, bR] = [0.85, 0.18, -0.15];
      if (side > 0) aLT = 0.35 + 0.12 * Math.sin(t * 3.2);
      else aRT = 0.35 + 0.12 * Math.sin(t * 3.2);
      shzT = -0.02;
      syT = 1 + 0.01 * Math.sin(t * 1.4);
      if (live && tp.think === "squint") {
        // Squint-tilt: eyes narrowed, head well over, one brow down, no tapping.
        [lidT, lidT2, lidB] = [0.45, 0.45, 0.7];
        tiltT = side * (0.15 + 0.03 * Math.sin(t * 0.7));
        this.lookT = [side * 0.9, 1.6, 3.2];
        if (side > 0) [bL, bR] = [-0.35, 0.55];
        else [bL, bR] = [0.55, -0.35];
        [aLT, aRT, mw, mk] = [0, 0, 0.12, 0.4];
      } else if (live && tp.think === "hum") {
        // Look-up-hum: eyes up to the sky, a small round mouth, a slow sway.
        this.lookT = [side * (0.6 + 0.4 * Math.sin(t * 0.4)), 4.4, 3.2];
        tiltT = 0.06 * Math.sin(t * 1.3);
        [lidT, lidT2] = [0.85, 0.85];
        [mw, mh, mo, mopen, mk] = [0.09, 0.06, 0.6, 0.25, 0.3];
        [aLT, aRT] = [0.15, 0.15];
        [bL, bR] = [0.6, 0.6];
      }
    } else if (st === "reading") {
      const line = 1.9 / (0.85 + e * 0.25);
      const ph = (T % line) / line;
      const x = ph < 0.85 ? lerp(-1.1, 1.1, ph / 0.85) : lerp(1.1, -1.1, (ph - 0.85) / 0.15);
      const row = Math.floor(T / line) % 5;
      this.lookT = [x, -0.2 - row * 0.12, 3.2];
      yawT = x * 0.06;
      lidT = Math.min(d.lid[0], 0.5);
      lidT2 = Math.min(d.lid[1], 0.5);
      shzT = 0.03;
      [aLT, aRT, fLT, fRT] = [0.25, 0.25, 0.5, 0.5];
      [mw, mh, mo, mk, chk] = [0.2, 0.05, 0.026, 1.1, 0.2];
      bL = bL * 0.5 - 0.15;
      bR = bR * 0.5 - 0.15;
      btL = 0.1;
      btR = 0.1;
    } else if (st === "writing") {
      [lidT, lidT2, lidB] = [0.38, 0.38, 0.42];
      const nod = Math.max(0, Math.sin(t * 5.5)) * (Math.sin(t * 0.9) > -0.2 ? 1 : 0);
      shzT = 0.07 * nod + 0.02;
      tiltT = -0.05;
      this.lookT = [0.4 + 0.25 * Math.sin(t * 2.3), -1.2, 3];
      aRT = 0.15 + 0.15 * Math.sin(t * 11);
      fRT = 0.7;
      [mw, mh, mo, mk, chk] = [0.18, 0.05, 0.026, 0.8, 0.25];
      [bL, bR, btL, btR] = [-0.4, -0.4, 0.35, 0.35];
      if (live && tp.write === "scribble") {
        // A fast scribbler: quick small nods, the arm flying, the eyes chasing the line.
        const q = Math.max(0, Math.sin(t * 8.5));
        shzT = 0.04 * q + 0.02;
        tiltT = -0.04 + 0.03 * Math.sin(t * 1.7);
        this.lookT = [-0.3 + 1.1 * ((t * 0.6) % 1), -1.2, 3];
        aRT = 0.2 + 0.22 * Math.sin(t * 17);
        aLT = 0.1;
        mk = 1.1;
      }
    } else if (st === "happy") {
      [lidT, lidT2, lidB, pup, spark] = [1.2, 1.2, 0.62, 0.4, 1];
      [mw, mh, mo, mopen, mk, chk] = [0.27 * d.mouthW, 0.19, 0.9, 1, 1.3, 1];
      [bL, bR, btL, btR] = [0.85, 0.85, 0.06, 0.06];
      // F1: happy is one boing in place, no hop; it settles after a second.
      const k = Math.max(0, 1 - T / 1.2);
      const bt = t * 8.5 * (0.8 + 0.2 * e);
      syT = 1 + 0.07 * Math.sin(bt) * k;
      shxT = 0.035 * Math.sin(bt * 0.5) * k;
      tiltT = 0.06 * Math.sin(bt * 0.5) * k;
      aLT = 1.25 + 0.35 * Math.sin(bt) * k;
      aRT = 1.25 + 0.35 * Math.sin(bt + 0.4) * k;
      glance = () => [this.between(-0.6, 0.6), this.between(0.9, 1.6), 5];
      syT = 1 + (syT - 1) * bounce;
      if (live && tp.happy === "wiggle") {
        // A wiggle: side to side, arms taking turns, settling slower.
        const kw = Math.max(0, 1 - T / 1.7);
        const w = t * 9 * (0.8 + 0.2 * e);
        shxT = 0.06 * Math.sin(w) * kw;
        tiltT = 0.1 * Math.sin(w) * kw;
        aLT = 1.1 + 0.5 * Math.sin(w) * kw;
        aRT = 1.1 - 0.5 * Math.sin(w) * kw;
      } else if (live && tp.happy === "cheer") {
        // A cheer: both arms high, pumping, and one little jump.
        const kc = Math.max(0, 1 - T / 1.5);
        aLT = 1.75 + 0.25 * Math.sin(t * 14) * kc;
        aRT = 1.75 + 0.25 * Math.sin(t * 14 + 0.3) * kc;
        if (!this.cheered && T > 0.12) {
          this.cheered = true;
          this.liftV = 1.6 * bounce;
          this.sy.v += 2.5;
        }
      }
    } else if (st === "surprised") {
      [lidT, lidT2, lidB, pup, spark] = [1.25, 1.25, 1.25, 0.24, 0.4];
      [mw, mh, mo, mcy, mcut, mopen] = [0.065, 0.075, 0.9, -0.075, 0.5, 0.6];
      [bL, bR, btL, btR, mk, chk, llip] = [1.2, 1.2, -0.05, -0.05, 0, 0, 0];
      syT = 1.05 + 0.01 * Math.sin(t * 3);
      aLT = 0.55;
      aRT = 0.55;
      shzT = -0.03;
      glance = () => [this.between(-0.7, 0.7), this.between(1, 1.7), 5];
    } else if (st === "needs-you") {
      this.lookT = ahead.slice();
      [lidT, lidT2, pup] = [1.0, 1.0, 0.31];
      [mw, mh, mo, mk, chk, bL, bR, btL, btR] = [0.24, 0.08, 0.036, 1.7, 0.5, 0.65, 0.65, 0, 0];
      const h = this.hop;
      if (h) {
        h.t += dt;
        if (h.phase === "lean") {
          // The calmer ones lean in, eyes wide, then wave: the same ask, no hop.
          const k = smooth(0, 0.4, h.t);
          [syT, shzT, tiltT] = [1 + 0.03 * k, 0.07 * k, 0.05 * k];
          [lidT, lidT2, bL, bR] = [1.12, 1.12, 0.85, 0.85];
          if (h.t > 0.7) {
            h.phase = "wave";
            h.t = 0;
          }
        } else if (h.phase === "antic") {
          [syT, shzT, aLT, aRT, lidT, lidT2] = [0.74, 0.04, -0.25, -0.25, 0.6, 0.6];
          this.lookT = [0, 1.6, 5];
          if (h.t > 0.34) {
            h.phase = "air";
            h.t = 0;
            this.liftV = 2.7;
            this.sy.v += 3.2;
          }
        } else if (h.phase === "air") {
          [syT, aLT, aRT, mopen, mw, mh, mo, mcy, mcut, mk, chk, llip, bL, bR] = [1.07, 0.9, 0.9, 0.4, 0.07, 0.08, 0.9, -0.07, 0.5, 0, 0, 0, 0.9, 0.9];
          if (this.lift <= 0 && this.liftV < 0 && h.t > 0.05) {
            this.lift = 0;
            this.liftV = 0;
            this.sy.v -= 6.5;
            this.tL.v -= 8;
            this.tR.v -= 8;
            h.phase = "land";
            h.t = 0;
          }
        } else if (h.phase === "land") {
          if (h.t > 0.25) {
            h.phase = "wave";
            h.t = 0;
          }
        } else if (h.phase === "wave") {
          aRT = 1.6 + 0.45 * Math.sin(h.t * 13);
          fRT = 0.25;
          tiltT = -0.05;
          [mw, mh, mo, mk, chk, lidB] = [0.26, 0.1, 0.05, 1.6, 0.85, 0.85];
          if (h.t > 2.2) {
            h.phase = "attend";
            h.t = 0;
          }
        } else if (h.phase === "attend") {
          tiltT = 0.04 * Math.sin(t * 1.1);
          if (h.t > this.attendFor) {
            h.phase = live && tp.needs === "lean" ? "lean" : "antic";
            h.t = 0;
          }
        }
      }
    }
    // A moment: now and then a gesture, mostly while idle, layered over the state's pose.
    if (live && !this.moment && t >= this.nextMoment && st !== "asleep" && st !== "needs-you" && st !== "happy" && st !== "surprised") {
      const working = st !== "idle";
      const kind = !working || this.rand() < 0.35 ? pickGesture(tp, this.rand(), working ? WORK_GESTURES : undefined) : null;
      if (kind) this.moment = { kind, t: 0, dur: GESTURE_SECONDS[kind], kicked: false };
      this.nextMoment = t + (this.between(5, 12) * calm * (working ? 2 : 1)) / tp.fidget;
    }
    const m = this.moment;
    if (m) {
      m.t += dt;
      const p = Math.min(1, m.t / m.dur);
      const env = smooth(0, 0.18, p) * (1 - smooth(0.78, 1, p));
      const mix = (a: number, b: number, k = env) => a + (b - a) * k;
      const sd = tp.side;
      const first = !m.kicked;
      m.kicked = true;
      switch (m.kind) {
        case "stretch":
          aLT = mix(aLT, 2.1);
          aRT = mix(aRT, 2.1);
          syT = mix(syT, 1.08);
          shzT = mix(shzT, -0.03);
          [lidT, lidT2] = [mix(lidT, 0.5), mix(lidT2, 0.5)];
          [mw, mh, mo, mopen] = [mix(mw, 0.12), mix(mh, 0.08), mix(mo, 0.5), mix(mopen, 0.4)];
          this.lookT = [0, 2.4, 5];
          break;
        case "yawn":
          [mw, mh, mo, mcy, mcut, mopen] = [mix(mw, 0.11), mix(mh, 0.15), mix(mo, 0.9), mix(mcy, -0.08), mix(mcut, 0.5), mix(mopen, 0.95)];
          [mk, chk, llip] = [mix(mk, 0), mix(chk, 0.1), mix(llip, 0)];
          [lidT, lidT2, lidB] = [mix(lidT, 0.15), mix(lidT2, 0.15), mix(lidB, 0.5)];
          shzT = mix(shzT, -0.05);
          syT = mix(syT, 1.05);
          aRT = mix(aRT, 0.6);
          [bL, bR] = [mix(bL, 0.7), mix(bR, 0.7)];
          break;
        case "flick":
          if (first) {
            this.tL.v += 9 * sd;
            this.tR.v -= 9 * sd;
            this.sy.v -= 0.8;
          }
          bL = mix(bL, bL + 0.3);
          bR = mix(bR, bR + 0.3);
          break;
        case "double-take": {
          // A glance aside, back, then a wide-eyed look again.
          const lookAside = p < 0.22 || p > 0.45;
          this.lookT = lookAside ? [sd * 2.2, 1.3, 4] : ahead.slice();
          this.saccadeRate = 34;
          if (p > 0.45) {
            if (p - dt / m.dur <= 0.45) this.sy.v += 2.2;
            [lidT, lidT2, pup] = [mix(lidT, 1.22), mix(lidT2, 1.22), mix(pup, 0.26)];
            [bL, bR] = [mix(bL, 1.0), mix(bR, 1.0)];
            yawT = mix(yawT, sd * 0.18);
          }
          break;
        }
        case "sway": {
          const w = m.t * Math.PI * 2 * 1.6;
          tiltT += 0.09 * Math.sin(w) * env;
          shxT += 0.03 * Math.sin(w) * env;
          syT += 0.02 * Math.abs(Math.sin(w)) * env * bounce;
          aLT = mix(aLT, 0.6 + 0.35 * Math.sin(w));
          aRT = mix(aRT, 0.6 - 0.35 * Math.sin(w));
          [mk, chk] = [mix(mk, 1.6), mix(chk, 0.7)];
          [lidT, lidT2, lidB] = [mix(lidT, 0.8), mix(lidT2, 0.8), mix(lidB, 0.8)];
          break;
        }
        case "hum":
          [lidT, lidT2, lidB] = [mix(lidT, 0.5), mix(lidT2, 0.5), mix(lidB, 0.75)];
          [mw, mh, mo, mopen, mk] = [mix(mw, 0.09), mix(mh, 0.055), mix(mo, 0.6), mix(mopen, 0.2 + 0.08 * Math.sin(m.t * 9)), mix(mk, 0.3)];
          tiltT += 0.05 * Math.sin(m.t * 3.2) * env;
          [bL, bR] = [mix(bL, 0.55), mix(bR, 0.55)];
          break;
        case "scratch": {
          const sc = 0.18 * Math.sin(m.t * 22);
          if (sd > 0) [aRT, fRT] = [mix(aRT, 2.4), mix(fRT, 1.2 + sc)];
          else [aLT, fLT] = [mix(aLT, 2.4), mix(fLT, 1.2 + sc)];
          tiltT = mix(tiltT, sd * 0.09);
          [lidT, lidT2] = [mix(lidT, 0.7), mix(lidT2, 0.7)];
          [mw, mk] = [mix(mw, 0.14), mix(mk, 0.4)];
          if (sd > 0) bR = mix(bR, 0.7);
          else bL = mix(bL, 0.7);
          this.lookT = [sd * -0.6, 2.2, 4];
          break;
        }
        case "peek":
          shzT = mix(shzT, 0.08);
          yawT = mix(yawT, sd * 0.2);
          tiltT = mix(tiltT, sd * 0.07);
          [lidT, lidT2, pup] = [mix(lidT, 1.15), mix(lidT2, 1.15), mix(pup, 0.42)];
          [bL, bR] = [mix(bL, 0.7), mix(bR, 0.7)];
          this.lookT = [sd * 1.3, 0.8, 2.6];
          break;
        case "shake":
          shxT += 0.05 * Math.sin(m.t * 30) * env;
          tiltT += 0.05 * Math.sin(m.t * 30 + 0.5) * env;
          [lidT, lidT2] = [mix(lidT, 0.25), mix(lidT2, 0.25)];
          [mk, chk] = [mix(mk, 0.5), mix(chk, 0.2)];
          break;
        case "nod-off":
          if (p < 0.72) {
            // Drowsing: the lids sink, the head drops a little.
            const k = smooth(0, 0.6, p);
            [lidT, lidT2, lidB] = [lerp(lidT, 0.12, k), lerp(lidT2, 0.12, k), lerp(lidB, 0.45, k)];
            shzT = lerp(shzT, 0.06, k);
            tiltT = lerp(tiltT, sd * 0.05, k);
          } else {
            // ...and awake with a start.
            if (p - dt / m.dur < 0.72) {
              this.sy.v += 3;
              this.tL.v += 6;
              this.tR.v -= 6;
            }
            [lidT, lidT2, pup] = [mix(lidT, 1.22), mix(lidT2, 1.22), mix(pup, 0.27)];
            [bL, bR] = [mix(bL, 1.0), mix(bR, 1.0)];
          }
          break;
      }
      if (p >= 1) this.moment = null;
    }
    // The pointer draws the eyes (never while asleep or asking).
    const pointerActive = this.pointer && t - this.pointerT < 2.5 && t >= this.sipUntil && st !== "needs-you" && st !== "asleep";
    if (pointerActive && this.pointer) {
      this.lookT = [this.pointer[0] * 3.2, 1.0 + this.pointer[1] * 3.2, 4];
      this.saccadeRate = 16;
    } else if (glance && !this.moment) {
      if (t > this.nextGlance) {
        this.lookT = glance();
        this.nextGlance = t + (this.between(0.9, 3.2) * calm) / curious;
        this.saccadeRate = 28;
        if (this.rand() < 0.25) this.blinkT = Math.min(this.blinkT, 0.05);
      }
    } else if (!this.moment) this.saccadeRate = st === "reading" ? 40 : 9;
    // Integrate.
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    const kB = 170 * TUNE.stiff * (0.7 + 0.3 * e);
    const zB = 0.2 + 0.06 / TUNE.stiff;
    this.sy.t = syT;
    this.shx.t = shxT;
    this.shz.t = shzT;
    this.tilt.t = tiltT;
    this.yaw.t = yawT;
    this.aL.t = aLT;
    this.aR.t = aRT;
    this.fL.t = fLT;
    this.fR.t = fRT;
    this.mw.t = mw;
    this.mh.t = mh;
    this.mo.t = mo;
    this.mopen.t = mopen;
    this.mcy.t = mcy;
    this.mcut.t = mcut;
    this.mk.t = mk;
    this.chk.t = chk;
    this.llip.t = llip;
    this.bL.t = bL;
    this.bR.t = bR;
    this.btL.t = btL;
    this.btR.t = btR;
    this.lidB.t = lidB;
    this.pup.t = pup;
    this.spark.t = spark;
    const gy = clamp((this.look[1]! - 1.07) / Math.max(1, this.look[2]!), -0.6, 0.6);
    this.lidT.t = Math.min(1.2, lidT + (st === "asleep" ? 0 : gy * 0.7));
    this.lidT2.t = Math.min(1.2, lidT2 + (st === "asleep" ? 0 : gy * 0.7));
    for (let i = 0; i < steps; i++) {
      this.sy.step(h, kB, zB);
      this.shx.step(h, kB * 0.8, zB + 0.05);
      this.shz.step(h, kB * 0.8, zB + 0.05);
      this.tilt.step(h, 60, 0.45);
      this.yaw.step(h, 40, 0.7);
      this.aL.step(h, 140, 0.35);
      this.aR.step(h, 140, 0.35);
      this.fL.step(h, 80, 0.6);
      this.fR.step(h, 80, 0.6);
      for (const s of [this.mw, this.mh]) s.step(h, 220, 0.75);
      for (const s of [this.mo, this.mopen, this.mcy]) s.step(h, 220, 0.8);
      this.mcut.step(h, 220, 0.9);
      this.mk.step(h, 200, 0.8);
      this.chk.step(h, 150, 0.7);
      this.llip.step(h, 200, 0.9);
      this.bL.step(h, 180, 0.5);
      this.bR.step(h, 180, 0.5);
      this.btL.step(h, 180, 0.6);
      this.btR.step(h, 180, 0.6);
      this.lidT.step(h, 500, 0.9);
      this.lidT2.step(h, 500, 0.9);
      this.lidB.step(h, 300, 0.9);
      this.pup.step(h, 60, 0.9);
      this.spark.step(h, 40, 1);
      if (this.liftV !== 0 || this.lift > 0) {
        this.liftV -= 15 * h;
        this.lift += this.liftV * h;
        if (this.lift < 0 && !(this.hop && this.hop.phase === "air")) {
          this.lift = 0;
          this.liftV = 0;
        }
      }
      // The tufts lag behind the head.
      const drive = -(this.sy.v * 0.1 + this.liftV * 0.05) - this.shx.v * 0.6 - this.tilt.v * 0.4;
      this.tL.t = drive;
      this.tR.t = -drive;
      this.tL.step(h, 150, 0.12);
      this.tR.step(h, 120, 0.12);
    }
    const r = 1 - Math.exp(-dt * this.saccadeRate);
    for (let i = 0; i < 3; i++) this.look[i]! += (this.lookT[i]! - this.look[i]!) * r;
    // Blinks, never while writing or asleep.
    this.blinkT -= dt;
    if (this.blinkT <= 0 && this.blinkDur <= 0 && st !== "writing" && st !== "asleep") {
      this.blinkDur = 0.19;
      this.doubleBlink = this.rand() < 0.2;
      this.blinkT = this.between(2, 5) * calm;
    }
    let lidClose = 0;
    if (this.blinkDur > 0) {
      this.blinkDur -= dt;
      const p = 1 - this.blinkDur / 0.19;
      lidClose = p < 0.4 ? smooth(0, 0.4, p) : 1 - smooth(0.4, 1, p);
      if (this.blinkDur <= 0 && this.doubleBlink) {
        this.doubleBlink = false;
        this.blinkDur = 0.19;
      }
    }
    this.lidClose = lidClose;
  }

  /** Reduced motion and baked sprites: settle on the state's key pose. */
  staticPose(): void {
    this.still = true;
    this.moment = null;
    this.hop = this.state === "needs-you" ? { phase: "wave", t: 0.06 } : null;
    for (let i = 0; i < 60; i++) this.update(1 / 60, 1.2);
    this.lift = 0;
    this.liftV = 0;
    this.sy.x = this.state === "happy" ? 1 : this.sy.t;
    this.sy.v = 0;
    this.shx.x = 0;
    this.shz.x = this.shz.t;
    this.tL.x = 0;
    this.tR.x = 0;
    if (this.state === "idle" || this.state === "happy") this.lookT = [0, 1.4, 5];
    this.lidClose = 0;
    this.blinkDur = 0;
    this.look = this.lookT.slice();
    if (this.state === "needs-you") this.aR.x = 1.6;
    if (this.state === "happy") {
      this.aL.x = 1.25;
      this.aR.x = 1.25;
    }
  }

  /** The shader's uniforms: `small` (0..1) grows the eyes and drops detail below 48 px. */
  uniforms(opts: { small?: number; shadow?: number; frame?: V4 } = {}): Uniforms {
    const d = this.def;
    const small = opts.small ?? 0;
    const sy = this.sy.x;
    const sx = 1 / Math.sqrt(sy);
    const er = 0.2 * TUNE.eye;
    const close = this.lidClose;
    const lt = lerp(this.lidT.x, -0.6, close);
    const lt2 = lerp(this.lidT2.x, -0.6, close);
    const lb = Math.min(this.lidB.x, lerp(1.2, 0.3, close));
    const asleep = this.state === "asleep";
    const open = clamp(this.mopen.x, 0, 1);
    const o: Omit<Uniforms, "g"> = {
      time: this.time,
      pal: this.pal,
      body: [sx, sy, this.shx.x, this.shz.x],
      pose: [this.lift, this.tilt.x, this.yaw.x, TUNE.round],
      look: this.look,
      eye: [er * d.eyes[0], er * d.eyes[1], this.pup.x, this.spark.x],
      lid: [small && !asleep ? Math.max(lt, 0.85) : lt, small && !asleep ? Math.max(lt2, 0.85) : lt2, small && !asleep ? 1.2 : lb, small && !asleep ? 1.2 : lb],
      lidTilt: d.lidTilt,
      mouth: [this.mw.x * (1 - 0.08 * small), this.mh.x * (1 + 0.3 * small), this.mo.x + 0.03 * small, open],
      mouth2: [this.mcy.x, this.mcut.x, open * (1 - clamp(this.mcut.x * 3, 0, 1)), 0],
      teeth: [small > 0.5 ? 0 : d.teeth.rest, d.teeth.slot, d.teeth.row, d.coat.seed],
      brow: [this.bL.x, this.bR.x, this.btL.x, this.btR.x],
      face: [this.mk.x, this.chk.x, this.llip.x * (1 - small), 0],
      coat: [TUNE.coat * d.coat.amt, d.coat.seed, d.coat.scale, 0],
      tuft: [d.tuft.len, d.tuft.spread, d.tuft.bend, d.tuft.thick],
      tuftA: [this.tL.x, this.tR.x, -d.flop[0], d.flop[1]],
      arm: [this.aL.x, this.aR.x, this.fL.x, this.fR.x],
      fx: [TUNE.fuzz, small, opts.shadow ?? 1, this.spark.x],
      frame: opts.frame ?? [1.1, 1.36, 6.0, 1],
    };
    return { ...o, g: faceGeom(TUNE.round, o.eye[0], o.eye[1], small, o.mouth, o.mouth2, o.brow) };
  }
}
