// Servers and "What runs where" (plan, "Server checks"; design: -dd's s-Servers, sm-Servers,
// sm-Server and the Architecture board). The shapes crew-server sends for each server's last
// read-only check, and the words the pages say about them. Pure: no DOM, tested on its own.
import type { Connection } from "./connections-view.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || isStr(v);
const numOrNull = (v: unknown): v is number | null => v === null || (typeof v === "number" && Number.isFinite(v));
const boolOrNull = (v: unknown): v is boolean | null => v === null || typeof v === "boolean";
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => isStr(v) && (list as readonly string[]).includes(v);

/** A weakness of a server's access, true or false, or null when Weemuu can't see it. */
export const FLAG_IDS = ["keyAnyCommand", "userSudo", "dockerGroup", "rootLogin", "passwordLogin", "sharedUser"] as const;
export type FlagId = (typeof FLAG_IDS)[number];
export type Flags = Partial<Record<FlagId, boolean | null>>;

const FLAG_WORDS: Record<FlagId, string> = {
  keyAnyCommand: "This key can run any command",
  userSudo: "This user has sudo",
  dockerGroup: "This user is in the docker group, which is as good as root",
  rootLogin: "Root login is on",
  passwordLogin: "Password login is on",
  sharedUser: "Weemuu shares this user with others",
};
const FLAG_UNKNOWN: Record<FlagId, string> = {
  keyAnyCommand: "Unknown whether this key is limited to Weemuu's checks",
  userSudo: "Unknown whether this user has sudo",
  dockerGroup: "Unknown whether this user is in the docker group",
  rootLogin: "Unknown whether root login is on",
  passwordLogin: "Unknown whether password login is on",
  sharedUser: "Unknown whether this user is Weemuu's own",
};

export function readFlags(v: unknown): Flags {
  if (!isObj(v)) return {};
  return Object.fromEntries(FLAG_IDS.filter((id) => boolOrNull(v[id]) && v[id] !== undefined).map((id) => [id, v[id] as boolean | null]));
}

/** The weaknesses to show, worst first: each one true, then each one Weemuu couldn't see. */
export function flagWords(flags: Flags): { tone: "warn" | "unknown"; text: string }[] {
  const on = FLAG_IDS.filter((id) => flags[id] === true).map((id) => ({ tone: "warn" as const, text: `${FLAG_WORDS[id]}.` }));
  const unknown = FLAG_IDS.filter((id) => flags[id] === null).map((id) => ({ tone: "unknown" as const, text: `${FLAG_UNKNOWN[id]}.` }));
  return [...on, ...unknown];
}

/** Every flag, null when Weemuu hasn't seen it yet (before the first check, flags is null). */
export function allFlags(...sources: unknown[]): Flags {
  const merged: Flags = {};
  for (const src of sources) for (const [k, v] of Object.entries(readFlags(src))) if (merged[k as FlagId] === undefined || merged[k as FlagId] === null) merged[k as FlagId] = v;
  return Object.fromEntries(FLAG_IDS.map((id) => [id, merged[id] ?? null])) as Flags;
}

const SHORT: Record<FlagId, string> = { keyAnyCommand: "what the key may run", userSudo: "sudo", dockerGroup: "the docker group", rootLogin: "root login", passwordLogin: "password login", sharedUser: "whose user it is" };

/** One line for a card: what Weemuu can't see yet. */
export function unknownWords(flags: Flags): string | null {
  const ids = FLAG_IDS.filter((id) => flags[id] === null);
  if (!ids.length) return null;
  const names = ids.map((id) => SHORT[id]);
  return `Unknown until checked: ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}.`;
}

/** How Weemuu reaches the server, in plain words. */
export function accessWords(c: Pick<Connection, "status" | "config">): { tone: "ok" | "warn" | "none"; text: string } | null {
  if (c.status !== "ok") return null;
  const access = c.config.access;
  const flags = readFlags(c.config.flags);
  if (access === "read_only") return FLAG_IDS.some((id) => flags[id] === true) ? { tone: "warn", text: "Connected; this key only runs Weemuu's checks, with a weakness" } : { tone: "ok", text: "Connected; this key only runs Weemuu's checks" };
  if (access === "full") return { tone: "ok", text: "Connected; changes ask you once per task" };
  return { tone: "none", text: "Connected" };
}

