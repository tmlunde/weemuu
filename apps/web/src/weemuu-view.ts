// A Weemuu's own page (review 2, "profile"): pure parts, unit-tested; weemuu.ts draws them.
import { isKeptList, type Kept } from "./keeps-view.ts";
import type { Hand } from "@workforce/ui";
import type { NowView } from "./now-view.ts";
import type { AgentMode, Member, ModelRef } from "./team-view.ts";

/** The page's Weemuu, from ?id= (its agent id), or null. */
export function agentIdFrom(search: string): string | null {
  const id = new URLSearchParams(search).get("id");
  return id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(id) ? id : null;
}

export const weemuuHref = (id: string) => `/weemuu.html?id=${encodeURIComponent(id)}`;

/** The hero's status words and the line beside them. Working always says on what: never
 *  "Working · Nothing on the go" (finding 14). */
export function statusLine(m: Member): { word: string; tone: "working" | "waiting" | "asleep"; doing: string } {
  if (m.paused) return { word: "Paused", tone: "asleep", doing: m.doing ?? "Nothing on the go" };
  if (m.status === "working") return { word: "Working", tone: "working", doing: m.doing ?? m.activity?.label ?? "On a run that isn't on a task" };
  const word = m.status === "waiting" ? "Waiting for you" : "Resting";
  return { word, tone: m.status, doing: m.doing ?? "Nothing on the go" };
}

/**
 * The member as its Now panel last read it, so the hero and Now and lately say the same thing:
 * working only with a live run, paused when Now says so. Waiting for the owner is the queue's, so
 * it stays; what it is on comes from the live run's task when there is one.
 */
export function withNow(m: Member, v: Pick<NowView, "live" | "task" | "paused">): Member {
  const paused = v.paused !== null && v.paused !== undefined;
  const status = m.status === "waiting" ? "waiting" : v.live ? "working" : "asleep";
  const doing = m.status === "waiting" ? m.doing : v.live ? (v.task?.title ?? m.doing) : m.status === "working" ? null : m.doing;
  return { ...m, status, paused, doing };
}

/** The hero's meta line: "Tech Lead · runs on Opus". */
export const roleLine = (m: Pick<Member, "role" | "model">) => (m.model ? `${m.role} · runs on ${m.model.name}` : m.role);

/** PUT /api/agents/<id>/model: { model: { id, name } }. */
export function isModelBody(v: unknown): v is { model: ModelRef } {
  const m = (v as { model?: unknown } | null)?.model as Record<string, unknown> | undefined;
  return !!m && typeof m === "object" && typeof m.id === "string" && typeof m.name === "string";
}

export type HouseRule = { text: string; who: "all" | "teammates" | "lead" };
/** GET /api/house-rules: { rules: [{ text, who }] }, or null. */
export function houseRulesOf(v: unknown): HouseRule[] | null {
  const rules = (v as { rules?: unknown } | null)?.rules;
  if (!Array.isArray(rules)) return null;
  return rules.filter((r): r is HouseRule => !!r && typeof r.text === "string" && ["all", "teammates", "lead"].includes(r.who));
}

/** The rules in three groups, as the dialog lists them. Empty groups are left out. */
export function ruleGroups(rules: HouseRule[]): { title: string; rules: string[] }[] {
  return [
    { title: "Every Weemuu", rules: rules.filter((r) => r.who === "all").map((r) => r.text) },
    { title: "Teammates", rules: rules.filter((r) => r.who === "teammates").map((r) => r.text) },
    { title: "The Tech Lead", rules: rules.filter((r) => r.who === "lead").map((r) => r.text) },
  ].filter((g) => g.rules.length);
}

export function isHandBody(v: unknown): v is { hand: Hand | null } {
  if (!v || typeof v !== "object" || !("hand" in v)) return false;
  const h = (v as { hand: unknown }).hand;
  return h === null || (!!h && typeof h === "object" && typeof (h as Hand).informal === "number" && typeof (h as Hand).bounce === "number");
}

export const handText = (h: Hand) => `Informal ${h.informal} · Bounce ${h.bounce}`;
export const sameHand = (a: Hand, b: Hand) => a.informal === b.informal && a.bounce === b.bounce;

