// What onboarding and Setup's pages say and decide, kept apart from the DOM so it can be tested.
// The design is the onboarding canvas (docs/plans/onboarding.md): Create your Weemuu, Name your
// Weemuu, Hello, You, Claude, GitHub, Servers, Telegram, then Duuni's chat. Setup's own pages
// (Address, Company and goals, First Weemuus) stay for later changes. Shapes match crew-server's
// /api/setup/* routes (apps/crew-server/src/setup/).

export type StepId = "account" | "name" | "you" | "claude" | "github" | "servers" | "telegram";
/** Onboarding's steps, in order, as crew-server keeps them (setup/first-run.ts onboardingSteps). */
export const STEP_IDS: readonly StepId[] = ["account", "name", "you", "claude", "github", "servers", "telegram"];
export const STEP_LABELS: Record<StepId, string> = {
  account: "Your account",
  name: "Name your Weemuu",
  you: "You",
  claude: "Claude",
  github: "GitHub",
  servers: "Servers",
  telegram: "Telegram",
};
/** The steps with dots and "1 of 5": after Hello, before the landing. */
export const DOT_STEPS: readonly StepId[] = ["you", "claude", "github", "servers", "telegram"];

export interface StepDone {
  doneAt: string;
  value?: string;
}

export type RestartMode = "supervised" | "manual";

export type SetupState =
  | { claimed: boolean; signedIn: false; restart: RestartMode }
  | {
      claimed: true;
      signedIn: true;
      restart: RestartMode;
      ownerName: string | null;
      steps: Record<StepId, StepDone | null>;
      next: StepId | null;
      /** Setup › Address, kept apart: "ip" or the public address once chosen. */
      address?: StepDone | null;
      setInEnv: { companyId: boolean; publicUrl: boolean; ownerPassword: boolean };
      publicUrl: string | null;
      companyId: string | null;
      claude: { installed: boolean; signedIn: boolean; ranOut?: boolean };
    };

export type SignedInState = Extract<SetupState, { signedIn: true }>;

