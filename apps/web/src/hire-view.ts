// What the hiring studio shows, kept apart from the DOM so it can be tested. Shapes are
// crew-server's GET /api/hires and POST /api/hires (src/hire/hire.ts there).

export const MAX_NAME = 40;
export const MAX_PERSONALITY = 4000;

export type HireStage = "hired" | "trial" | "live" | "let_go";
export interface Hire {
  id: string;
  role: string;
  agentId: string | null;
  name: string;
  personality: string;
  model: string;
  stage: HireStage;
  /** The trial's outcome; null before one has ended. Missing from older servers. */
  trialResult?: "passed" | "failed" | null;
  trialRunning?: boolean;
  createdAt: string;
  /** How they think (H3); older servers leave it out. */
  way?: Way | null;
}
export type Way = "explorer" | "maker" | "finisher" | "skeptic";
/** One role open to hire, with a free name and its default way (older servers leave `way` out). */
export type RoleChoice = { id: string; label: string; name: string; personality: string; kits?: string[]; way?: Way | null; /** Try them first's brief (H4). */ brief?: string };
/** Who's next? (crew-server lean/next-hire.ts): one role, way, name and why. */
export interface Suggestion {
  role: string;
  way: Way;
  name: string;
  why: string;
}
export interface HiringView {
  next: RoleChoice | null;
  /** Every role open to hire now (the role picker); older servers send only `next`. */
  choices?: RoleChoice[];
  sandbox: { ok: true; repo: string } | { ok: false; reason: string };
  model: string;
  hires: Hire[];
  /** Who's next?; null when no role is open (older servers leave it out). */
  suggestion?: Suggestion | null;
  /** The owner's own way of thinking (Company) and name, for Team's yellow mark. */
  you?: Way | null;
  youName?: string | null;
  /** False while trials don't run: Go live needs none. */
  trials?: boolean;
  /** Go live's first task to start from (go live's server). */
  liveDefaults?: {
    firstTask: { title: string; goal: string; doneWhen: string[] };
  };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";

export function isHire(v: unknown): v is Hire {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isStr(v.role) &&
    isStr(v.name) &&
    isStr(v.personality) &&
    isStr(v.model) &&
    isStr(v.stage) &&
    (v.agentId === null || isStr(v.agentId))
  );
}

export function isHiringView(v: unknown): v is HiringView {
  if (
    !isObj(v) ||
    !isStr(v.model) ||
    !Array.isArray(v.hires) ||
    !v.hires.every(isHire) ||
    !isObj(v.sandbox)
  )
    return false;
  const s = v.sandbox;
  if (!(s.ok === true ? isStr(s.repo) : s.ok === false && isStr(s.reason)))
    return false;
  const n = v.next;
  if (!(v.choices === undefined || (Array.isArray(v.choices) && v.choices.every(isChoice)))) return false;
  if (!(v.suggestion === undefined || v.suggestion === null || isSuggestion(v.suggestion))) return false;
  return n === null || isChoice(n);
}

export const isWay = (v: unknown): v is Way => v === "explorer" || v === "maker" || v === "finisher" || v === "skeptic";
const isSuggestion = (v: unknown): v is Suggestion => isObj(v) && isStr(v.role) && isWay(v.way) && isStr(v.name) && isStr(v.why);

/** The four ways' names, as crew-server lean/culture.ts says them. */
export const WAY_NAMES: Record<Way, string> = { explorer: "Explorer", maker: "Maker", finisher: "Finisher", skeptic: "Skeptic" };
export const WAY_ORDER: readonly Way[] = ["explorer", "maker", "finisher", "skeptic"];

/** What Who's next? shows: the suggestion, or the role the owner tapped instead. */
export interface Shown {
  choice: RoleChoice;
  name: string;
  way: Way | null;
  /** "Weemuu suggests" or "Your tester". */
  label: string;
  /** One line under the name. */
  why: string;
  suggested: boolean;
}

/**
 * The hero of Who's next?: the suggestion while nothing is picked (or the pick is the suggested
 * role), else the picked role with its own name, way and `blurb` line. Null with no role open.
 */
export function shownHire(v: Pick<HiringView, "next" | "choices" | "suggestion">, picked: string | null, blurb: (role: string) => string | null): Shown | null {
  const all = roleChoices(v);
  const s = v.suggestion ?? null;
  const sChoice = s ? all.find((c) => c.id === s.role) : undefined;
  if (s && sChoice && (picked === null || picked === s.role)) return { choice: sChoice, name: s.name, way: s.way, label: "Weemuu suggests", why: s.why, suggested: true };
  const c = all.find((x) => x.id === picked) ?? sChoice ?? all[0];
  if (!c) return null;
  const tapped = picked !== null && c.id === picked;
  return { choice: c, name: c.name, way: c.way ?? null, label: tapped ? `Your ${c.label.toLowerCase()}` : "Weemuu suggests", why: blurb(c.id) ?? "", suggested: !tapped };
}

/** The first face colour (tokens.ts `weemuu`) no live teammate has; the first one when all are taken. */
export function freeColour(used: readonly string[], palette: readonly string[]): string | null {
  const taken = new Set(used.map((c) => c.toUpperCase()));
  return palette.find((c) => !taken.has(c.toUpperCase())) ?? palette[0] ?? null;
}

/** "Tester · Skeptic", or just the role without a way. */
export const roleLine = (label: string, way: Way | null) => (way ? `${label} · ${WAY_NAMES[way]}` : label);