// ---- GET /api/servers ------------------------------------------------------------------------

export interface Gauge {
  usedPct: number;
  /** Bytes, as the server counts them. */
  used: number;
  total: number;
}
export const SERVICE_STATES = ["running", "restarting", "stopped", "unknown"] as const;
export type ServiceState = (typeof SERVICE_STATES)[number];
export interface Service {
  name: string;
  kind: "systemd" | "docker";
  group: "app" | "infra" | "system";
  state: ServiceState;
  detail: string | null;
  restarts24h: number | null;
  /** Stopped by design, and why (crew-server servermap/service.ts fineWhy); never something to fix. */
  fine?: string | null;
}
export interface Deploy {
  path: string;
  repo: string | null;
  branch: string | null;
  commit: string | null;
  behindMain: number | null;
  at: string | null;
  /** Why Weemuu couldn't read it, in a sentence. */
  reason?: string | null;
}
export interface Load {
  one: number;
  five: number;
  fifteen: number;
}
export type EveryHours = null | 1 | 6 | 24;
export interface Server {
  connection: Connection;
  checkedAt: string | null;
  checking: boolean;
  error: string | null;
  memory: Gauge | null;
  disk: Gauge | null;
  load: Load | null;
  services: Service[];
  /** False when Docker isn't there or can't be read; checks.docker.reason says why. */
  containersReadable?: boolean;
  checks?: Record<string, { ok: boolean; reason: string | null }>;
  deploys: Deploy[];
  flags: Flags | null;
  schedule: { everyHours: EveryHours };
  history?: { at: string; ok: boolean }[];
  /** The projects linked to it, what of each runs here, and the addresses each serves (step 14). Older servers leave it out. */
  projects?: ServerProject[];
  /** This server only (the machine Weemuu runs on): may Weemuus use it. Null or missing on any other. */
  agents?: LocalAgents | null;
}

/** May Weemuus use this server, as which OS user, and is that user set up (CREW_AGENT_USER, its self-check passed). */
export interface LocalAgents {
  mayUse: boolean;
  name: string | null;
  ready: boolean;
}
export const isLocalAgents = (v: unknown): v is LocalAgents => isObj(v) && typeof v.mayUse === "boolean" && strOrNull(v.name) && typeof v.ready === "boolean";

// ---- Let Weemuus use this server ---------------------------------------------

export const LOCAL_AGENTS_LABEL = "Let Weemuus use this server";
export const LOCAL_AGENTS_ASK = "Let your Weemuus use this server?";
export const LOCAL_AGENTS_YES = "Let them use it";
export const LOCAL_AGENTS_NO = "Not now";
export const LOCAL_AGENTS_OFF = "Turn off";
/** What crew-server says when the agent user isn't set up; shown before anyone presses. */
export const LOCAL_AGENTS_NO_USER = "Set up the agent user first (scripts/agent-user.sh): without it, commands would run as Weemuu itself, which holds every key.";

/** The warning before it turns on: plain short sentences. */
export function localAgentsWarning(user: string | null): string {
  return [
    `Your Weemuus will run commands on the machine Weemuu itself runs on, as their own user (${user ?? "the agent user"}).`,
    "They can't read Weemuu's keys.",
    "Anything that user may do on this machine, they may do, so a mistake can take Weemuu down too.",
    "Every change still asks you first, unless you give a Weemuu write on it.",
  ].join(" ");
}

/** The line under the switch, true in both states. */
export function localAgentsLine(a: LocalAgents | null | undefined): string {
  if (a?.mayUse) return `Your Weemuus may use this server, as ${a.name ?? "the agent user"}. Reads run freely; a change asks you first.`;
  return "Only you start its checks. Your Weemuus can use it only if you let them.";
}

export interface ServerProject {
  id: string;
  name: string;
  services: string[];
  urls: string[];
}
const isServerProject = (v: unknown): v is ServerProject =>
  isObj(v) && isStr(v.id) && isStr(v.name) && Array.isArray(v.services) && v.services.every(isStr) && Array.isArray(v.urls) && v.urls.every((u) => isStr(u) && /^https:\/\/[a-z0-9.-]+$/.test(u));