/** What the URL's fragment carries: the install's one-time code, a handoff token, or a step. */
export function readFragment(hash: string): { code: string | null; handoff: string | null; step: string | null } {
  const s = hash.replace(/^#/, "");
  const param = (key: string) => {
    const m = new RegExp(`(?:^|&)${key}=([^&]*)`).exec(s);
    return m ? decodeURIComponent(m[1]!).trim() : null;
  };
  const code = param("code");
  const handoff = param("handoff");
  return { code: code ? code.toUpperCase() : null, handoff: handoff || null, step: code || handoff ? null : s || null };
}

/** Screens that aren't onboarding steps: Hello and the landing in the flow, and Setup's own pages. */
export const EXTRA_SCREENS = ["hello", "land", "address", "company", "hires"] as const;
export type Screen = StepId | (typeof EXTRA_SCREENS)[number] | "done" | "signin" | "no_code";

/**
 * Which screen to show. Before the claim, only the account (or "open the link" without a code).
 * Claimed but signed out: sign in. Signed in: the screen the URL names, else the next step, so an
 * install part way through lands where it stopped; with every step done, Setup's hub.
 */
export function screenFor(state: SetupState, hashStep: string | null, opts: { hasCode: boolean; justClaimed?: boolean }): Screen {
  if (!state.claimed) return opts.hasCode ? "account" : "no_code";
  if (!state.signedIn) return "signin";
  const asked = [...STEP_IDS, ...EXTRA_SCREENS].find((s) => s === hashStep);
  if (asked && asked !== "account") return asked;
  if (state.next === null) return "done";
  return state.next === "account" ? "name" : state.next;
}

/** The flow, in order, for Back and Continue: Hello sits between Name and You, the landing at the end. */
const FLOW: readonly Screen[] = ["name", "hello", "you", "claude", "github", "servers", "telegram", "land"];

/** Where Continue (or Skip) goes from a screen. */
export function nextScreen(s: Screen): Screen {
  const i = FLOW.indexOf(s);
  return i < 0 ? "done" : FLOW[Math.min(FLOW.length - 1, i + 1)]!;
}

/** Where Back goes: the step before, never back to Hello or Name; null on You, the first. */
export function backScreen(s: Screen): Screen | null {
  const i = DOT_STEPS.indexOf(s as StepId);
  return i > 0 ? DOT_STEPS[i - 1]! : null;
}

/** "2 of 5" over a step's title; empty off the dotted steps. */
export function stepOf(s: Screen): string {
  const i = DOT_STEPS.indexOf(s as StepId);
  return i < 0 ? "" : `${i + 1} of ${DOT_STEPS.length}`;
}

/** The dots under a step: the current one long, the ones before it darker. */
export function stepDots(s: Screen): ("now" | "done" | "todo")[] {
  const at = DOT_STEPS.indexOf(s as StepId);
  return DOT_STEPS.map((_, i) => (i === at ? "now" : i < at ? "done" : "todo"));
}

/** "Today at 10:42", "Yesterday", or "12 Nov", in the reader's own time zone. */
export function whenText(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return `Today at ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Claude in a few words, the same on the hub as on Claude's own step. */
export function claudeWords(c: Pick<ClaudeInfo, "installed" | "signedIn" | "tooOld" | "ranOut">): string {
  if (!c.installed) return "Connect Claude: not installed yet";
  if (c.tooOld) return "Connect Claude: needs an update";
  if (c.signedIn) return "Connect Claude: signed in";
  if (c.ranOut) return "Connect Claude: sign in again";
  return "Connect Claude: installed, not signed in yet";
}

/** The parts of onboarding the hub can open again, after the account. */
export type HubStep = Exclude<StepId, "account">;

/**
 * The Set up hub, once onboarding is done or when the owner opens it: what isn't done yet (in
 * order), and Claude when it is signed out now though its step was done. The first gets a button.
 */
export function hubTodo(state: SignedInState, claude: Pick<ClaudeInfo, "signedIn"> = state.claude): { id: HubStep; status: "todo" | "signed_out" }[] {
  return STEP_IDS.filter((s): s is HubStep => s !== "account").flatMap((id): { id: HubStep; status: "todo" | "signed_out" }[] =>
    !state.steps[id] ? [{ id, status: "todo" }] : id === "claude" && !claude.signedIn ? [{ id, status: "signed_out" }] : [],
  );
}

/** The hub's heading and lead, from hubTodo, and how many hires aren't live yet. */
export function hubWords(todo: { id: StepId; status: "todo" | "signed_out" }[], ownerName: string | null, waitingHires = 0): { title: string; lead: string } {
  if (!todo.length) {
    if (waitingHires) {
      return { title: "Setup is done", lead: `${waitingHires === 1 ? "One hire isn't" : `${waitingHires} hires aren't`} working yet: see where each trial stands below. Change any part of the setup here too.` };
    }
    return { title: "You're set up", lead: "Change any part of the setup here. Home shows what's working and what needs you." };
  }
  const names = todo.map((t) => STEP_LABELS[t.id]);
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  const n = todo.length;
  return {
    title: `Welcome back${ownerName ? `, ${ownerName}` : ""}`,
    lead: `${n === 1 ? "One part isn't" : `${n} parts aren't`} done yet: ${list}. Everything else is saved.`,
  };
}

// Claim -------------------------------------------------------------------------------

export const MIN_PASSWORD = 12;

export function claimProblem(name: string, password: string): { field: "name" | "password"; message: string } | null {
  if (!name.trim()) return { field: "name", message: "Write your name, so your Weemuus know who they work for." };
  if (name.trim().length > 80) return { field: "name", message: "Keep your name under 80 characters." };
  if (password.length < MIN_PASSWORD) return { field: "password", message: `Use at least ${MIN_PASSWORD} characters. A few words in a row is easiest.` };
  return null;
}

export function passwordHint(password: string): { ok: boolean; text: string } {
  if (!password) return { ok: false, text: `At least ${MIN_PASSWORD} characters.` };
  if (password.length < MIN_PASSWORD) return { ok: false, text: `${MIN_PASSWORD - password.length} more ${MIN_PASSWORD - password.length === 1 ? "character" : "characters"} to go.` };
  return { ok: true, text: "Long enough. Good." };
}

// Address -----------------------------------------------------------------------------

export interface AddressInfo {
  reachedAs: "localhost" | "tunnel" | "ip" | "domain";
  host: string;
  https: boolean;
  platform: string;
  publicUrl: string | null;
  setInEnv: boolean;
}

export interface AddressCheck {
  domain: string;
  server: { ipv4: string | null; ipv6: string | null; source: "echo" | "interface" };
  dns: { a: string[]; aaaa: string[] };
  pointsHere: boolean;
  https: { ok: boolean; error: null | "no_answer" | "certificate" | "timeout" | "not_this_weemuu" };
  enableHttpsLine: string;
}

/** A Mac reached at localhost needs no address and no https: the step is skipped. */
/** Plain http to a raw IP that isn't this machine: a password typed here crosses the network unencrypted. */
export function plainHttpToIp(loc: { protocol: string; hostname: string }): boolean {
  if (loc.protocol !== "http:") return false;
  const h = loc.hostname.replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "::1" || h.startsWith("127.")) return false;
  return /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":");
}

/**
 * The address Name shows (phase 1: this server's own; name.weemuu.lol is phase 2): the host, a
 * line about it, and whether Setup › Address can still give it a domain.
 */
export function addressText(a: Pick<AddressInfo, "reachedAs" | "host" | "https" | "publicUrl" | "setInEnv" | "platform"> | null, publicUrl: string | null): { host: string; note: string; canChange: boolean } {
  const url = publicUrl ?? a?.publicUrl ?? null;
  if (url) return { host: hostOf(url), note: a?.setInEnv ? "Fixed by the server's settings." : "Your Weemuu's address.", canChange: !a?.setInEnv };
  if (!a) return { host: "this server", note: "Your Weemuu answers here for now.", canChange: true };
  if (a.platform === "darwin" && a.reachedAs === "localhost") return { host: a.host, note: "On this Mac only, for now.", canChange: true };
  if (a.reachedAs === "domain") return { host: a.host.replace(/:\d+$/, ""), note: a.https ? "Your Weemuu answers here, with https." : "Your Weemuu answers here, without https yet.", canChange: true };
  return { host: a.host, note: "Your Weemuu answers here for now.", canChange: true };
}

export const skipsAddress = (a: Pick<AddressInfo, "platform" | "reachedAs">) => a.platform === "darwin" && a.reachedAs === "localhost";

export function addressLead(a: AddressInfo): string {
  const host = a.host.replace(/:\d+$/, "");
  if (a.reachedAs === "domain") return `You reached it at ${host}${a.https ? ", with https" : ", without https yet"}.`;
  if (a.reachedAs === "tunnel") return "You reached it through an ssh tunnel, so it's safe for now. Give it a domain so you can open it from anywhere.";
  if (a.reachedAs === "localhost") return "You reached it on this machine. Give it a domain if others or your phone should reach it.";
  return `You reached it at ${host}, a server.`;
}

/** Plain http to a public IP: the password crossed the internet unencrypted. */
export const plainIpWarning = (a: AddressInfo) => a.reachedAs === "ip" && !a.https;

const DOMAIN = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

/** The domain from what the owner typed: a bare name or a link. Null when it isn't one. */
export function parseDomain(input: string): string | null {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/:].*$/, "")
    .replace(/\.$/, "");
  return DOMAIN.test(s) && !/^\d+(\.\d+)+$/.test(s) ? s : null;
}

/** The DNS record to add, as the provider's form asks for it: the name part, A, the IP. */
export function recordLine(domain: string, ip: string | null): string {
  const labels = domain.split(".");
  const name = labels.length > 2 ? labels.slice(0, -2).join(".") : "@";
  return `${name}  A  ${ip ?? "this server's IP"}`;
}

const HTTPS_ERRORS: Record<NonNullable<AddressCheck["https"]["error"]>, string> = {
  no_answer: "Nothing answers on https yet. Has the admin run the line?",
  certificate: "https answers, but the certificate isn't right yet. Give it a minute, then check again.",
  timeout: "https didn't answer in time. Check again in a moment.",
  not_this_weemuu: "https answers, but from another server, not this Weemuu.",
};

export function checkView(c: AddressCheck): {
  dns: { ok: boolean; text: string };
  https: { ok: boolean; text: string };
  record: string;
  canUse: boolean;
} {
  const found = [...c.dns.a, ...c.dns.aaaa];
  const here = c.server.ipv4 ?? c.server.ipv6;
  const dns = c.pointsHere
    ? { ok: true, text: `${c.domain} points to this server.` }
    : found.length
      ? { ok: false, text: `${c.domain} points to ${found.join(", ")}. This server is ${here ?? "somewhere else"}. DNS changes can take up to an hour.` }
      : { ok: false, text: `${c.domain} doesn't point anywhere yet. Add the record, then check again.` };
  const https = c.https.ok ? { ok: true, text: `https works on ${c.domain}.` } : { ok: false, text: c.https.error ? HTTPS_ERRORS[c.https.error] : "https isn't on yet." };
  return { dns, https, record: recordLine(c.domain, c.server.ipv4), canUse: c.pointsHere && c.https.ok };
}

// Claude ------------------------------------------------------------------------------

export interface ClaudeInfo {
  installed: boolean;
  signedIn: boolean;
  /** Signed out because the sign-in ran out (or Claude refused it), though the CLI says it's logged in. */
  ranOut?: boolean;
  plan: string | null;
  /** "restarting": the install made chats possible, and crew-server is restarting to turn them on. */
  install: { state: "idle" | "running" | "restarting" | "failed"; error: string | null };
  signIn: { mode: "relay" | "terminal"; terminalLine?: string; line?: string };
  replacesOwnSignIn?: boolean;
  /** Installed, but older than chat needs. */
  tooOld?: { version: string; needs: string } | null;
  /** POST /api/setup/claude/update's progress. */
  update?: { state: "idle" | "running" | "restarting" | "failed"; error: string | null };
  /** The team's own sign-in (the agent user's, CREW_AGENT_USER): null or left out when there's none to make. */
  team?: TeamInfo | null;
}

/** The team's Claude Code (the agent user's): installed (left out by an older server: installed), its version, signed in. */
export interface TeamInfo {
  signedIn: boolean;
  ranOut?: boolean;
  installed?: boolean;
  version?: string | null;
  /** Not installed: the one line the owner runs on the server (no secret in it). */
  installLine?: string | null;
}

export type ClaudeStage = "restarting" | "not_installed" | "installing" | "install_failed" | "too_old" | "updating" | "update_failed" | "signed_out" | "signed_in";

export function claudeStage(c: ClaudeInfo): ClaudeStage {
  if (c.install.state === "restarting" || c.update?.state === "restarting") return "restarting";
  if (c.update?.state === "running") return "updating";
  if (c.installed && c.tooOld) return c.update?.state === "failed" ? "update_failed" : "too_old";
  if (c.signedIn) return "signed_in";
  if (c.install.state === "running") return "installing";
  if (!c.installed) return c.install.state === "failed" ? "install_failed" : "not_installed";
  return "signed_out";
}

/** The signed-out box: a first sign-in, or one that ran out and needs doing again. */
export function signedOutWords(c: Pick<ClaudeInfo, "ranOut">): { title: string; text: string; button: string } {
  if (c.ranOut) return { title: "Sign in again", text: "Claude's sign-in on this server ran out, so chats and work can't run. Sign in again with the Claude account your team uses.", button: "Sign in again" };
  return { title: "Signed out", text: "Installed. Now sign in with the Claude account you want your team to use.", button: "Open the Claude sign-in" };
}

/**
 * The Claude step's second line, only with an agent user: "Team sign-in: signed in", "not signed in ·
 * Sign in for the team", or, when the team's Claude Code isn't installed, that and "Install for the team".
 */
export function teamWords(team: ClaudeInfo["team"]): { state: string; action: string | null; install?: true } | null {
  if (!team) return null;
  if (team.installed === false) return { state: "Claude Code isn't installed for the team", action: "Install for the team", install: true };
  return team.signedIn ? { state: "signed in", action: null } : { state: "not signed in", action: "Sign in for the team" };
}

/** What "Install for the team" shows: the one line to run on the server, and who may run it. */
export const TEAM_INSTALL_WHAT = "Weemuu can't install it for your team's own user. Run this once on the server, as its admin or as the user Weemuu runs as, then check again:";

const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const planWords = (plan: string | null) => (plan ? `a Claude ${cap1(plan)} account` : "a Claude account");

// First Weemuus -----------------------------------------------------------------------

export interface Readiness {
  memory: { availableMb: number; totalMb: number };
  /** `prepare` true: "Prepare this server" fixes it, with no admin. `fix` holds only root lines. */
  roles: { id: string; ready: boolean; missing: { what: string; label: string; prepare?: boolean }[]; fix: string | null }[];
  prepare?: { state: "idle" | "running" | "failed"; error: string | null };
}

/** What "Prepare this server" would fix, across the roles, once each; empty when it has nothing to do. */
export function preparable(r: Readiness): string[] {
  return [...new Set(r.roles.flatMap((x) => x.missing.filter((m) => m.prepare).map((m) => m.label)))];
}

export function isReadiness(v: unknown): v is Readiness {
  const o = v as Partial<Readiness> | null;
  return (
    typeof o === "object" &&
    o !== null &&
    Array.isArray(o.roles) &&
    o.roles.every((r) => typeof r?.id === "string" && typeof r.ready === "boolean" && Array.isArray(r.missing) && r.missing.every((m) => typeof m?.label === "string") && (r.fix === null || typeof r.fix === "string"))
  );
}

/**
 * What the "Hiring isn't ready on this server" card shows: everything missing (once each),
 * what Prepare this server fixes with no admin, and the root lines for the rest (once each).
 * null when nothing is missing and nothing is being prepared: then there's no card.
 */
export function hiringNeeds(r: Readiness): { missing: string[]; fixable: string[]; rootLines: string[]; running: boolean; failed: boolean } | null {
  const missing = [...new Set(r.roles.flatMap((x) => x.missing.map((m) => m.label)))];
  const running = r.prepare?.state === "running";
  if (!missing.length && !running) return null;
  const rootLines = [...new Set(r.roles.map((x) => x.fix).filter((f): f is string => Boolean(f)))];
  return { missing, fixable: preparable(r), rootLines, running, failed: r.prepare?.state === "failed" };
}

export interface HiringView {
  next: { id: string; label: string; name: string; personality: string } | null;
  hires: { id: string; role: string; name: string; stage: string }[];
}

export const FIRST_ROLES = [
  { id: "designer", label: "Designer", note: "Works in a sandbox, on designs only." },
  { id: "tech_lead", label: "Tech Lead", note: "Writes code, so it works in a locked box on this server." },
] as const;

export type WeemuuCard = {
  role: string;
  label: string;
  name: string;
  note: string;
  status: "hired" | "ready" | "needs" | "after";
  /** What's missing, in words, and the one root line that fixes it. */
  missing: string[];
  fix: string | null;
  /** The hire's body when it can be hired now: the role's defaults. */
  hire: { role: string; name: string; personality: string } | null;
};

export const personalityFor = (template: string, name: string) => template.replaceAll("{name}", name.trim() || "them");

/** Feeni, then Duuni: hired already, ready to hire, waiting for tools, or waiting for the first hire. */
export function firstWeemuus(r: Readiness, v: HiringView, defaults: Record<string, string>): WeemuuCard[] {
  return FIRST_ROLES.map((role): WeemuuCard => {
    const hired = v.hires.find((x) => x.role === role.id && x.stage !== "let_go");
    const ready = r.roles.find((x) => x.id === role.id);
    const name = hired?.name ?? (v.next?.id === role.id ? v.next.name : defaults[role.id] ?? role.label);
    const base = { role: role.id, label: role.label, name, note: role.note, missing: ready?.missing.map((m) => m.label) ?? [], fix: ready?.fix ?? null, hire: null };
    if (hired) return { ...base, status: "hired", missing: [], fix: null };
    if (ready && !ready.ready) return { ...base, status: "needs" };
    if (v.next?.id !== role.id) return { ...base, status: "after" };
    return { ...base, status: "ready", hire: { role: role.id, name: v.next.name, personality: personalityFor(v.next.personality, v.next.name) } };
  });
}

export function needsText(missing: string[]): string {
  if (missing.length === 0) return "Needs a check first";
  if (missing.length === 1) return `Needs ${missing[0]} first`;
  return `Needs ${missing.length === 2 ? "two" : missing.length} things first`;
}

// Company -----------------------------------------------------------------------------

export interface CompanyView {
  company: { id: string; name: string; description: string } | null;
  goals: { id: string; title: string }[];
  /** The share of the Claude plan the limits are now; null when budget.limits is broken. */
  plan: PlanId | "custom" | null;
  plans: PlanSummary[];
  /** Set when saving made a new company, which crew-server applies by restarting. */
  restart?: { restarting: true } | { restartManually: true };
}

export const MAX_GOALS = 3;

export type PlanId = "light" | "normal" | "heavy";
/** One share as crew-server gives it (budgets/plans.ts), with when its rules act: warnAt and pauseAt, as fractions. */
export type PlanSummary = { id: PlanId; team: { runs: number; hours: number }; agent: { runs: number; hours: number }; estimatedUsd: number; warnAt?: number; pauseAt?: number };

const PLAN_NAMES: Record<PlanId, { label: string; blurb: string }> = {
  light: { label: "Light", blurb: "Leaves most of your plan for your own work." },
  normal: { label: "Normal", blurb: "A steady share for a small team." },
  heavy: { label: "Heavy", blurb: "Most of your plan goes to the team." },
};

const hours = (h: number) => `${h} hour${h === 1 ? "" : "s"}`;

/** The words for one share, as the owner reads them. */
/**
 * What the shares do as the month fills, in the server's own numbers: the warning at warnAt, every
 * Weemuu paused at pauseAt of a team limit (a rule the owner can switch off in Budgets), and the
 * stop at 100%. Without the numbers it says only what is sure.
 */
export function planHelp(plans: PlanSummary[]): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const one = <K extends "warnAt" | "pauseAt">(k: K) => {
    const v = [...new Set(plans.map((p) => p[k]))];
    return v.length === 1 && typeof v[0] === "number" ? v[0] : null;
  };
  const warn = one("warnAt");
  const pause = one("pauseAt");
  const steps = [
    ...(warn !== null ? [`at ${pct(warn)} you get a warning`] : []),
    ...(pause !== null ? [`at ${pct(pause)} of a team limit every Weemuu is paused (you can switch that off in Budgets)`] : []),
    "at 100% the team stops and asks",
  ];
  return `Your Weemuus work on your Claude subscription, so nothing is billed. This keeps enough of your plan for your own work. It resets on the 1st of every month; ${steps.join(", ")}.`;
}

