// The WebGL creature behind face() (data-face-impl="webgl-v1"): one shared WebGL2 context for
// every face on the page. Each face keeps its baked still (png-v1, stills.ts) and gets a small 2D canvas on top;
// the shared context draws a face, then the face's canvas copies it. Live only at 48 px or more,
// at most three, on screen and without reduced motion (select.ts); every other face is a baked
// sprite of its state's pose, drawn once and cached. Nothing draws off screen or in a hidden
// tab. Without WebGL2, on a software renderer, or if the shader won't build, faces stay stills.
import type { Ears, FaceState } from "../face.ts";
import { Creature, CREATURE_STATE, defFor, type Uniforms } from "./brain.ts";
import { temperamentFor, type GestureKind, type Way } from "./temperament.ts";
import { ATTEND_SMALL_UNDER, frameFor, LIVE_MAX, pickLive, pixelsFor, smallness, spriteKey } from "./select.ts";

/** The states a face shows while a run of it is open: after the owner's turn, these are drawn live first. */
const RUNNING_STATES = new Set<FaceState>(["think", "read", "write"]);
import { FS, VS } from "./shader.ts";

const UNIFORMS = ["uG0", "uG1", "uG2", "uG3", "uRes", "uOff", "uTime", "uCol", "uBelly", "uCheek", "uCoatA", "uCoatB", "uCoat", "uBody", "uPose", "uLook", "uEye", "uLid", "uLidTilt", "uBrL", "uBrR", "uMouth", "uMouth2", "uFace", "uTeeth", "uTuft", "uTuftA", "uArm", "uFx", "uFrame"] as const;
type U = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
interface Shared {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  U: U;
}

let shared: Shared | null | undefined;

/** True when WebGL runs on the CPU (SwiftShader, llvmpipe and the like). */
export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(renderer);
}
function softwareOnly(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  return isSoftwareRenderer(name);
}
function askedFor(): boolean {
  try {
    return localStorage.getItem("weemuu.creature") === "on";
  } catch {
    return false;
  }
}

function build(): Shared | null {
  if (typeof document === "undefined" || typeof WebGL2RenderingContext === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96;
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: "low-power" });
    if (!gl) return null;
    // A software renderer draws the shader on the CPU: too slow for a face, so faces stay stills,
    // unless this browser asked for the creature anyway (localStorage weemuu.creature = "on").
    if (softwareOnly(gl) && !askedFor()) return null;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
    gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    const U = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])) as U;
    canvas.addEventListener("webglcontextlost", () => {
      // Faces go back to their stills; a new context is tried on the next face.
      shared = undefined;
      for (const e of entries) e.node.classList.remove("wf--gl");
    });
    return { canvas, gl, U };
  } catch {
    return null;
  }
}

/** The shared context, made on first use; null when WebGL2 or the shader isn't there. */
function context(): Shared | null {
  if (shared === undefined) shared = build();
  return shared;
}

/** True when faces can be drawn as the creature here. */
export const creatureAvailable = (): boolean => context() !== null;