const isGauge = (v: unknown): v is Gauge | null => v === null || (isObj(v) && typeof v.usedPct === "number" && Number.isFinite(v.usedPct) && typeof v.used === "number" && Number.isFinite(v.used) && typeof v.total === "number" && Number.isFinite(v.total));
const isService = (v: unknown): v is Service =>
  isObj(v) && isStr(v.name) && oneOf(["systemd", "docker"] as const, v.kind) && oneOf(["app", "infra", "system"] as const, v.group) && oneOf(SERVICE_STATES, v.state) && strOrNull(v.detail) && numOrNull(v.restarts24h);
const isDeploy = (v: unknown): v is Deploy =>
  isObj(v) && isStr(v.path) && strOrNull(v.repo) && strOrNull(v.branch) && strOrNull(v.commit) && numOrNull(v.behindMain) && strOrNull(v.at) && (v.reason === undefined || strOrNull(v.reason));
const isLoad = (v: unknown): v is Load | null => v === null || (isObj(v) && [v.one, v.five, v.fifteen].every((n) => typeof n === "number" && Number.isFinite(n)));
const EVERY = [null, 1, 6, 24];

/** One server's entry; the connection is checked by the caller's isConnection. */
export function isServer(v: unknown, isConnection: (c: unknown) => c is Connection): v is Server {
  return (
    isObj(v) &&
    isConnection(v.connection) &&
    strOrNull(v.checkedAt) &&
    typeof v.checking === "boolean" &&
    strOrNull(v.error) &&
    isGauge(v.memory) &&
    isGauge(v.disk) &&
    isLoad(v.load) &&
    (v.containersReadable === undefined || typeof v.containersReadable === "boolean") &&
    (v.checks === undefined || (isObj(v.checks) && Object.values(v.checks).every((c) => isObj(c) && typeof c.ok === "boolean" && strOrNull(c.reason)))) &&
    Array.isArray(v.services) &&
    v.services.every(isService) &&
    Array.isArray(v.deploys) &&
    v.deploys.every(isDeploy) &&
    // null until the first probe has run.
    (v.flags === undefined || v.flags === null || isObj(v.flags)) &&
    isObj(v.schedule) &&
    EVERY.includes(v.schedule.everyHours as number | null) &&
    (v.history === undefined || (Array.isArray(v.history) && v.history.every((x) => isObj(x) && isStr(x.at) && typeof x.ok === "boolean"))) &&
    (v.projects === undefined || (Array.isArray(v.projects) && v.projects.every(isServerProject))) &&
    (v.agents === undefined || v.agents === null || isLocalAgents(v.agents))
  );
}

// ---- Worth fixing, and Fix (step 14, change 3) ---------------------------------------------

/** One thing on a server worth fixing, in words, with a stable key for "asked already". */
export interface Problem {
  key: string;
  text: string;
  /** The few words for the pill when it is the only problem ("api stopped"). */
  short: string;
  /** A stopped service is broken; the rest are worth a look. */
  tone: "failed" | "warn";
}

const DISK_AT = 80;
const MEMORY_AT = 90;

/**
 * What is worth fixing on a server, worst first: stopped services, a disk or memory nearly full,
 * services that keep restarting, deploys behind main, and its access weaknesses. Only from its
 * last check; nothing before the first one.
 */
export type Health = Pick<Server, "checkedAt" | "checking" | "error" | "services" | "disk" | "memory" | "deploys" | "flags" | "connection">;

/** The problems the owner, or a Weemuu with them, said are fine (config.settled; crew-server servers.ts settle). */
export const settledKeys = (s: Pick<Server, "connection">): string[] => (Array.isArray(s.connection.config.settled) ? (s.connection.config.settled as unknown[]).filter((k): k is string => typeof k === "string") : []);

/** What needs a look: every problem the check found, less the ones said to be fine. */
export function worthFixing(s: Pick<Server, "checkedAt" | "services" | "disk" | "memory" | "deploys" | "flags" | "connection">): Problem[] {
  const settled = settledKeys(s);
  return allProblems(s).filter((p) => !settled.includes(p.key));
}

/** Problems the check still sees but someone said are fine: Checked and fine, with Undo. */
export function settledProblems(s: Pick<Server, "checkedAt" | "services" | "disk" | "memory" | "deploys" | "flags" | "connection">): Problem[] {
  const settled = settledKeys(s);
  return allProblems(s).filter((p) => settled.includes(p.key));
}