export function planText(p: PlanSummary): { label: string; blurb: string; limits: string; estimate: string } {
  return {
    ...PLAN_NAMES[p.id],
    limits: `Up to ${p.team.runs} runs and ${hours(p.team.hours)} of work a month for the team, ${p.agent.runs} runs and ${hours(p.agent.hours)} for each Weemuu.`,
    estimate: `About $${p.estimatedUsd} a month at API prices. Not billed: it's your subscription.`,
  };
}

export type CompanyForm = { name: string; description: string; goals: { id: string | null; title: string }[]; plan: string | null };
export type CompanyBody = { name: string; description: string; goals: ({ id: string; title: string } | { title: string })[]; plan: PlanId | "custom" };

const CHOICES = ["light", "normal", "heavy", "custom"];

export function companyBody(f: CompanyForm): { ok: true; body: CompanyBody } | { ok: false; field: "name" | "plan"; message: string } {
  const name = f.name.trim();
  if (!name) return { ok: false, field: "name", message: "Give the company a name." };
  if (!f.plan || !CHOICES.includes(f.plan)) return { ok: false, field: "plan", message: "Pick how much of your Claude plan the team may use." };
  const plan = f.plan as CompanyBody["plan"];
  const goals = f.goals
    .map((g) => ({ id: g.id, title: g.title.trim() }))
    .filter((g) => g.title)
    .map((g) => (g.id ? { id: g.id, title: g.title } : { title: g.title }));
  return { ok: true, body: { name, description: f.description.trim(), goals, plan } };
}