/** Why a hire from Who's next? didn't happen: crew-server's own words for a refusal it knows, else the calm default. */
export function hireFailedText(status: number, body: unknown): string {
  const b = isObj(body) ? body : {};
  if (isStr(b.error) && OWN_WORDS.has(b.error) && isStr(b.message) && b.message.trim()) return b.message;
  if (status === 401) return "You're signed out. Sign in and try again.";
  return "Weemuu couldn't save it right now. Nothing changed. Try again.";
}

const isChoice = (n: unknown): n is RoleChoice => isObj(n) && isStr(n.id) && isStr(n.label) && isStr(n.name) && isStr(n.personality);

/** The roles to pick from, the next one first; just `next` from an older server. */
export function roleChoices(v: Pick<HiringView, "next" | "choices">): RoleChoice[] {
  if (v.choices?.length) return v.choices;
  return v.next ? [v.next] : [];
}

/** The role the page shows: the one picked, if it is still open, else the next. */
export function pickedRole(v: Pick<HiringView, "next" | "choices">, picked: string | null): RoleChoice | null {
  const all = roleChoices(v);
  return all.find((c) => c.id === picked) ?? all[0] ?? null;
}

/** The role's starting personality with the name filled in. */
export const personalityFor = (template: string, name: string) =>
  template.replaceAll("{name}", name.trim() || "them");

const MODELS: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
};
export const modelText = (model: string) => MODELS[model] ?? model;

const STAGES: Record<HireStage, string> = {
  hired: "Hired · paused until the trial",
  trial: "On trial",
  live: "Working with you",
  let_go: "Let go",
};
export const stageText = (stage: HireStage) => STAGES[stage] ?? stage;

export const doneText = (h: Pick<Hire, "name" | "role">, trials = true) =>
  trials
    ? `${h.name} is hired and asleep: paused, working only in a practice repo until their trial. Run the trial below when you're ready. You can chat with ${h.name} meanwhile; nothing ${h.name} proposes starts without your yes.`
    : `${h.name} is hired and asleep: paused until you take ${h.name} live below. ${h.name} starts in Manual mode, asking before every outward action; you can change that on ${h.name}'s page.`;

export function checkHire(
  name: string,
  personality: string,
):
  | { ok: true; name: string; personality: string }
  | { ok: false; field: "name" | "personality"; message: string } {
  const n = name.trim();
  if (!n || n.length > MAX_NAME)
    return {
      ok: false,
      field: "name",
      message: `Give them a name of 1 to ${MAX_NAME} characters.`,
    };
  const p = personality.trim();
  if (!p || p.length > MAX_PERSONALITY)
    return {
      ok: false,
      field: "personality",
      message: `Write their personality in 1 to ${MAX_PERSONALITY} characters.`,
    };
  return { ok: true, name: n, personality: p };
}

const UNREACHABLE =
  "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";
const OFF = "Hiring is off until setup is finished. Finish it in Set up.";
/** Refusals whose message is crew-server's own fixed words (and the owner's input). */
const OWN_WORDS = new Set([
  "bad_input",
  "not_yet",
  "full",
  "name_taken",
  "no_sandbox",
  "paperclip_failed",
]);

export const UNSURE = "The hire may not have gone through. Reload to check.";

/**
 * True when Crew can't tell whether the hire happened: a 201 it couldn't read, a server
 * error with no known refusal, or no answer at all (the request may have arrived). Then
 * the agent may exist, so the page reloads what crew-server has instead of offering Hire again.
 */
export function hireUnsure(status: number, body: unknown): boolean {
  const code = isObj(body) ? body.error : undefined;
  // crew-server's known answers are sure: a refusal, or hiring off (nothing was tried).
  if (isStr(code) && (OWN_WORDS.has(code) || code === "hires_off"))
    return false;
  return status === 201 || status === 0 || status >= 500;
}

/** Why a hire didn't happen, or that Crew can't tell. */
export function hireError(status: number, body: unknown): string {
  const b = isObj(body) ? body : {};
  if (
    isStr(b.error) &&
    OWN_WORDS.has(b.error) &&
    isStr(b.message) &&
    b.message.trim()
  )
    return b.message;
  if (hireUnsure(status, body)) return UNSURE;
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (b.error === "origin_not_allowed")
    return "Weemuu refused this page's request. Open Weemuu from its usual address and try again.";
  if (status === 503) return OFF;
  return "Something went wrong. Try again.";
}

/** Why the page couldn't load. */
export function loadHireError(status: number): {
  text: string;
  signIn: boolean;
} {
  if (status === 401) return { text: "You're signed out.", signIn: true };
  if (status === 503) return { text: OFF, signIn: false };
  if (status === 0) return { text: UNREACHABLE, signIn: false };
  return { text: "Something went wrong. Try again.", signIn: false };
}

/**
 * The face as drawn (its colour and ears, from face()'s data attributes), saved with the hire so
 * every page draws the same Weemuu (H3: a draft was teal on Meet and purple in Not live yet,
 * because only some faces were saved and pages drew before the saved ones were read).
 */
export function drawnFace(el: Element | null | undefined): { colour: string; ears: string } | null {
  const d = (el as HTMLElement | null | undefined)?.dataset;
  const colour = d?.colour ?? "";
  const ears = d?.ears ?? "";
  return /^#[0-9a-f]{6}$/i.test(colour) && /^(tuft|long|nub|flop)$/.test(ears) ? { colour, ears } : null;
}
