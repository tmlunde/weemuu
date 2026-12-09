// The release party (party.html): its data's shape, its words, who does what, when, and where
// everything stands, as pure maths. party.ts draws every frame from the time alone, so any moment
// of the film looks the same however it was reached (Replay, Skip, ?t= for a still).
// The data is GET /api/party/:ref (crew-server lean/party.ts): the task, its project, the Weemuus
// who worked on it, the owner's touches, its parts, and its places: the web live, the App Store
// and Google Play not yet (stores come later; the film never pretends they are there).
import type { FaceState, GestureKind } from "@workforce/ui";

export interface PartyPlace {
  id: "web" | "app_store" | "google_play";
  name: string;
  state: "live" | "not_yet";
  url: string | null;
  host: string | null;
}
export interface PartyWeemuu {
  id: string;
  name: string;
  role: string;
  face: { colour: string; ears: string } | null;
  gone: boolean;
}
export interface PartyView {
  ref: string;
  title: string;
  project: { id: string; name: string } | null;
  liveAt: string;
  places: PartyPlace[];
  team: PartyWeemuu[];
  more: number;
  askedBy: string | null;
  touches: number;
  parts: number;
  seenAt: string | null;
}
export interface PartyWaiting {
  ref: string;
  title: string;
  project: string | null;
  liveAt: string;
  url: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const strOrNull = (v: unknown) => v === null || isStr(v);
const HEX = /^#[0-9a-f]{6}$/i;
const EARS = ["tuft", "long", "nub", "flop"];
const PLACES = ["web", "app_store", "google_play"];
/** An address the party may link to: https only. */
const isHttps = (v: unknown): v is string => isStr(v) && /^https:\/\/[^\s/]+/i.test(v);

function isPlace(v: unknown): v is PartyPlace {
  return isObj(v) && PLACES.includes(v.id as string) && isStr(v.name) && (v.state === "live" || v.state === "not_yet") && (v.url === null || isHttps(v.url)) && strOrNull(v.host);
}
function isWeemuu(v: unknown): v is PartyWeemuu {
  return isObj(v) && isStr(v.id) && isStr(v.name) && isStr(v.role) && typeof v.gone === "boolean" && (v.face === null || (isObj(v.face) && isStr(v.face.colour) && HEX.test(v.face.colour) && EARS.includes(v.face.ears as string)));
}

/** GET /api/party/:ref, checked; null from an older server or a bad answer. */
export function partyOf(v: unknown): PartyView | null {
  if (!isObj(v) || !isStr(v.ref) || !isStr(v.title) || !isStr(v.liveAt) || Number.isNaN(Date.parse(v.liveAt))) return null;
  if (!(v.project === null || (isObj(v.project) && isStr(v.project.id) && isStr(v.project.name)))) return null;
  if (!Array.isArray(v.places) || !v.places.every(isPlace) || !Array.isArray(v.team) || !v.team.every(isWeemuu)) return null;
  if (!isNum(v.more) || !isNum(v.touches) || !isNum(v.parts) || !strOrNull(v.askedBy) || !strOrNull(v.seenAt)) return null;
  return v as unknown as PartyView;
}

/** GET /api/party, checked: the parties not watched yet; [] from a bad answer. */
export function waitingOf(v: unknown): PartyWaiting[] {
  if (!isObj(v) || !Array.isArray(v.waiting)) return [];
  return v.waiting.filter((x): x is PartyWaiting => isObj(x) && isStr(x.ref) && isStr(x.title) && strOrNull(x.project) && isStr(x.liveAt) && isHttps(x.url));
}

export const partyHref = (ref: string): string => `/party.html?task=${encodeURIComponent(ref)}`;
/** The task the page is for, from its address; null when it names none. */
export function refOf(search: string): string | null {
  const t = new URLSearchParams(search).get("task")?.trim() ?? "";
  return /^[A-Za-z][A-Za-z0-9]{1,9}-\d{1,9}$/.test(t) ? t.toUpperCase() : null;
}

/** "app.earnest.io": an address without its scheme and its last slash. */
export function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}