function draw(R: Shared, u: Uniforms, px: number): void {
  const { gl, U } = R;
  if (R.canvas.width < px || R.canvas.height < px) {
    R.canvas.width = Math.max(R.canvas.width, px);
    R.canvas.height = Math.max(R.canvas.height, px);
  }
  gl.viewport(0, 0, R.canvas.width, R.canvas.height);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.viewport(0, 0, px, px);
  gl.uniform2f(U.uRes, px, px);
  gl.uniform2f(U.uOff, 0, 0);
  gl.uniform1f(U.uTime, u.time);
  gl.uniform3fv(U.uCol, u.pal.base);
  gl.uniform3fv(U.uBelly, u.pal.belly);
  gl.uniform3fv(U.uCheek, u.pal.cheek);
  gl.uniform4fv(U.uBody, u.body);
  gl.uniform4fv(U.uPose, u.pose);
  gl.uniform3fv(U.uLook, u.look);
  gl.uniform4fv(U.uEye, u.eye);
  gl.uniform4fv(U.uLid, u.lid);
  gl.uniform1f(U.uLidTilt, u.lidTilt);
  gl.uniform4fv(U.uMouth, u.mouth);
  gl.uniform4fv(U.uMouth2, u.mouth2);
  gl.uniform4fv(U.uFace, u.face);
  gl.uniform4fv(U.uTeeth, u.teeth);
  gl.uniform4fv(U.uBrL, u.g[4]!);
  gl.uniform4fv(U.uBrR, u.g[5]!);
  gl.uniform3fv(U.uCoatA, u.pal.coatA);
  gl.uniform3fv(U.uCoatB, u.pal.coatB);
  gl.uniform4fv(U.uCoat, u.coat);
  gl.uniform4fv(U.uTuft, u.tuft);
  gl.uniform4fv(U.uTuftA, u.tuftA);
  gl.uniform4fv(U.uArm, u.arm);
  gl.uniform4fv(U.uFx, u.fx);
  gl.uniform4fv(U.uFrame, u.frame);
  gl.uniform4fv(U.uG0, u.g[0]!);
  gl.uniform4fv(U.uG1, u.g[1]!);
  gl.uniform4fv(U.uG2, u.g[2]!);
  gl.uniform4fv(U.uG3, u.g[3]!);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Copies what the shared context just drew (its bottom-left px square) onto a 2D canvas. */
function blit(R: Shared, to: CanvasRenderingContext2D, px: number): void {
  to.clearRect(0, 0, px, px);
  to.drawImage(R.canvas, 0, R.canvas.height - px, px, px, 0, 0, px, px);
}

interface Entry {
  id: number;
  node: HTMLElement;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  creature: Creature;
  look: string;
  size: number;
  state: FaceState;
  onScreen: boolean;
  live: boolean;
  /** What the canvas shows now: a sprite key, or "live". */
  shows: string | null;
  born: number;
  connected: boolean;
  /** What the eyes look at (lookAt): an element on the page, held until it is cleared. */
  target: Element | null;
}

const entries = new Set<Entry>();
let liveMax = LIVE_MAX;
/**
 * How many faces may be live at once on this page: three (select.ts) unless a page with a few big
 * faces and nothing else asks for more (the commercial, promo.html). At most eight.
 */
export function setLiveMax(n: number): void {
  liveMax = Math.max(1, Math.min(8, Math.round(n)));
  schedule();
}
const sprites = new Map<string, HTMLCanvasElement>();
const SPRITE_CACHE = 240;
let nextId = 1;
let raf = 0;
let last = 0;
let observer: IntersectionObserver | null = null;
let wired = false;
let pointer: [number, number] | null = null;
let pointerAt = -99;
const reducedQuery = () => (typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null);

function wire(): void {
  if (wired) return;
  wired = true;
  observer =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver((list) => {
          for (const it of list) for (const e of entries) if (e.node === it.target) e.onScreen = it.isIntersecting;
          schedule();
        })
      : null;
  document.addEventListener("visibilitychange", () => schedule());
  reducedQuery()?.addEventListener("change", () => {
    for (const e of entries) e.shows = null;
    schedule();
  });
  addEventListener(
    "pointermove",
    (ev) => {
      pointer = [ev.clientX, ev.clientY];
      pointerAt = performance.now() / 1000;
    },
    { passive: true },
  );
}

function schedule(): void {
  if (!raf && typeof requestAnimationFrame === "function") raf = requestAnimationFrame(tick);
}

function sprite(R: Shared, e: Entry, px: number): HTMLCanvasElement {
  const key = spriteKey(e.look, e.state, px);
  const hit = sprites.get(key);
  if (hit) return hit;
  // A still creature in the state's key pose, with the same look.
  const still = new Creature(e.creature.def, () => 0.5);
  still.setState(CREATURE_STATE[e.state]);
  still.staticPose();
  const small = smallness(e.size);
  draw(R, still.uniforms({ small, shadow: small ? 0.55 : 1, frame: frameFor(e.size) }), px);
  const out = document.createElement("canvas");
  out.width = px;
  out.height = px;
  blit(R, out.getContext("2d")!, px);
  if (sprites.size >= SPRITE_CACHE) sprites.delete(sprites.keys().next().value!);
  sprites.set(key, out);
  return out;
}

/**
 * How long one frame may spend drawing new sprites. A sprite is a full shader pass (on the CPU in
 * a software renderer), so a page with many faces drew them all in one long frame: the page froze
 * and, under load, no face came up for seconds (the creature e2e's flake). Faces beyond the budget
 * stay as they are (stills) and are drawn in the next frames; at least one is drawn per frame.
 */
export const SPRITE_BUDGET_MS = 8;

function tick(now: number): void {
  raf = 0;
  const R = context();
  if (!R || document.hidden) return;
  const t = now / 1000;
  const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
  last = now;
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  // Faces taken off the page are let go; a face not on the page yet waits a while for it.
  for (const e of [...entries]) {
    if (e.node.isConnected) e.connected = true;
    else if (e.connected || now - e.born > 10_000) {
      observer?.unobserve(e.node);
      entries.delete(e);
    }
  }
  const shown = [...entries].filter((e) => e.node.isConnected && e.onScreen);
  const live = pickLive(
    shown.map((e) => ({ id: e.id, size: e.size, onScreen: true, needs: e.state === "needs", running: RUNNING_STATES.has(e.state) })),
    reducedQuery()?.matches ?? false,
    liveMax,
  );
  for (const e of entries) {
    if (!shown.includes(e) && e.live) {
      e.live = false;
      delete e.node.dataset.live;
      // A face that is no longer live does no gesture, whatever it was doing.
      delete e.node.dataset.gesture;
      e.shows = null;
    }
  }
  const clock = () => (typeof performance === "object" ? performance.now() : Date.now());
  const started = clock();
  let drewSprite = false;
  let pending = false;
  for (const e of shown) {
    const px = pixelsFor(e.size, dpr);
    if (e.canvas.width !== px) {
      e.canvas.width = px;
      e.canvas.height = px;
      e.shows = null;
    }
    e.live = live.has(e.id);
    if (e.live) e.node.dataset.live = "true";
    else {
      delete e.node.dataset.live;
      delete e.node.dataset.gesture;
    }
    if (e.live) {
      // A look target (the coffee room: whoever speaks) wins over the pointer while it is set.
      const tr = e.target?.isConnected ? e.target.getBoundingClientRect() : null;
      if (tr) {
        const r = e.node.getBoundingClientRect();
        e.creature.pointer = [(tr.left + tr.width / 2 - (r.left + r.width / 2)) / (r.height * 1.1), -(tr.top + tr.height / 2 - (r.top + r.height * 0.42)) / (r.height * 1.1)];
        e.creature.pointerT = t;
      } else if (pointer && t - pointerAt < 2.5) {
        const r = e.node.getBoundingClientRect();
        e.creature.pointer = [(pointer[0] - (r.left + r.width / 2)) / (r.height * 1.1), -(pointer[1] - (r.top + r.height * 0.42)) / (r.height * 1.1)];
        e.creature.pointerT = pointerAt;
      }
      e.creature.update(dt, t);
      // The gesture under way, for tests and the gallery.
      const g = e.creature.gestureNow;
      if (g) e.node.dataset.gesture = g;
      else delete e.node.dataset.gesture;
      draw(R, e.creature.uniforms({ frame: frameFor(e.size) }), px);
      blit(R, e.ctx, px);
      e.shows = "live";
    } else {
      const key = spriteKey(e.look, e.state, px);
      if (e.shows !== key) {
        // Over this frame's budget, a sprite that isn't drawn yet waits for the next frame.
        if (!sprites.has(key) && drewSprite && clock() - started > SPRITE_BUDGET_MS) {
          pending = true;
          // A cleared canvas never shows: the still stays until its sprite is drawn.
          if (e.shows === null) e.node.classList.remove("wf--gl");
          continue;
        }
        if (!sprites.has(key)) drewSprite = true;
        const s = sprite(R, e, px);
        e.ctx.clearRect(0, 0, px, px);
        e.ctx.drawImage(s, 0, 0);
        e.shows = key;
      }
    }
    e.node.classList.add("wf--gl");
  }
  last = live.size ? now : 0;
  if (live.size || pending) schedule();
}

export interface CreatureFace {
  key: string;
  colour: string;
  ears: Ears;
  seed: string;
  size: number;
  state: FaceState;
  /** How it thinks (agent.way): picks how it moves (temperament.ts). */
  way?: Way | null | undefined;
}

/**
 * Puts the creature on a face; returns how to change its state, or null when faces stay stills
 * here. The still stays underneath until the creature has drawn, and stays the fallback.
 */
export interface CreatureControls {
  setState(s: FaceState): void;
  /** Where the eyes look: an element (held while it is on the page), or null for their own way. */
  lookAt(target: Element | null): void;
  /** A sip from the mug: a squash, a glance down, a blink (live faces only). */
  sip(): void;
  /** A gesture now (live faces only); false when it can't do one now. */
  gesture(kind: GestureKind): boolean;
  /** A new way of thinking: how it moves from now on. */
  setWay(way: Way | null): void;
}

export function attachCreature(node: HTMLElement, o: CreatureFace): CreatureControls | null {
  if (!context()) return null;
  wire();
  const canvas = document.createElement("canvas");
  canvas.className = "wf-gl";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const def = defFor({ key: o.key, colour: o.colour, ears: o.ears, seed: o.seed });
  const creature = new Creature(def, Math.random, temperamentFor({ key: o.key, seed: o.seed, way: o.way, energy: def.energy, calm: def.calm }));
  creature.setState(CREATURE_STATE[o.state]);
  // The alive Work page (8 Dec): a small face that waits for the owner waves, then attends 30 s, not 8, so a board left open is calm.
  creature.attendFor = o.size < ATTEND_SMALL_UNDER ? 30 : 8;
  const e: Entry = {
    id: nextId++,
    node,
    canvas,
    ctx,
    creature,
    look: `${def.id}:${o.colour}:${o.ears}`,
    size: o.size,
    state: o.state,
    onScreen: !observer,
    live: false,
    shows: null,
    born: typeof performance === "object" ? performance.now() : 0,
    connected: false,
    target: null,
  };
  entries.add(e);
  node.append(canvas);
  node.dataset.faceImpl = "webgl-v1";
  observer?.observe(node);
  // A poke on a live face: a squash and a giggle.
  canvas.addEventListener("pointerdown", () => {
    if (!e.live) return;
    e.creature.poke();
    schedule();
  });
  schedule();
  return {
    setState: (s) => {
      e.state = s;
      e.creature.setState(CREATURE_STATE[s]);
      schedule();
    },
    lookAt: (target) => {
      e.target = target;
      schedule();
    },
    sip: () => {
      if (!e.live) return;
      e.creature.sip();
      schedule();
    },
    gesture: (kind) => {
      if (!e.live) return false;
      const ok = e.creature.gesture(kind);
      schedule();
      return ok;
    },
    setWay: (way) => {
      e.creature.setTemper(temperamentFor({ key: o.key, seed: o.seed, way, energy: def.energy, calm: def.calm }));
      schedule();
    },
  };
}

/**
 * A still of the creature in its idle key pose, as a canvas: what `pnpm logo` bakes into the PNG
 * stills (stills.ts) and the logo. Null where the creature can't be drawn.
 */
export function bakeStill(o: { key: string; colour: string; ears: Ears; seed?: string }, size: number, px: number): HTMLCanvasElement | null {
  const R = context();
  if (!R) return null;
  const still = new Creature(defFor({ key: o.key, colour: o.colour, ears: o.ears, seed: o.seed ?? o.colour }), () => 0.5);
  still.setState("idle");
  still.staticPose();
  const small = smallness(size);
  draw(R, still.uniforms({ small, shadow: small ? 0.55 : 1, frame: frameFor(size) }), px);
  const out = document.createElement("canvas");
  out.width = px;
  out.height = px;
  blit(R, out.getContext("2d")!, px);
  return out;
}

/** For tests and the gallery: how many faces are drawn live now, and how many sprites are cached. */
export const creatureStats = (): { faces: number; live: number; sprites: number } => ({ faces: entries.size, live: [...entries].filter((e) => e.live).length, sprites: sprites.size });
