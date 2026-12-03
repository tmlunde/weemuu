// The Weemuu face, as one component (faces spec round 9, canvas note F1). A wee, squashy dumpling:
// a body that is almost a ball, two soft tufts, giant eyes and a little "u" mouth, in the Weemuu's
// own colour: always the 3D creature, never a flat drawing (decision 7, 29 Nov).
//
//   const f = face({ name: "Duuni", role: "Tech Lead", state: "think", size: 24 });
//   f.setState("write");
//
// Where WebGL2 is there, the WebGL creature (creature/renderer.ts, data-face-impl="webgl-v1")
// draws the face live or as a baked sprite of its state. Underneath, and where there is no WebGL,
// is a baked PNG still of the same creature in idle (creature/stills.ts, data-face-impl="png-v1"),
// rendered by `pnpm logo`. The needs-you mark is a yellow dot over either. The interface (face(),
// FaceOptions, FaceState, setState, data-face-impl) is the same either way.
import { castFor } from "./brand.ts";
import { attachCreature } from "./creature/renderer.ts";
import { SMALL_MAX, STILL_LOOKS, stillName, stillSrc } from "./creature/stills.ts";
import { colourFor } from "./avatar.ts";
import { isGesture, isWay, type GestureKind, type Way } from "./creature/temperament.ts";
import { palette, weemuu } from "./tokens.ts";

export type FaceState = "idle" | "think" | "read" | "write" | "happy" | "surprised" | "needs" | "asleep";
export const FACE_STATES: readonly FaceState[] = ["idle", "think", "read", "write", "happy", "surprised", "needs", "asleep"];
/** The states that loop: idle (breath and blink), working (think, read, write) and needs you.
 *  Happy boings once; surprised and asleep hold their pose. */
export const MOVING_STATES: readonly FaceState[] = ["idle", "think", "read", "write", "needs"];

export type Ears = "tuft" | "long" | "nub" | "flop";
export type Cue = "none" | "headset" | "pencil" | "goggles";

export interface FaceLook {
  ears: Ears;
  /** Which eye is the bigger one: lr = left, rl = right. */
  eyes: "lr" | "rl";
  /** One small front tooth, never two. */
  tooth: boolean;
  /** A small role cue, from 48 px only. */
  cue: Cue;
}

export interface FaceOptions {
  /** The Weemuu's name: picks its look and colour when it is in the cast. */
  name: string;
  /** Its colour; defaults to the cast colour, else a stable one from its id. */
  colour?: string | undefined;
  state?: FaceState | undefined;
  /** Size in px; 16, 24, 32, 48, 88 and 96 are the drawn sizes. Default 40. */
  size?: number | undefined;
  /** Its role ("Tech Lead"): picks the cast look when the name doesn't, and is said after the name. */
  role?: string | null | undefined;
  /** A stable id for a Weemuu outside the cast. */
  id?: string | undefined;
  /** Set when the name is written right next to the face, so screen readers don't hear it twice. */
  decorative?: boolean | undefined;
  /** Override the look (the face editor). */
  look?: Partial<FaceLook> | undefined;
  /** How it thinks (agent.way): how it moves. Defaults to the one the shell gave for its id. */
  way?: Way | null | undefined;
}

export interface FaceElement extends HTMLSpanElement {
  setState(state: FaceState): void;
  readonly faceState: FaceState;
  /** A click or tap: the prototype's laugh (happy, one boing), once, then back to its state. */
  laugh(): void;
  /** Where the eyes look (the coffee room: whoever speaks); null gives them back their own way. */
  lookAt(target: Element | null): void;
  /** A sip from its mug (the coffee room's idle beat); nothing with reduced motion or as a still. */
  sip(): void;
  /** A small gesture now (a stretch, a yawn, a peek...): false when it can't (reduced motion, a still, not live). */
  gesture(kind: GestureKind): boolean;
  /** A new way of thinking (the owner changed it): how it moves from now on. */
  setWay(way: Way | null): void;
}

/** How long a laugh shows: the 560 ms boing, then the open smile a moment, then back. */
export const LAUGH_MS = 900;
const reducedMotion = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The brand Weemuu's yellow, and each named Weemuu's look. Anyone else: tufts, no cue. */
const LOOKS: Record<string, FaceLook & { colour?: string }> = {
  weemuu: { ears: "tuft", eyes: "lr", tooth: false, cue: "none", colour: palette.yourTurn },
  duuni: { ears: "tuft", eyes: "lr", tooth: false, cue: "headset" },
  feeni: { ears: "long", eyes: "rl", tooth: true, cue: "pencil" },
  formi: { ears: "nub", eyes: "lr", tooth: false, cue: "goggles" },
  kooti: { ears: "flop", eyes: "rl", tooth: true, cue: "none" },
};