export interface NoteView {
  id: string;
  text: string;
}
export function notesOf(v: unknown): NoteView[] | null {
  const notes = (v as { notes?: unknown } | null)?.notes;
  if (!Array.isArray(notes)) return null;
  return notes.filter((n): n is NoteView => !!n && typeof n.id === "string" && typeof n.text === "string");
}

/** The ears the face editor offers, in the design's words. */
export const EAR_WORDS: readonly ["tuft" | "long" | "nub" | "flop", string][] = [
  ["tuft", "Tufts"],
  ["long", "Long"],
  ["nub", "Nubs"],
  ["flop", "Flop"],
];

/** GET/PUT /api/agents/<id>/face: { face: { colour, ears } | null }. */
export function isFaceBody(v: unknown): v is { face: { colour: string; ears: "tuft" | "long" | "nub" | "flop" } | null } {
  if (!v || typeof v !== "object" || !("face" in v)) return false;
  const f = (v as { face: unknown }).face;
  return f === null || (!!f && typeof f === "object" && typeof (f as { colour?: unknown }).colour === "string" && EAR_WORDS.some(([id]) => id === (f as { ears?: unknown }).ears));
}

/** How a Weemuu works (crew-server runs/mode.ts), in the owner's words: one line each. */
export const MODE_CHOICES: readonly { id: AgentMode; label: string; line: string }[] = [
  { id: "plan", label: "Plan", line: "Reads and looks around anywhere, then writes a plan and stops for your OK. It changes nothing first." },
  { id: "design", label: "Design", line: "Makes designs into the library and stops for your pick. Anything outward is asked." },
  { id: "manual", label: "Manual", line: "Works freely in its own folder. Asks you before every outward action: an Allow card for each." },
  { id: "accept_edits", label: "Accept edits", line: "Works freely in its own folder, as Manual does; anything outward, like a push or a server command, is still asked." },
  { id: "auto", label: "Auto", line: "Works without asking, pushes included. Its server grants, the project's access level and its sandbox setting still hold." },
];
export const modeLine = (m: AgentMode) => MODE_CHOICES.find((c) => c.id === m)?.line ?? "";
export const modeLabel = (m: AgentMode) => MODE_CHOICES.find((c) => c.id === m)?.label ?? m;

/** The sandbox switch (crew-server agent.sandbox, off by default): one line each. */
export const SANDBOX_CHOICES: readonly { on: boolean; label: string; line: string }[] = [
  { on: false, label: "Off", line: "Works like Claude Code on the server, as its own user, without access to Weemuu's keys." },
  { on: true, label: "On", line: "Runs inside a box (bwrap) with only its work folder." },
];
export const sandboxLine = (on: boolean) => SANDBOX_CHOICES.find((c) => c.on === on)!.line;
/** The one-line confirm before the switch: Claude keeps sessions per OS user, so open threads start fresh. */
export const sandboxSwitchNote = (name: string) => `${name} starts fresh in open conversations; what was said stays visible.`;

/** What a Weemuu's runs cost this month, from SUM(run.cost_usd): "$4.20". No cap. */
export const spentText = (m: { usd: number }) => `$${m.usd.toFixed(2)}`;

export type SavedLook = { colour: string; ears: "tuft" | "long" | "nub" | "flop" };

/** GET and PATCH /api/agents/<id> (crew-server lean/team.ts): one Weemuu's page in one answer. */
export interface AgentPage {
  member: Member & { mode: AgentMode; month: NonNullable<Member["month"]> };
  face: SavedLook | null;
  hand: Hand | null;
  personality: string;
  values: string;
  skills: string[];
  notes: NoteView[];
  models: ModelRef[];
  /** The skill library: each skill's name and one line. */
  library: { id: string; words: string }[];
  /** The four ways of thinking (crew-server lean/culture.ts). Older servers leave it out. */
  ways?: WayChoice[];
  /** What it keeps: design systems and codebases (crew-server lean/keeps.ts). Older servers leave it out. */
  keeps?: Kept[];
  /** The voice picked for it (crew-server 139); null or absent: its own. The UI kit's voiceOf checks it. */
  voice?: unknown;
}