function allProblems(s: Pick<Server, "checkedAt" | "services" | "disk" | "memory" | "deploys" | "flags" | "connection">): Problem[] {
  if (!s.checkedAt) return [];
  const out: Problem[] = [];
  for (const x of s.services) if (x.group !== "system" && x.state === "stopped" && !x.fine) out.push({ key: `stopped:${x.name}`, text: `${x.name} is stopped${x.detail ? ` (${x.detail})` : ""}.`, short: `${x.name} stopped`, tone: "failed" });
  if (s.disk && s.disk.usedPct >= DISK_AT) out.push({ key: "disk", text: `The disk is ${Math.round(s.disk.usedPct)}% full (${bytesWords(s.disk.used)} of ${bytesWords(s.disk.total)}).`, short: `Disk ${Math.round(s.disk.usedPct)}% full`, tone: "warn" });
  if (s.memory && s.memory.usedPct >= MEMORY_AT) out.push({ key: "memory", text: `Memory is ${Math.round(s.memory.usedPct)}% used (${bytesWords(s.memory.used)} of ${bytesWords(s.memory.total)}).`, short: `Memory ${Math.round(s.memory.usedPct)}% used`, tone: "warn" });
  for (const x of s.services) {
    if (x.group === "system") continue;
    if (x.state === "restarting") out.push({ key: `restarting:${x.name}`, text: `${x.name} keeps restarting.`, short: `${x.name} restarting`, tone: "warn" });
    else if (x.state === "running" && (x.restarts24h ?? 0) > 0) out.push({ key: `restarts:${x.name}`, text: `${x.name} restarted ${x.restarts24h}× in the last day.`, short: `${x.name} restarting`, tone: "warn" });
  }
  for (const d of s.deploys) if ((d.behindMain ?? 0) > 0) out.push({ key: `behind:${d.path}`, text: `${d.path} is ${d.behindMain} commit${d.behindMain === 1 ? "" : "s"} behind main.`, short: "1 deploy behind", tone: "warn" });
  // What the key may do is said once, in What Weemuus may do here, never as something to fix
  //.
  return out;
}

/**
 * What Weemuus may do on a server, honestly (docs/plans/servers.md §1; ): they read freely; a change asks once per task; and what the key itself
 * would allow, said once.
 */
export function mayDoWords(s: Pick<Server, "connection" | "flags">, local: boolean): string {
  if (local) return "This is the server Weemuu runs on. Weemuus read it; they change things on it only if you let them, below.";
  const user = typeof s.connection.config.user === "string" ? s.connection.config.user : "its user";
  const flags = allFlags(s.flags, s.connection.config.flags);
  const access = s.connection.config.access;
  const read = "They read freely: services, logs, disk and configs, each read logged.";
  if (access === "read_only") return `${read} This key only runs Weemuu's checks, so the server refuses any change; to let Weemuus fix things here, connect with a key that can.`;
  const sudo = flags.userSudo === true ? `, which has sudo,` : "";
  const shared = flags.sharedUser === true ? " It's the same user you use." : "";
  return `${read} A change asks you once per task, with the exact commands, and is logged before and after. They log in as ${user}${sudo} so the limit is Weemuu's asking, not the server.${shared}`;
}

/**
 * Duuni's own look (docs/plans/servers.md §3): the thread a check handed its problems over in, and
 * which of today's problems it holds. Null when there is none, or none of today's problems is in it.
 */
export function lookOf(s: Pick<Server, "connection">, problems: Problem[]): { chat: string; held: Set<string> } | null {
  const chat = s.connection.config.lookChat;
  const looked = s.connection.config.looked;
  if (typeof chat !== "string" || !chat || !Array.isArray(looked)) return null;
  const held = new Set(problems.map((p) => p.key).filter((k) => (looked as unknown[]).includes(k)));
  return held.size ? { chat, held } : null;
}