/** "Duuni, Nuvi and Pemi". */
export const listWords = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** "Made by you, with Duuni, Nuvi and Pemi." (and "2 more" past the named ones). */
export function madeBy(p: Pick<PartyView, "team" | "more">): string {
  const names = p.team.map((w) => w.name);
  if (p.more) names.push(`${p.more} more`);
  return names.length ? `Made by you, with ${listWords(names)}.` : "Made by you.";
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "9 December 2026", in the browser's own day. */
export function dayWords(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export const webOf = (p: Pick<PartyView, "places">): PartyPlace | null => p.places.find((x) => x.id === "web" && x.state === "live" && x.url) ?? null;
export const liveCount = (p: Pick<PartyView, "places">): number => p.places.filter((x) => x.state === "live").length;

/** One place in words: "Web, live at app.earnest.io" or "App Store, not yet". */
export function placeWords(x: PartyPlace): string {
  if (x.state === "live") return x.url ? `${x.name}, live at ${hostOf(x.url)}` : `${x.name}, live`;
  return `${x.name}, not yet`;
}

/** The numbers the credits count up. */
export function numbersOf(p: Pick<PartyView, "touches" | "parts" | "places">): { n: number; label: string }[] {
  const live = liveCount(p);
  return [
    { n: p.touches, label: p.touches === 1 ? "time you stepped in" : "times you stepped in" },
    { n: p.parts, label: p.parts === 1 ? "part" : "parts" },
    { n: 1, label: "release" },
    { n: live, label: live === 1 ? "place it lives" : "places it lives" },
  ];
}

/** The whole party in words, for a screen reader and for anyone who keeps it still. */
export function summary(p: PartyView): string {
  const web = webOf(p);
  const later = p.places.filter((x) => x.state === "not_yet").map((x) => x.name);
  const who = p.team.map((w) => `${w.name} (${w.role})`);
  if (p.more) who.push(`${p.more} more`);
  return [
    `The release party for ${p.ref}, ${p.title}${p.project ? `, in ${p.project.name}` : ""}.`,
    web?.url ? `It went live on the web at ${hostOf(web.url)} on ${dayWords(p.liveAt)}.` : `It went live on ${dayWords(p.liveAt)}.`,
    later.length ? `${listWords(later)}: not yet.` : "",
    who.length ? `Made by you, with ${listWords(who)}.` : "Made by you.",
    `You stepped in ${p.touches} ${p.touches === 1 ? "time" : "times"}; it had ${p.parts} ${p.parts === 1 ? "part" : "parts"}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Play the film, or show the still end card with Play the party: reduced motion keeps it still. */
export const startsStill = (o: { reduced: boolean; at: number | null }): boolean => o.reduced || o.at !== null;

// ---------- the cast: who does what at the party ----------

/** The stage holds this many; the credits name the rest. */
export const STAGE_MAX = 8;
/** What a Weemuu does at the party: ticks the list, fans the swatches, throws words, high-fives, jumps. */
export type Act = "list" | "fan" | "words" | "five" | "jump" | "sway";
export interface Actor extends PartyWeemuu {
  /** Its place on stage, left to right. */
  slot: number;
  act: Act;
}

const family = (role: string): string => {
  const r = role.toLowerCase();
  if (/test|qa|check/.test(r)) return "tester";
  if (/design/.test(r)) return "designer";
  if (/writ|copy|content|doc/.test(r)) return "writer";
  if (/lead|architect|cto/.test(r)) return "lead";
  if (/engineer|develop|build|program/.test(r)) return "engineer";
  return "other";
};

/**
 * Who stands where, and what each does (the prototype's party, from roles, not names): the Tester
 * ticks the list, the Designer fans the swatches, the Writer throws words, a Tech Lead and an
 * Engineer high-five (they stand side by side in the middle), the rest jump, one sways.
 */
export function castOf(team: readonly PartyWeemuu[]): Actor[] {
  const on = team.slice(0, STAGE_MAX);
  const acts = new Map<string, Act>();
  const take = (fam: string, act: Act) => {
    const w = on.find((x) => !acts.has(x.id) && family(x.role) === fam);
    if (w) acts.set(w.id, act);
    return w ?? null;
  };
  take("tester", "list");
  take("designer", "fan");
  take("writer", "words");
  // The high five: a lead and an engineer, else any two left.
  let a = on.find((x) => !acts.has(x.id) && family(x.role) === "lead") ?? null;
  let b = on.find((x) => !acts.has(x.id) && x !== a && family(x.role) === "engineer") ?? null;
  const rest = () => on.filter((x) => !acts.has(x.id) && x !== a && x !== b);
  if (!a) a = rest()[0] ?? null;
  if (!b) b = rest()[0] ?? null;
  if (a && b) {
    acts.set(a.id, "five");
    acts.set(b.id, "five");
  } else a = b = null;
  // One alone does the list: a party of one still ticks it.
  if (on.length === 1) acts.set(on[0]!.id, "list");
  let swayed = false;
  for (const x of on)
    if (!acts.has(x.id)) {
      acts.set(x.id, swayed ? "jump" : "sway");
      swayed = true;
    }
  // Order on stage: the high-five pair side by side in the middle, the others around them.
  const others = on.filter((x) => x !== a && x !== b);
  const order: PartyWeemuu[] = [...others];
  if (a && b) order.splice(Math.floor(others.length / 2), 0, a, b);
  return order.map((x, slot) => ({ ...x, slot, act: acts.get(x.id)! }));
}

// ---------- the score ----------

/** When each scene runs, in seconds. The film ends on the still end card at END. */
export const T = {
  askIn: 0.3,
  tap: 1.15,
  yes: 2.0,
  askOut: 2.4,
  pathIn: 2.6,
  /** The stations: on (working) and done; the stores only say "Not yet". */
  merge: [3.0, 3.9],
  build: [4.4, 7.0],
  web: [7.4, 8.2],
  appStore: [8.6, 8.6],
  googlePlay: [8.95, 8.95],
  pathOut: 9.7,
  live: 10.0,
  night: 12.9,
  party: 13.3,
  partyOut: 19.3,
  credits: 19.45,
  rollEnd: 27.9,
  end: 28.1,
  END: 29.6,
} as const;
export const END = T.END;
/** The party's own beats (seconds from its start, T.party). */
export const JUMPS = [0.65, 1.55, 2.45, 4.15, 5.05];
export const FIVES = [1.25, 3.75];
export const TWIRLS = [0.9, 3.0, 5.0];
export const TICKS = [1.45, 2.0, 2.55, 3.1];
export const WORDS = ["shipped!", "live", "yes!", "thank you", "hooray", "ta-da", "done & done", "release!"];
export const WORDS_AT = [0.85, 1.3, 1.8, 2.3, 2.9, 3.4, 4.0, 4.5];

export interface Cue {
  at: number;
  /** An actor's slot, or every one. */
  who: number | "all";
  state?: FaceState;
  gesture?: GestureKind;
  laugh?: boolean;
}

/** Every face's beats, from the cast: who reacts to which station, the party, the end. */
export function cuesFor(cast: readonly Actor[], askedBy: string | null): Cue[] {
  const c: Cue[] = [];
  const asker = Math.max(0, cast.findIndex((a) => a.name === askedBy));
  const tester = cast.findIndex((a) => a.act === "list");
  const all = (at: number, state: FaceState, gap = 0.06) => cast.forEach((_, i) => c.push({ at: +(at + i * gap).toFixed(3), who: i, state }));
  all(0, "idle", 0);
  c.push({ at: 0.2, who: asker, state: "needs" });
  c.push({ at: T.yes + 0.08, who: asker, state: "happy" });
  cast.forEach((_, i) => i !== asker && c.push({ at: T.yes + 0.2 + i * 0.05, who: i, state: i % 3 === 1 ? "surprised" : "happy" }));
  all(T.merge[0], "read", 0.05);
  c.push({ at: T.merge[0], who: asker, state: "write" });
  c.push({ at: T.merge[1], who: asker, state: "happy" });
  // Build: everyone works; the tester thinks hardest.
  cast.forEach((a, i) => c.push({ at: +(T.build[0] + i * 0.05).toFixed(3), who: i, state: (["think", "read", "write"] as const)[i % 3]! }));
  if (tester >= 0) c.push({ at: T.build[0] + 1.4, who: tester, gesture: "scratch" });
  c.push({ at: T.build[1] + 0.02, who: tester >= 0 ? tester : 0, state: "happy" });
  all(T.web[1] + 0.02, "happy", 0.07);
  // The stores: not yet. A look, a shrug, then back to the web.
  all(T.appStore[0], "surprised", 0.04);
  all(T.googlePlay[0] + 0.45, "idle", 0.05);
  all(T.live + 0.6, "happy", 0.06);
  all(T.night - 0.3, "idle", 0.1);
  all(T.party - 0.25, "happy", 0.05);
  cast.forEach((_, i) => c.push({ at: T.party - 0.1 + i * 0.04, who: i, laugh: true }));
  cast.forEach((a, i) => {
    if (a.act === "sway") c.push({ at: T.party + 0.9, who: i, gesture: "sway" }, { at: T.party + 3.6, who: i, gesture: "sway" });
    if (a.act === "five") FIVES.forEach((f) => c.push({ at: T.party + f, who: i, laugh: true }));
  });
  all(T.credits + 0.1, "happy", 0.05);
  all(T.end - 0.4, "idle", 0.05);
  cast.forEach((_, i) => c.push({ at: +(T.end + 0.6 + i * 0.07).toFixed(3), who: i, laugh: true }));
  return c.sort((x, y) => x.at - y.at);
}

/** The cues after `prev` up to and including `now`, each once across frames; from the top when prev < 0. */
export function cuesBetween(cues: readonly Cue[], prev: number, now: number): Cue[] {
  return cues.filter((c) => (prev < 0 ? c.at >= 0 : c.at > prev) && c.at <= now);
}

export interface Station {
  id: "merge" | "build" | "web" | "app_store" | "google_play";
  name: string;
  on: number;
  done: number;
  /** While it works, and once it is done. */
  act: string;
  ok: string;
  /** A store: it never runs, it says Not yet. */
  later: boolean;
}
/** The way to live: merged, built by the site's host, the web; the stores not yet. */
export function stationsOf(p: Pick<PartyView, "places" | "parts">): Station[] {
  const web = webOf(p);
  const host = web?.host && web.host !== "its host" ? web.host : null;
  const store = (id: "app_store" | "google_play", at: readonly number[]): Station => {
    const x = p.places.find((y) => y.id === id);
    const live = x?.state === "live";
    return { id, name: x?.name ?? (id === "app_store" ? "App Store" : "Google Play"), on: at[0]!, done: at[1]!, act: "Not yet", ok: live ? "Live" : "Not yet", later: !live };
  };
  return [
    { id: "merge", name: "Merge", on: T.merge[0], done: T.merge[1], act: "Merging", ok: "Merged", later: false },
    { id: "build", name: "Build", on: T.build[0], done: T.build[1], act: "Building", ok: host ? `Built on ${host}` : "Built", later: false },
    { id: "web", name: "Web", on: T.web[0], done: T.web[1], act: "Going live", ok: web?.url ? hostOf(web.url) : "Live", later: false },
    store("app_store", T.appStore),
    store("google_play", T.googlePlay),
  ];
}

// ---------- motion ----------

export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** How far t is through a..b, 0..1. */
export const prog = (t: number, a: number, b: number): number => clamp((t - a) / (b - a), 0, 1);
export const outCubic = (p: number): number => 1 - (1 - p) ** 3;
export const inCubic = (p: number): number => p * p * p;
export const ioCubic = (p: number): number => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
export const ioSine = (p: number): number => -(Math.cos(Math.PI * p) - 1) / 2;
export const outBack = (p: number, s = 1.70158): number => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2;
export const inBack = (p: number, s = 1.70158): number => (s + 1) * p * p * p - s * p * p;
export const bell = (p: number): number => Math.sin(Math.PI * clamp(p, 0, 1));

/** A hop: crouch, up and down, a squash on landing. */
export function hop(t: number, t0: number, h: number, dur = 0.56): { y: number; sx: number; sy: number } {
  const a = prog(t, t0 - 0.14, t0);
  const p = prog(t, t0, t0 + dur);
  const l = prog(t, t0 + dur, t0 + dur + 0.22);
  let y = 0;
  let sy = 1;
  if (a > 0 && p === 0) sy = 1 - 0.14 * bell(a * 0.5);
  if (p > 0 && p < 1) {
    y = -h * 4 * p * (1 - p);
    sy = 1 + 0.08 * bell(p * 2);
  }
  if (p >= 1 && l > 0 && l < 1) sy = 1 - 0.16 * Math.sin(Math.PI * l) * (1 - l);
  return { y, sx: 1 / sy, sy };
}

/** The build's progress: it stalls once or twice, as builds do. */
export function buildProgress(t: number): number {
  const p = prog(t, T.build[0], T.build[1]);
  const k: [number, number][] = [[0, 0], [0.22, 0.34], [0.38, 0.41], [0.62, 0.78], [0.78, 0.86], [1, 1]];
  for (let i = 1; i < k.length; i++) if (p <= k[i]![0]) return lerp(k[i - 1]![1], k[i]![1], ioSine((p - k[i - 1]![0]) / (k[i]![0] - k[i - 1]![0])));
  return 1;
}

/** A station's state at t: 0 waiting, 1 working, 2 done; a store goes straight to "not yet" (3). */
export function stationState(s: Pick<Station, "on" | "done" | "later">, t: number): 0 | 1 | 2 | 3 {
  if (t < s.on) return 0;
  if (s.later) return 3;
  return t >= s.done ? 2 : 1;
}

/** A station's words under it at t. */
export function stationWords(s: Station, t: number): string {
  const st = stationState(s, t);
  if (st === 3) return s.ok;
  if (st === 2) return s.ok;
  if (st === 1) return s.id === "build" ? `${s.act} ${Math.round(buildProgress(t) * 100)}%` : `${s.act}…`;
  return "Waiting";
}

/** A small seeded random, so the confetti falls the same every time. */
export function rng(seed: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- layout ----------

export interface StageLayout {
  W: number;
  H: number;
  portrait: boolean;
  /** The face's drawn size, and its size in the row, at the party, in the credits. */
  F: number;
  row: number;
  party: number;
  credit: number;
  rowX: number[];
  rowY: number;
  px: number[];
  py: number[];
  /** The stations' centres. */
  st: [number, number][];
}

/**
 * Where the faces stand in a W × H stage with n on it, and where the stations go below pathTop.
 * Desktop: one row while it ships, one row at the party. A phone: the party in two rows, the
 * high-five pair (slots pair and pair + 1) side by side in front.
 */
export function stageLayout(W: number, H: number, n: number, pathTop = 150, pair: number | null = null): StageLayout {
  const portrait = W < 700 || W / H < 0.95;
  const k = Math.max(n, 1);
  const across = Math.max(k, 4);
  const row = clamp(Math.min((W - 24) / (across + 0.3), H * 0.15), 44, 124);
  const sp = Math.min(row * 1.2, (W - 16) / across);
  const rowY = H - 46;
  const rowX = Array.from({ length: k }, (_, i) => W / 2 + (i - (k - 1) / 2) * sp);
  let party: number;
  let px: number[];
  let py: number[];
  if (!portrait || k <= 3) {
    party = clamp(Math.min((W - 40) / (Math.max(k, 3) + 0.2), H * 0.24), 60, portrait ? 130 : 176);
    const ps = Math.min(party * 1.08, (W - 24) / Math.max(k, 1));
    px = rowX.map((_, i) => W / 2 + (i - (k - 1) / 2) * ps);
    py = rowX.map(() => H * (portrait ? 0.86 : 0.84));
  } else {
    // Two rows: the back row smaller in number, the front row the rest.
    const back = Math.floor(k / 2);
    const front = k - back;
    party = clamp(Math.min((W - 16) / (front + 0.2), H * 0.155), 56, 130);
    const ps = Math.min(party * 1.04, (W - 16) / front);
    // The rows alternate, left to right, but the high-five pair (pair, pair + 1) both stand in front.
    const inPair = (i: number) => pair !== null && (i === pair || i === pair + 1);
    const rest = Array.from({ length: k }, (_, i) => i).filter((i) => !inPair(i));
    const backs = new Set(rest.filter((_, j) => j % 2 === 1).slice(0, back));
    for (let j = rest.length - 1; backs.size < back && j >= 0; j--) backs.add(rest[j]!);
    let b = 0;
    let f = 0;
    px = Array.from({ length: k }, () => 0);
    py = Array.from({ length: k }, () => 0);
    for (let i = 0; i < k; i++) {
      if (backs.has(i)) {
        px[i] = W / 2 + (b - (back - 1) / 2) * Math.min(ps * 1.12, (W - party - 8) / Math.max(back - 1, 1));
        py[i] = H * 0.69;
        b++;
      } else {
        px[i] = W / 2 + (f - (front - 1) / 2) * ps;
        py[i] = H * 0.9;
        f++;
      }
    }
  }
  const credit = W < 600 ? 52 : 64;
  const F = Math.ceil(Math.max(row, party, credit, 96));
  const st: [number, number][] = [];
  const bottom = rowY - row - 34;
  if (!portrait) {
    const w = Math.min(980, W - 96);
    const x0 = W / 2 - w / 2 + 28;
    const y = Math.max(pathTop + 40, (pathTop + bottom) / 2 - 30);
    for (let i = 0; i < 5; i++) st.push([x0 + (i * (w - 56)) / 4, y]);
  } else {
    const y0 = pathTop + 28;
    const y1 = Math.max(y0 + 200, bottom - 30);
    for (let i = 0; i < 5; i++) st.push([44, y0 + (i * (y1 - y0)) / 4]);
  }
  return { W, H, portrait, F, row, party, credit, rowX, rowY, px, py, st };
}

/** The credits roll: from low on the screen up past the top, slow at both ends. */
export function rollY(t: number, from: number, to: number): number {
  const p = prog(t, T.credits + 0.35, T.rollEnd);
  // Speeds up over the first e, steady, slows over the last e: continuous in place and speed.
  const e = 0.08;
  const v = 1 / (1 - e);
  const q = p < e ? (v * p * p) / (2 * e) : p > 1 - e ? 1 - (v * (1 - p) ** 2) / (2 * e) : v * (p - e / 2);
  return lerp(from, to, q);
}

// ---------- where the party is offered: Needs you and the task page ----------

/** Needs you's notice for a party not watched yet. */
export function noticeOf(w: PartyWaiting): { head: string; line: string; href: string } {
  return { head: `${w.title} is live`, line: `${w.ref}${w.project ? ` in ${w.project}` : ""}, at ${hostOf(w.url)}. The team made you a party.`, href: partyHref(w.ref) };
}

/** The task page's line once it is live: the party offered until watched, then there to watch again. */
export function bannerOf(p: Pick<PartyView, "ref" | "places" | "seenAt">): { line: string; label: string; first: boolean; href: string } {
  const web = webOf(p);
  const at = web?.url ? ` at ${hostOf(web.url)}` : "";
  return p.seenAt
    ? { line: `Live${at}.`, label: "Watch the party again", first: false, href: partyHref(p.ref) }
    : { line: `It's live${at}. The team made you a party.`, label: "Watch the party", first: true, href: partyHref(p.ref) };
}
