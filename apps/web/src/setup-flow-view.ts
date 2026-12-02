// Onboarding's steps, the words and decisions (docs/plans/onboarding.md, the canvas's renderVals):
// You, Claude's share, GitHub's repo list, the servers to add and their scan, Telegram's three
// lines, and the main projects onboarding sends to the map. Pure, so it is tested; the step files
// put it on the page.
import type { Repo } from "./connections-view.ts";
import type { TelegramState } from "./telegram-view.ts";
import type { PlanId, PlanSummary } from "./setup-view.ts";

/** The first word of the owner's name, as Duuni greets them; "there" without one. */
export const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || "there";

// What Duuni says back on You's preview: templates in a Roald Dahl-ish voice (the owner's ask,
// 30 Nov), as short as the line they replace. Weemuu has no model yet at this step: Claude is next.
const ROLE_KINDS: { kind: string; test: RegExp }[] = [
  { kind: "code", test: /engineer|developer|\bdev\b|cto|programmer|coder|devops|\bsre\b|hacker|software/i },
  { kind: "design", test: /design|\bux\b|\bui\b|artist|illustrat|creative|architect/i },
  { kind: "numbers", test: /scien|research|analy|\bdata\b|statistic|economist|account|finance/i },
  { kind: "product", test: /product|\bpm\b|project manager/i },
  { kind: "boss", test: /founder|\bceo\b|owner|boss|director|manager|\blead\b|head of|chief|partner|president/i },
];
const ROLE_LINES: Record<string, string[]> = {
  code: ["We'll talk in code, and I won't fuss you with the obvious bits.", "I'll show you the diff, not a dreary essay about it."],
  design: ["How whizzpopping. I'll show you pictures first and words after.", "Lovely. You'll see it before you read about it."],
  numbers: ["I'll bring the numbers, and say plainly how sure I am.", "Splendid. Facts first, guesses labelled as guesses."],
  product: ["I'll bring you choices, not chores, one line each.", "Then you'll get the trade-off, and one clear question."],
  boss: ["I'll keep it short and ask only for what needs your yes.", "Gloriumptious. The big picture, and one question at a time."],
  other: ["How marvellous. I'll keep it simple, and say what I need in one line.", "What a thing to be! No jargon from me, just one clear question at a time.", "Splendid. I'll explain things as if over breakfast, and keep it short."],
};