/** A server's one status for the list: a dot and a few words. */
export function listStatus(s: Pick<Server, "checkedAt" | "checking" | "error" | "services" | "disk" | "memory" | "deploys" | "flags" | "connection">): { tone: "failed" | "warn" | "ok" | "none"; text: string } {
  if (s.checking) return { tone: "none", text: "Checking…" };
  if (s.error) return { tone: "failed", text: "Check failed" };
  if (!s.checkedAt) return { tone: "none", text: "Not checked yet" };
  const n = worthFixing(s).length;
  return n ? { tone: "warn", text: `${n} need${n === 1 ? "s" : ""} a look` } : { tone: "ok", text: "All running" };
}

/** The stopped ones that are fine by design, with why (docs/plans/servers.md §2): Checked and fine. */
export const fineOnes = (s: Pick<Server, "checkedAt" | "services">): Service[] => (s.checkedAt ? s.services.filter((x) => x.group !== "system" && x.state === "stopped" && !!x.fine) : []);

/**
 * Who Fix asks: the project chat it was opened from when that project runs here, else the
 * server's one project; null when the owner has to pick one of several (or there is none).
 */
export function fixProject(projects: ServerProject[], cameFrom: string | null): ServerProject | null {
  const from = /^\/project-chat\.html\?id=([a-z0-9][a-z0-9-]{0,39})(?:&|#|$)/.exec(cameFrom ?? "")?.[1];
  return projects.find((p) => p.id === from) ?? (projects.length === 1 ? projects[0]! : null);
}

/**
 * The words Fix writes into the chat: the server, the problem and the project, and that the plan
 * comes back for the owner's yes. Weemuu only reads servers, so the plan says what changes in the
 * repo and what the owner runs on the server.
 */
export function fixText(server: { label: string; host: string | null }, problem: Problem, project: { name: string } | null): string {
  return [
    `Fix on ${server.label}${server.host ? ` (${server.host})` : ""}: ${problem.text}`,
    project ? `Project: ${project.name}.` : null,
    "Please look at why, and make a plan for my yes: what changes in the repo, and the exact commands for the server. Read what you need; a change there asks me once.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The work about a server: asks waiting and tasks whose words name it, newest first in each. */
export function fixesFor<A extends { id: string; title: string; why?: string; name?: string }, T extends { id: string; title: string; goal?: string; name?: string | null; stage: string }>(
  label: string,
  asks: A[],
  tasks: T[],
): { asks: A[]; tasks: T[] } {
  const named = new RegExp(`(^|[^A-Za-z0-9-])${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9-])`, "i");
  return { asks: asks.filter((a) => named.test(`${a.title} ${a.why ?? ""}`)), tasks: tasks.filter((t) => named.test(`${t.title} ${t.goal ?? ""}`)) };
}

/** Bytes in words: "512 MB", "2.9 GB", "75 GB" (powers of 1024, as free and df count). */
export function bytesWords(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = Math.max(0, n);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i >= 3 && v < 10 ? v.toFixed(1) : Math.round(v)} ${units.at(i)}`;
}

/** "Checked 06:20" today, "Checked yesterday 06:20", "Checked 12 Nov"; "Not checked yet". */
export function checkedWords(at: string | null, now: Date = new Date()): string {
  if (!at) return "Not checked yet";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "Not checked yet";
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return `Checked ${time}`;
  if (days === 1) return `Checked yesterday ${time}`;
  return `Checked ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

/** One line under a service: how it runs, and what's wrong when something is. */
export function serviceWords(s: Pick<Service, "state" | "restarts24h">): { text: string; tone: "ok" | "warn" | "failed" | "none" } {
  if (s.state === "running") return s.restarts24h && s.restarts24h > 0 ? { text: `Restarted ${s.restarts24h}× today`, tone: "warn" } : { text: "Running", tone: "ok" };
  if (s.state === "restarting") return { text: "Restarting", tone: "warn" };
  if (s.state === "stopped") return { text: "Stopped", tone: "failed" };
  return { text: "Not checked", tone: "none" };
}

/** The pill on a server's card: the worst thing first, never "OK" for what wasn't checked. */
export function serverPill(s: Health): { tone: "ok" | "warn" | "failed" | "testing" | "none"; text: string } {
  if (s.checking) return { tone: "testing", text: "Checking…" };
  if (s.error) return { tone: "failed", text: "Check failed" };
  if (!s.checkedAt) return { tone: "none", text: "Not checked" };
  // One source with Worth fixing: the pill, the list's "N to fix" and the rows always agree.
  const problems = worthFixing(s);
  if (!problems.length) return { tone: "ok", text: "OK" };
  const tone = problems.some((p) => p.tone === "failed") ? "failed" : "warn";
  return { tone, text: problems.length === 1 ? problems[0]!.short : `${problems.length} to fix` };
}

/** Load, as uptime says it: the last minute, then 5 and 15. */
export function loadWords(l: Load | null): { now: string; then: string } | null {
  if (!l) return null;
  const f = (n: number) => n.toFixed(2);
  return { now: f(l.one), then: `5 min ${f(l.five)} · 15 min ${f(l.fifteen)}` };
}

/** Why there's no container list, when Docker couldn't be read. */
export function dockerWords(s: Pick<Server, "containersReadable" | "checks"> & { checkedAt?: string | null }): string | null {
  if (s.containersReadable !== false || s.checkedAt === null) return null;
  const why = s.checks?.docker?.reason?.trim();
  return `Containers aren't shown: ${why ? why.replace(/\.$/, "") : "Docker isn't there, or Weemuu can't read it"}.`;
}

/** A deploy in a line: "reports-api · main · a1b2c3d · 3 behind main". */
export function deployWords(d: Deploy): string {
  const parts = [d.repo ?? d.path, d.branch, d.commit ? d.commit.slice(0, 7) : null].filter((x): x is string => !!x);
  const behind = d.behindMain === null ? "" : d.behindMain === 0 ? " · up to date" : ` · ${d.behindMain} behind main`;
  return `${parts.join(" · ")}${behind}`;
}

export const SCHEDULE_CHOICES: { value: EveryHours; label: string }[] = [
  { value: null, label: "Only when I press Check now" },
  { value: 1, label: "Every hour" },
  { value: 6, label: "Every 6 hours" },
  { value: 24, label: "Once a day" },
];

/** Deploy folders, one per line: absolute paths, no "..", at most 10. */
export function parseDeployDirs(raw: string): { ok: true; dirs: string[] } | { ok: false; error: string } {
  const dirs: string[] = [];
  for (const line of raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    if (!line.startsWith("/") || line.split("/").includes("..") || line.length > 400 || /[\0\n]/.test(line)) return { ok: false, error: `"${line.slice(0, 60)}" isn't a folder path like /srv/reports-api.` };
    if (!dirs.includes(line)) dirs.push(line);
  }
  if (dirs.length > 10) return { ok: false, error: "At most 10 folders per server." };
  return { ok: true, dirs };
}

/**
 * A server's status in words with weight, for the list (review 2, srv-status): a healthy server
 * says nothing; one with work says what, "1 to fix" style. No dot, no colour.
 */
export function statusWords(s: Health): string | null {
  const p = serverPill(s);
  if (p.tone === "ok") return null;
  if (p.tone === "testing" || p.tone === "none" || s.error) return p.text;
  // Exactly the number of rows under Worth fixing.
  return `${worthFixing(s).length} to fix`;
}

/** The state of Map my servers, as far as the Servers hero needs it (GET /api/map-servers). */
export type MapHeroState = { phase: string; lead: { name: string } | null; proposal: { projects: { move?: unknown }[]; created: unknown[] | null } | null };

/**
 * The hero on Servers while the servers aren't mapped into projects (review 2, srv-map): the Tech
 * Lead's proposal waiting to be reviewed, or the ask to map them. Null once the map is made.
 */
export function mapHero(m: MapHeroState | null): { title: string; text: string; action: string } | null {
  if (!m) return null;
  const who = m.lead?.name ?? "The Tech Lead";
  const p = m.proposal;
  if (p && !p.created) {
    const n = p.projects.filter((x) => !x.move).length;
    return { title: `${who} found ${n} project${n === 1 ? "" : "s"} on your servers`, text: "Look over the map, keep what's right, and Create makes them projects.", action: "Review the map" };
  }
  if (p?.created) return null;
  if (m.phase === "surveying" || m.phase === "thinking") return { title: `${who} is reading your servers`, text: "It reads what runs on each one, read-only, and proposes projects from it.", action: "See how far it is" };
  return { title: "Map my servers into projects", text: `${who} reads what runs on each server, read-only, and proposes the projects it belongs to. You decide.`, action: "Map my servers" };
}