export type WayChoice = { id: "explorer" | "maker" | "finisher" | "skeptic"; name: string; line: string };
const isWayChoice = (x: unknown): x is WayChoice => !!x && typeof x === "object" && ["explorer", "maker", "finisher", "skeptic"].includes((x as WayChoice).id) && typeof (x as WayChoice).name === "string" && typeof (x as WayChoice).line === "string";

/** The line under the way picker: the chosen way's, or why there is none. */
export function wayLine(name: string, way: string | null | undefined, ways: readonly WayChoice[]): string {
  const w = ways.find((x) => x.id === way);
  return w ? `${w.line} It's in every run ${name} starts.` : `${name} has no way of thinking set. Pick one, and it goes into every run.`;
}

const MODES: readonly string[] = MODE_CHOICES.map((c) => c.id);
export function isAgentPage(v: unknown): v is AgentPage {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const m = o.member as Record<string, unknown> | undefined;
  return (
    !!m &&
    typeof m.id === "string" &&
    typeof m.name === "string" &&
    typeof m.role === "string" &&
    MODES.includes(m.mode as string) &&
    (m.sandbox === undefined || typeof m.sandbox === "boolean") &&
    !!m.month &&
    typeof (m.month as { usd?: unknown }).usd === "number" &&
    isFaceBody({ face: o.face }) &&
    isHandBody({ hand: o.hand }) &&
    typeof o.personality === "string" &&
    typeof o.values === "string" &&
    Array.isArray(o.skills) &&
    o.skills.every((x) => typeof x === "string") &&
    Array.isArray(o.notes) &&
    Array.isArray(o.models) &&
    Array.isArray(o.library) &&
    o.library.every((x) => !!x && typeof x.id === "string" && typeof x.words === "string") &&
    (o.ways === undefined || (Array.isArray(o.ways) && o.ways.every(isWayChoice))) &&
    (o.keeps === undefined || isKeptList(o.keeps)) &&
    (m.way === undefined || m.way === null || ["explorer", "maker", "finisher", "skeptic"].includes(m.way as string))
  );
}

/** Why the page couldn't load: the agent's own answer first (gone, not on the team). */
export function pageError(status: number): { text: string; signIn: boolean } | null {
  if (status === 404 || status === 409) return { text: "That Weemuu isn't on the team. It may have left.", signIn: false };
  return null;
}

/** The hero's line under the name (H3, the design's Weemuu boards): "Designer · Explorer". */
export function heroLine(m: Pick<Member, "role" | "way">, ways: readonly WayChoice[]): string {
  const w = ways.find((x) => x.id === m.way);
  return w ? `${m.role} · ${w.name}` : m.role;
}

/** A folded row's few words: the personality's first line, cut short. */
export function aboutValue(personality: string): string {
  const first = personality.trim().split("\n")[0]?.trim() ?? "";
  if (!first) return "Not written yet";
  return first.length > 48 ? `${first.slice(0, 47).trimEnd()}…` : first;
}

/** "Planning, Review", or "None". */
/** A skill's name as the page shows it: its id with a capital, CAD in capitals. */
export const skillLabel = (k: string) => (k === "cad" ? "CAD" : k[0]!.toUpperCase() + k.slice(1));
export const skillsValue = (skills: readonly string[]) => (skills.length ? skills.map(skillLabel).join(", ") : "None");

/**
 * Its programs, from GET /api/kits (crew-server lean/kits.ts): the
 * kits this Weemuu has, by name; one not installed yet says so. "None" when it has none.
 */
export function programsValue(kits: unknown, agentId: string): string | null {
  if (!kits || typeof kits !== "object" || !Array.isArray((kits as { kits?: unknown }).kits)) return null;
  const mine = ((kits as { kits: unknown[] }).kits as { label?: unknown; state?: unknown; agents?: unknown }[]).filter(
    (k) => typeof k.label === "string" && Array.isArray(k.agents) && (k.agents as { id?: unknown }[]).some((a) => a?.id === agentId),
  );
  if (!mine.length) return "None";
  return mine.map((k) => (k.state === "installed" ? String(k.label) : `${String(k.label)}, not installed yet`)).join(" · ");
}