// Errors, in plain words --------------------------------------------------------------

export function waitText(seconds: unknown): string {
  const s = typeof seconds === "number" && seconds > 0 ? Math.ceil(seconds) : null;
  if (s === null) return "Wait a few minutes, then try again.";
  if (s < 90) return `Try again in ${s} seconds.`;
  return `Try again in ${Math.ceil(s / 60)} minutes.`;
}

export function errorText(status: number, body: unknown): string {
  const b = (typeof body === "object" && body !== null ? body : {}) as { error?: unknown; message?: unknown; retryAfter?: unknown; field?: unknown; openAt?: unknown };
  if (status === 0) return "Weemuu can't be reached right now. Is it running? Check the server, then try again.";
  if (b.error === "too_many_attempts") return `Too many tries in a row. ${waitText(b.retryAfter)}`;
  if (b.error === "code_invalid") return "This setup link has been used, or is over an hour old. For safety each link works once. Get a fresh one on the server: weemuu setup-link";
  if (b.error === "handoff_invalid") return "This link to the new address has been used or is too old. Sign in with your password instead.";
  if (b.error === "origin_not_allowed" || b.error === "bad_origin") {
    const at = typeof b.openAt === "string" && /^https?:\/\/[^/\s]+$/.test(b.openAt) ? b.openAt : null;
    return at
      ? `This page is open at a different address than Weemuu answers at. Open it at ${at} instead: the same link, with ${at} at the start.`
      : "This page was opened at a different address than Weemuu expects. Open the link exactly as the install printed it.";
  }
  if (b.error === "already_claimed") return "This Weemuu already has an owner. Sign in instead.";
  if (b.error === "no_database") return "Weemuu can't reach its database. Your work is safe. The database on this server seems to be stopped: start it, then try again.";
  if (b.error === "claim_off" || b.error === "setup_off") return "Weemuu has no database set up yet, so setup can't start. Run the install again, then open the link it prints.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (b.error === "set_in_env") return "The address is fixed by the server's settings, so setup leaves it alone.";
  if (b.error === "https_not_ready") return "https isn't on yet. Has the admin run the line? Copy it again, or keep using the IP for now.";
  if (b.error === "code_rejected") return "Claude didn't accept that code. Each code works once: open the sign-in link again for a new one.";
  if (b.error === "no_login") return "That sign-in has run out. Open the sign-in link again.";
  if (b.error === "preparing") return "Weemuu is preparing this server already. This page checks every few seconds.";
  if (b.error === "not_installed") return "Claude isn't installed on this server yet. Install it first.";
  if (b.error === "updating") return "Claude is being updated already. This page checks every few seconds.";
  if (b.error === "installing") return "Claude is being installed already. This page checks every few seconds.";
  if (b.error === "root") return "Weemuu runs as root here, so it won't install Claude. Run it as an ordinary user.";
  if (b.error === "paperclip_failed" || status === 502) return "Weemuu couldn't reach a service it needs just now. Try again in a minute.";
  if (b.error === "limits_invalid") return "Weemuu's budget limits are broken. Fix budget.limits in the settings table, then try again.";
  if ((b.error === "bad_input" || typeof b.error === "string") && typeof b.message === "string" && b.message) return b.message;
  if (b.error === "bad_input") return "Something in the form isn't right. Check it and try again.";
  return "Something went wrong. Try again.";
}