/** A colour mixed toward white: the cheeks. */
export function tint(hex: string, t: number): string {
  const h = hex.replace("#", "");
  const n = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  return `#${n.map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/**
 * Which look a Weemuu has: the cast member's by name, else tufts in a colour from its id. Only its
 * identity counts (its id and name), never its role: every page draws the same face for the same
 * Weemuu whether or not it knows the role (step-10 finding: a Tech Lead was purple on Needs you
 * and green on its record). `role` is accepted for callers' convenience and ignored.
 */
export function lookFor(o: { name: string; role?: string | null | undefined; id?: string | undefined }): FaceLook & { key: string; colour: string } {
  const member = castFor({ name: o.name, role: null });
  const byName = norm(o.name);
  const key = LOOKS[byName] ? byName : member && LOOKS[member.id] ? member.id : "";
  const base = LOOKS[key];
  const seed = o.id ?? o.name;
  const colour = base?.colour ?? member?.colour ?? colourFor(seed);
  if (base) return { key, ears: base.ears, eyes: base.eyes, tooth: base.tooth, cue: base.cue, colour };
  // Anyone else: tufts, and the bigger eye on a stable side.
  return { key: "", ears: "tuft", eyes: colourFor(`${seed}:eyes`) === weemuu[0] ? "rl" : "lr", tooth: false, cue: "none", colour };
}

/** A face the owner can change (the face editor): its colour and its ears. */
export type SavedFace = { colour: string; ears: Ears };

const savedFaces = new Map<string, SavedFace>();
/** The faces the owner gave Weemuus (GET /api/agents/faces), by agent id: every face drawn after uses them. */
export function setSavedFaces(faces: Record<string, SavedFace>): void {
  savedFaces.clear();
  for (const [id, f] of Object.entries(faces)) if (f && typeof f.colour === "string" && typeof f.ears === "string") savedFaces.set(id, { colour: f.colour, ears: f.ears });
}
const faceWays = new Map<string, Way>();
/** How each Weemuu thinks (GET /api/shell's team), by agent id: how every face drawn after moves. */
export function setFaceWays(ways: Record<string, unknown>): void {
  faceWays.clear();
  for (const [id, w] of Object.entries(ways)) if (isWay(w)) faceWays.set(id, w);
}
/** One Weemuu's way changed (its page): faces drawn after move the new way. */
export function setFaceWay(id: string, way: Way | null): void {
  if (way) faceWays.set(id, way);
  else faceWays.delete(id);
}
/** The way the shell gave this Weemuu, if any. */
export const faceWay = (id: string | undefined): Way | null => (id ? (faceWays.get(id) ?? null) : null);

/** The face the owner gave this Weemuu, if any. */
export const savedFace = (id: string | undefined): SavedFace | null => (id ? (savedFaces.get(id) ?? null) : null);

/** The face a Weemuu has without one of its own: its cast's colour and ears. */
export function castFace(o: { name: string; role?: string | null | undefined; id?: string | undefined }): SavedFace {
  const l = lookFor(o);
  return { colour: l.colour, ears: l.ears };
}

/** The cast looks' colours and ears, for `pnpm logo` (stills.ts stillSpecs). */
export const STILL_CAST = Object.fromEntries(STILL_LOOKS.map((k) => [k, castFace({ name: k })])) as Record<(typeof STILL_LOOKS)[number], SavedFace>;

/** The still under the creature: the creature itself, baked (png-v1); never a drawing. */
function still(size: number, name: string): HTMLElement {
  const img = document.createElement("img");
  img.className = "wf-still";
  img.setAttribute("src", stillSrc(name, size));
  img.setAttribute("alt", "");
  img.setAttribute("aria-hidden", "true");
  img.setAttribute("draggable", "false");
  img.setAttribute("decoding", "async");
  return img;
}

/** The needs-you mark: a yellow dot with a Spruce ring, top right, shown in the needs state only (face.css). */
function mark(size: number): HTMLElement {
  const dot = document.createElement("span");
  dot.className = size > SMALL_MAX ? "wf-mark wf-mark--big" : "wf-mark";
  dot.setAttribute("aria-hidden", "true");
  return dot;
}

/** What a screen reader hears: "Duuni, Tech Lead". */
export function faceLabel(name: string, role?: string | null): string {
  const n = name.trim() || "A Weemuu";
  return role?.trim() ? `${n}, ${role.trim()}` : n;
}

/** The Weemuu face: an element (role="img" with its name) whose state can change. */
export function face(opts: FaceOptions): FaceElement {
  const size = Math.max(12, Math.round(opts.size ?? 40));
  const found = lookFor(opts);
  const own0 = savedFace(opts.id);
  const look: FaceLook = { ears: opts.look?.ears ?? own0?.ears ?? found.ears, eyes: opts.look?.eyes ?? found.eyes, tooth: opts.look?.tooth ?? found.tooth, cue: opts.look?.cue ?? found.cue };
  const colour = opts.colour ?? own0?.colour ?? found.colour;
  const node = document.createElement("span") as unknown as FaceElement;
  node.className = "wf";
  if (found.key) node.classList.add(`bk-${found.key}`);
  node.dataset.faceImpl = "png-v1";
  node.dataset.size = String(size);
  // Who it is, as drawn: the same Weemuu has the same colour and ears on every page.
  node.dataset.colour = colour;
  node.dataset.ears = look.ears;
  node.style.setProperty("--face-size", `${size}px`);
  node.style.setProperty("--avatar-bg", colour);
  if (opts.decorative) node.setAttribute("aria-hidden", "true");
  else {
    node.setAttribute("role", "img");
    node.setAttribute("aria-label", faceLabel(opts.name, opts.role));
  }
  const own = colour.toUpperCase() === found.colour.toUpperCase() && look.ears === found.ears;
  node.dataset.still = stillName({ key: found.key, colour, ears: look.ears, own });
  node.append(still(size, node.dataset.still), mark(size));
  let current: FaceState = "idle";
  let flip = false;
  let laughing: ReturnType<typeof setTimeout> | null = null;
  const paint = (s: FaceState, changed: boolean) => {
    for (const st of FACE_STATES) node.classList.remove(`st-${st}`);
    node.classList.remove("st-a", "st-b", "wf-changed");
    node.classList.add(`st-${s}`);
    // Each change replays its keyframes: alternate a and b, which name different keyframes.
    flip = !flip;
    node.classList.add(flip ? "st-a" : "st-b");
    if (changed) node.classList.add("wf-changed");
  };
  const apply = (s: FaceState, changed: boolean) => {
    current = s;
    node.dataset.state = s;
    // During a laugh the new state waits; it shows when the laugh ends.
    if (!laughing) paint(s, changed);
  };
  apply(FACE_STATES.includes(opts.state as FaceState) ? (opts.state as FaceState) : "idle", false);
  const creature = attachCreature(node, { key: found.key, colour, ears: look.ears, seed: opts.id ?? opts.name, size, state: current, way: opts.way ?? faceWay(opts.id) });
  Object.defineProperty(node, "faceState", { get: () => current });
  node.setState = (s: FaceState) => {
    if (!FACE_STATES.includes(s) || s === current) return;
    apply(s, true);
    if (!laughing) creature?.setState(s);
  };
  node.laugh = () => {
    // Reduced motion: no laugh (the boing is motion, and the pose alone would only flash).
    if (reducedMotion()) return;
    if (laughing) clearTimeout(laughing);
    paint("happy", true);
    creature?.setState("happy");
    node.classList.add("wf-laugh");
    laughing = setTimeout(() => {
      laughing = null;
      node.classList.remove("wf-laugh");
      paint(current, false);
      creature?.setState(current);
    }, LAUGH_MS);
  };
  node.lookAt = (target: Element | null) => creature?.lookAt(target);
  // A sip: never with reduced motion (the room keeps still).
  node.sip = () => {
    if (!reducedMotion()) creature?.sip();
  };
  node.gesture = (kind: GestureKind) => !reducedMotion() && isGesture(kind) && (creature?.gesture(kind) ?? false);
  node.setWay = (way: Way | null) => creature?.setWay(way);
  // A click or tap on the face. The click goes on: in a button or a link, its own action still
  // happens. No tabindex, so the face is no extra keyboard stop.
  node.addEventListener("click", () => node.laugh());
  return node;
}