/** "A waffle king", "An engineer", "A CTO", "An SRE"; null when the words don't read as a role. */
export function aRole(role: string): string | null {
  const r = role.replace(/\s+/g, " ").trim();
  if (!r || r.length > 40 || /[.!?]/.test(r)) return null;
  const first = r.split(" ")[0]!;
  // A sentence ("I run a bakery") or a role that already has its word ("the boss", "my own boss").
  if (/^(i|i'm|im|we)$/i.test(first)) return null;
  if (/^(a|an|the|my|our)$/i.test(first)) return `${r.charAt(0).toUpperCase()}${r.slice(1)}`;
  const acronym = first.length > 1 && first === first.toUpperCase() && /[A-Z]/.test(first);
  const text = acronym ? r : `${r.charAt(0).toLowerCase()}${r.slice(1)}`;
  const an = acronym ? /^[AEFHILMNORSX]/.test(first) : /^[aeiou]/i.test(first) && !/^(uni|use|usu|uti|eu|one)/i.test(first) || /^(hour|honest|honou?r|heir)/i.test(first);
  return `${an ? "An" : "A"} ${text}`;
}

/** What Duuni says back on You's preview, from what the owner does. */
export function roleLine(role: string): string {
  const r = role.trim();
  if (!r) return "Tell me what you do, and I'll pitch my answers just right.";
  const kind = ROLE_KINDS.find((k) => k.test.test(r))?.kind ?? "other";
  const lines = ROLE_LINES[kind]!;
  // Chosen by the first letter, so the line holds still while the owner types the rest.
  const line = lines[r.toLowerCase().charCodeAt(0) % lines.length]!;
  const who = aRole(r);
  return who ? `${who}! ${line}` : line;
}

/** Duuni's line on You's preview, written as the owner types. */
export const helloLine = (name: string, role: string) => `Hi ${firstName(name)}. I'm Duuni, your Tech Lead. ${roleLine(role)}`;

// Claude's share --------------------------------------------------------------------------

const SHARE_BLURBS: Record<PlanId, string> = {
  light: "Leaves most of your plan for your own work.",
  normal: "A steady share for a small team. The usual choice.",
  heavy: "Most of your plan goes to the team. For busy weeks.",
};
export const SHARE_LABELS: Record<PlanId, string> = { light: "Light", normal: "Normal", heavy: "Heavy" };

/**
 * One share on Claude's preview, in the server's numbers: the bar is its team limit against the
 * biggest share's, and the line under it the runs and hours a month it allows. Nothing is billed.
 */
export function shareView(plans: PlanSummary[], id: PlanId): { label: string; blurb: string; width: string; team: string } {
  const max = Math.max(1, ...plans.map((p) => p.team.runs));
  const p = plans.find((x) => x.id === id);
  const pct = p ? Math.max(8, Math.round((p.team.runs / max) * 100)) : 50;
  return {
    label: SHARE_LABELS[id],
    blurb: SHARE_BLURBS[id],
    width: `${pct}%`,
    team: p ? `${p.team.runs} runs · ${p.team.hours} h a month` : "",
  };
}

/** "Signed in · Max plan · Normal share", once Claude is in. */
export function signedInLine(plan: string | null, share: PlanId): string {
  const word = plan ? `${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan` : "Claude account";
  return `Signed in · ${word} · ${SHARE_LABELS[share]} share`;
}

// GitHub ----------------------------------------------------------------------------------

/** GitHub's preview: the repos Weemuu may read, or how many there will be once connected. */
export function repoList(repos: Repo[] | null, owner: string | null): { head: string; rows: { name: string; note: string }[] } {
  if (!repos) return { head: "Your repos, once you connect", rows: [] };
  const allowed = repos.filter((r) => r.allowed !== false);
  return {
    head: `${owner ? `${owner} · ` : ""}${allowed.length} ${allowed.length === 1 ? "repo" : "repos"} Weemuu may read · free`,
    rows: allowed.slice(0, 12).map((r) => ({ name: r.fullName, note: r.project ? `in ${r.project.name}` : "can read" })),
  };
}


// Servers ---------------------------------------------------------------------------------

/**
 * What the owner typed on Servers: "deploy@my-server" signs in as that user with Weemuu's key;
 * "my-server" makes Weemuu its own read-only user, with a block to run as root. Add :port if it
 * isn't 22.
 */
export function parseServer(raw: string): { ok: true; host: string; port?: number; user: string | null; label: string } | { ok: false; error: string } {
  const s = raw.trim();
  if (!s) return { ok: false, error: "Write the server, like deploy@my-server or 203.0.113.40." };
  const at = s.lastIndexOf("@");
  const user = at >= 0 ? s.slice(0, at) : null;
  const rest = at >= 0 ? s.slice(at + 1) : s;
  if (user !== null && !/^[a-z_][a-z0-9_.-]{0,31}$/.test(user)) return { ok: false, error: "A user name is lower case letters, digits, _ . and -." };
  const m = /^([A-Za-z0-9.-]{1,253}|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/.exec(rest);
  if (!m) return { ok: false, error: "Write the server's name or IP, like deploy@203.0.113.40. Add :port if it isn't 22." };
  const host = m[1]!.replace(/^\[|\]$/g, "");
  const port = m[2] === undefined ? undefined : Number(m[2]);
  if (port !== undefined && (port < 1 || port > 65535)) return { ok: false, error: "The port is a number from 1 to 65535." };
  return { ok: true, host, ...(port !== undefined ? { port } : {}), user, label: host };
}

/** "Scan 5 servers". */
export const scanLabel = (n: number) => `Scan ${n} ${n === 1 ? "server" : "servers"}`;

export interface ScanEntry {
  id: string;
  label: string;
  surveying: boolean;
  error: string | null;
  survey: { folders: unknown[]; sites: unknown[] } | null;
}

export function isScanEntries(v: unknown): v is ScanEntry[] {
  return Array.isArray(v) && v.every((e) => !!e && typeof e === "object" && typeof (e as ScanEntry).id === "string" && typeof (e as ScanEntry).label === "string" && typeof (e as ScanEntry).surveying === "boolean");
}

export type ScanState = "waiting" | "testing" | "no_key" | "reading" | "read" | "failed";

/** One row of Servers' preview: its bar and what Weemuu found, in words. */
export function scanRow(name: string, state: ScanState, entry: ScanEntry | null, why: string | null = null): { name: string; pct: string; note: string; done: boolean } {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (state === "read" && entry?.survey) {
    return { name, pct: "100%", note: `${plural(entry.survey.folders.length, "folder", "folders")}, ${plural(entry.survey.sites.length, "site", "sites")}`, done: true };
  }
  if (state === "reading" || state === "testing") return { name, pct: "55%", note: state === "testing" ? "signing in…" : "reading…", done: false };
  if (state === "no_key") return { name, pct: "0%", note: why ?? "Can't sign in yet: add the key", done: false };
  if (state === "failed") return { name, pct: "0%", note: entry?.error ?? why ?? "Couldn't read it", done: false };
  return { name, pct: "0%", note: "waiting", done: false };
}

/** The line next to Continue while the scan runs, and once it's done. */
export function scanLine(states: ScanState[]): string {
  const read = states.filter((s) => s === "read").length;
  const busy = states.some((s) => s === "reading" || s === "testing" || s === "waiting");
  if (busy) return "Scanning… keeps going while you finish";
  if (read === states.length && read > 0) return `✓ Read ${read} ${read === 1 ? "server" : "servers"}`;
  return read ? `Read ${read} of ${states.length}. Add the key on the others, then scan again.` : "None could be read yet. Add the key, then scan again.";
}

/**
 * What Duuni says under Servers' preview: the scan is his first job, so he says when it's done
 * (so it is clear the scan is done: Duuni says so).
 */
export function scanSays(states: ScanState[], entries: (ScanEntry | null)[], mapping: boolean): { mood: "idle" | "read" | "happy" | "needs"; text: string } | null {
  if (!states.length || states.every((s) => s === "waiting")) return null;
  if (states.some((s) => s === "reading" || s === "testing")) return { mood: "read", text: "I'm reading your servers, read only. Carry on: I'll keep going while you finish." };
  const read = states.filter((s) => s === "read").length;
  if (read < states.length) return { mood: "needs", text: read ? `I read ${read} of ${states.length}. I can't get into the others yet: add the key, then Scan again.` : "I can't get in yet. Add the key, then Scan again." };
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const folders = entries.reduce((n, e) => n + (e?.survey?.folders.length ?? 0), 0);
  const sites = entries.reduce((n, e) => n + (e?.survey?.sites.length ?? 0), 0);
  const found = `Done! I read ${plural(read, "server", "servers")}: ${plural(folders, "folder", "folders")} and ${plural(sites, "site", "sites")}.`;
  return { mood: "happy", text: mapping ? `${found} Now I'm sorting them into projects; they'll be waiting for you at the end.` : `${found} You can go on.` };
}

/** The preview's head: ready, scanning, or scanned. */
export function scanHead(states: ScanState[]): string {
  if (!states.length || states.every((s) => s === "waiting")) return "READY TO SCAN · READ ONLY";
  return states.some((s) => s === "reading" || s === "testing") ? "SCANNING · READ ONLY" : "SCANNED · READ ONLY";
}

/**
 * The main projects onboarding sends with the map: the ones there are, then names many repos
 * start with ("photon-receiver", "photon-map" → "photon"), then the company. One to eight.
 */
export function brandsFor(repos: string[], existing: string[], company: string | null): string[] {
  const out: string[] = [];
  const add = (b: string) => {
    const t = b.trim().slice(0, 40).replace(/[\n<>]/g, "");
    if (t && out.length < 8 && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  };
  existing.forEach(add);
  const counts = new Map<string, number>();
  for (const r of repos) {
    const name = (r.split("/").pop() ?? "").toLowerCase();
    const head = name.split(/[-_.]/)[0] ?? "";
    if (head.length >= 3) counts.set(head, (counts.get(head) ?? 0) + 1);
  }
  [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .forEach(([head]) => add(head.charAt(0).toUpperCase() + head.slice(1)));
  if (company) add(company);
  if (!out.length) add("Main");
  return out;
}

// Telegram --------------------------------------------------------------------------------

/** Telegram's three lines (phase 1: your own bot through BotFather): which one the owner is on. */
export function telegramLines(t: TelegramState | null): { n: 1 | 2 | 3; title: string; state: "done" | "now" | "todo" }[] {
  const at = !t?.connected ? 1 : !t.paired ? 3 : 4;
  const st = (n: number) => (n < at ? "done" : n === at || (n === 2 && at === 1) ? "now" : "todo") as "done" | "now" | "todo";
  return [
    { n: 1, title: "Open BotFather in Telegram and send /newbot", state: st(1) },
    { n: 2, title: "Paste the token BotFather gives you", state: st(2) },
    { n: 3, title: "Open the pairing link on your phone, and press Start", state: st(3) },
  ];
}

/** "✓ Connected · @weemuu_photon_bot". */
export const telegramDoneLine = (t: TelegramState) => `Connected · @${t.bot ?? "your bot"}${t.paired?.name ? ` · paired with ${t.paired.name}` : ""}`;
