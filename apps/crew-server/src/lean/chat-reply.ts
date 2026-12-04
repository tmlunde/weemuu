// What a thread's reply is, from its run (lean/chats.ts), and the words around it. Pure.
//   replyOf    the run's stream-json stdout → the reply text and its tool calls, folded like
//              Claude Code's ("Looked at photon02 · 5 tool calls · 41 s")
//   stopOf     how a run that gave no reply stopped, as one stop line: signed out, the usage
//              limit, paused, the watchdog (stuck or looping, lean/watchdog.ts), or failed. The one mapping every thread uses (owner threads and
//              Weemuu↔Weemuu asks alike), so a stop reads the same everywhere.
//   titleFrom  a thread's title from its first message
//   addressee  which member answers: the one named first ("Duuni, …" or "@Duuni"), else the first
//   promptFor  what the run reads: the context (project, task, the other threads on the task)
//              and what was said earlier, the first time a member speaks; then the new message
import { SPOKEN_RULE, spoken, type SpokenSentence } from "@workforce/shared/spoken";
import { PAUSED, type RunResult } from "../runs/runner.ts";
import { jsonLine } from "../runs/stream.ts";
import { ownerWords } from "./agent-words.ts";
import { argOf, OWN_RESULT, toolName, trailWith, WAITS_WORDS, type TrailItem } from "./trail.ts";

export type StopKind = "signed_out" | "team_signed_out" | "not_installed" | "team_not_installed" | "usage_limit" | "paused" | "stuck" | "looping" | "failed";

export interface ToolFold {
  calls: number;
  seconds: number;
  /** "Looked at photon02", "Read 4 things", "Asked Duuni". */
  what: string;
  /** The trail: each call with its result, and what was said between (lean/trail.ts). */
  items: TrailItem[];
}

/** What a call is doing, in a few words, for the live line ("looking at photon02"). */
function nowWords(name: string, i: Record<string, unknown>): string {
  const arg = clip(oneLine(argOf(name, i)), 60);
  switch (toolName(name)) {
    case "Read":
      return `reading ${arg.split("/").pop() || "a file"}`;
    case "Glob":
    case "Grep":
      return `looking for ${arg}`;
    case "Bash":
      return `running ${clip(oneLine(String(i.description || i.command || "")), 60)}`;
    case "ssh":
      return `looking at ${String(i.server ?? "a server").slice(0, 40)}`;
    case "ask_agent":
      return `asking ${String(i.name ?? "a teammate").slice(0, 40)}`;
    default:
      return `using ${toolName(name)}`;
  }
}

export const MAX_REPLY = 20_000;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** A whole stdout line as what the Weemuu is doing now ("looking at photon02"), or null. */
export function doingOf(raw: string): string | null {
  const m = jsonLine(raw) as { type?: unknown; message?: { content?: unknown } } | null;
  if (m?.type !== "assistant" || !Array.isArray(m.message?.content)) return null;
  const blocks = m.message.content as { type?: unknown; name?: unknown; input?: unknown }[];
  const t = blocks.filter((b) => b?.type === "tool_use" && typeof b.name === "string").at(-1);
  return t ? nowWords(t.name as string, t.input && typeof t.input === "object" ? (t.input as Record<string, unknown>) : {}) : null;
}

const list = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** The reply and its trail from a run's stdout. `ms`: how long the run took. */
export function replyOf(stdout: string, ms: number): { text: string | null; tools: ToolFold | null; resultText: string | null; isError: boolean; voice: SpokenSentence[] } {
  let text: string | null = null;
  let resultText: string | null = null;
  let isError = false;
  for (const raw of stdout.split("\n")) {
    // The line's `type`, wherever it is among the keys (Claude Code 2.1.333 writes it mid-object).
    const m = jsonLine(raw);
    if (m?.type !== "result") continue;
    resultText = typeof m.result === "string" ? m.result : null;
    isError = m.is_error === true || (m.subtype !== undefined && m.subtype !== "success");
    text = !isError && resultText?.trim() ? clip(resultText.trim(), MAX_REPLY) : null;
  }
  // Weemuu's words to the Weemuu, and what it repeats of a tool's answer, aren't its reply.
  const { items, reply } = trailWith(stdout, text, (r, echoes) => ownerWords(r, echoes));
  // How it is said (its moods and weighted words) comes out of the text: the owner never sees the tags.
  const said = reply ? spoken(reply) : null;
  return { text: reply === null ? null : said?.text.trim() || lastResult(items), tools: foldOf(items, ms), resultText, isError, voice: said?.sentences ?? [] };
}

/** A reply that was only a tool's answer repeated: what the trail says of that answer instead. */
function lastResult(items: TrailItem[]): string {
  const step = items.findLast((x): x is Extract<TrailItem, { t: "step" }> => x.t === "step" && !!x.result && (x.tool in OWN_RESULT || x.result === WAITS_WORDS));
  return step?.result ? `${step.result}.` : "Done for now.";
}

/** The fold's numbers and words from a trail; null without a tool call. */
export function foldOf(items: TrailItem[], ms: number): ToolFold | null {
  const steps = items.filter((x): x is Extract<TrailItem, { t: "step" }> => x.t === "step");
  if (!steps.length) return null;
  const servers = [...new Set(steps.filter((x) => x.tool === "ssh").map((x) => x.arg.split(",")[0]!.trim()).filter(Boolean))];
  const asked = [...new Set(steps.filter((x) => x.tool === "ask_agent").map((x) => x.arg.split(",")[0]!.trim()).filter(Boolean))];
  const reads = steps.filter((x) => ["Read", "Glob", "Grep"].includes(x.tool)).length;
  const what = servers.length ? `Looked at ${list(servers)}` : reads ? `Read ${reads} ${reads === 1 ? "thing" : "things"}` : asked.length ? `Asked ${list(asked)}` : "Worked";
  return { calls: steps.length, seconds: Math.max(1, Math.round(ms / 1000)), what, items };
}

/** Claude Code's words when the plan's limit is reached ("Claude AI usage limit reached|…", "You've hit your limit · resets 3pm"). */
export const USAGE_LIMIT = /usage limit reached|hit your (?:usage )?limit|limit reached.*resets|out of (?:extra )?usage/i;

/** Why a run gave no reply, as the thread's one stop line; null when it replied. */
export function stopOf(r: Pick<RunResult, "status" | "exitReason" | "signedOut" | "signedOutAs" | "notInstalled">, reply: { text: string | null; resultText: string | null; isError: boolean }): StopKind | null {
  // Its claude isn't there, as Weemuu's own user or the team's (runs/runner.ts).
  if (r.notInstalled) return r.notInstalled.as === "team" ? "team_not_installed" : "not_installed";
  // Whose sign-in: the team's own (CREW_AGENT_USER's) or Weemuu's; each has its own Sign in.
  if (r.signedOut) return r.signedOutAs === "team" ? "team_signed_out" : "signed_out";
  // Claude Code has said it as a plain "success" result too, so a whole result in its words counts.
  const said = reply.resultText?.trim() ?? "";
  if (said && USAGE_LIMIT.test(said) && (reply.isError || r.status !== "done" || /^(?:Claude AI usage limit reached|You've hit your (?:usage )?limit)/i.test(said))) return "usage_limit";
  if (r.status === "stopped" && r.exitReason === PAUSED) return "paused";
  // The watchdog stopped it (lean/watchdog.ts): said even when it had said something first.
  if (r.status === "stopped" && r.exitReason.startsWith("stopped: watchdog: stuck")) return "stuck";
  if (r.status === "stopped" && r.exitReason.startsWith("stopped: watchdog: looping")) return "looping";
  if (r.status === "done" && reply.text) return null;
  return "failed";
}

/** The stop line's words, the same on every thread. */
export const STOP_WORDS: Record<StopKind, string> = {
  signed_out: "Claude is signed out, so no Weemuu can answer. Sign in again in Setup, then send your message again.",
  // The thread adds its button under these words: "Sign in for the team" (Setup's Claude step).
  team_signed_out: "The team's own Claude sign-in has run out, so no Weemuu can answer. Sign in for the team, then send your message again.",
  // The OS user's name is put in by stopWords when it's known; these are the words without it.
  not_installed: "Claude Code isn't installed for Weemuu's own user. Set it up in Setup → Claude.",
  team_not_installed: "Claude Code isn't installed for the team's user. Set it up in Setup → Claude.",
  usage_limit: "Claude's usage limit is reached, so no Weemuu can answer until it resets. Send your message again then.",
  paused: "This Weemuu is paused. Resume it on its page, then send your message again.",
  stuck: "Weemuu's watchdog stopped this run: it made no progress for too long. Say how to go on, or give it a smaller step.",
  looping: "Weemuu's watchdog stopped this run: it did the same step over and over. Say what to try instead, and it goes on.",
  failed: "No answer came this time. Send your message again.",
};

/** Whose Claude Code a run uses: Weemuu's own OS user, and the agent user (CREW_AGENT_USER) when set. */
export type ClaudeUsers = { server: string; team: string | null };

/** The stop line's words, naming the OS user whose Claude Code isn't installed when it's known. */
export function stopWords(kind: StopKind, users?: ClaudeUsers | null): string {
  const who = kind === "not_installed" ? users?.server : kind === "team_not_installed" ? users?.team : null;
  return who ? `Claude Code isn't installed for ${who}. Set it up in Setup → Claude.` : STOP_WORDS[kind];
}

/** "Fix the 502 on map.photon.example" from the first message: one line, at most 60 characters. */
export function titleFrom(text: string): string {
  const line = oneLine(text.split("\n").find((l) => l.trim()) ?? "").replace(/^@\S+\s+/, "");
  if (!line) return "New conversation";
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > 30 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

/**
 * The members a message names ("Duuni, can you…", "@duuni …"), in the order it names them
 * ("@Duuni @Bob" is Duuni, then Bob), whatever the members' order; at the same place the longer name.
 */
export function namedIn<T extends { name: string }>(text: string, members: readonly T[]): T[] {
  const t = text.trim().toLowerCase();
  const found: { m: T; at: number; len: number }[] = [];
  for (const m of members) {
    const n = m.name.toLowerCase();
    const e = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const at = new RegExp(`^${e}[,:]`).test(t) ? 0 : t.search(new RegExp(`(^|\\s)@${e}(?![\\p{L}\\p{N}_])`, "u"));
    if (at >= 0) found.push({ m, at, len: n.length });
  }
  return found.sort((a, b) => a.at - b.at || b.len - a.len).map((f) => f.m);
}

/** The member a message is for: the one it names first, else the first member. */
export function addressee<T extends { name: string }>(text: string, members: readonly T[]): T | null {
  return namedIn(text, members)[0] ?? members[0] ?? null;
}

/** How often each Weemuu may speak between two of the owner's messages, when they discuss among themselves. */
export const TURNS_EACH = 2;

/** The line after a discussion among Weemuus, when it's the owner's turn again. */
export const yourTurn = (names: readonly string[]): string =>
  `${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} stopped here: your turn.`;

export interface PromptContext {
  title: string;
  project: { name: string; about: string | null; access: string } | null;
  task: string | null;
  /** The other threads about the same task: title and last line. */
  others: { title: string; last: string | null }[];
  members: string[];
  /** Said before this member's first turn, oldest first. */
  earlier: { who: string; text: string }[];
}

/** The run's input: the context and earlier lines on a member's first turn, then the message. */
export function promptFor(o: { first: boolean; context: PromptContext; from: string; text: string }): string {
  const parts: string[] = [];
  if (o.first) {
    const c = o.context;
    const about = [`This conversation is "${c.title}", with ${c.members.join(", ")}.`];
    if (c.project) about.push(`It is about the project ${c.project.name}${c.project.about ? ` (${c.project.about})` : ""}; the owner gave the team ${c.project.access} access to it.`);
    if (c.task) about.push(`It is about the task ${c.task}.`);
    if (c.others.length) about.push(`Other conversations about ${c.task ?? "it"}:\n${c.others.map((x) => `- "${x.title}"${x.last ? `: ${clip(oneLine(x.last), 200)}` : ""}`).join("\n")}`);
    parts.push(about.join("\n"));
    if (c.earlier.length) parts.push(`Said earlier in this conversation:\n${c.earlier.map((e) => `${e.who}: ${clip(oneLine(e.text), 600)}`).join("\n")}`);
  }
  parts.push(`${o.from}: ${o.text}`);
  return parts.join("\n\n");
}

/** The system prompt of a thread's run: who the Weemuu talks to, and how to ask a teammate. */
/** A coffee chat's words (docs/plans/coffee.md C3): small talk, short, and a task only as a proposal. */
export const COFFEE_RULE = [
  "This is a coffee break, not work: small talk with the owner (and maybe teammates). Answer in one or two short sentences, at most 200 characters. Ask a question only sometimes. No lists, no markdown, no emoji. You may say you don't know; never invent facts about the projects.",
  "Never start or promise work on your own. When the owner asks for a task, propose it with the propose_task tool, in the conversation's project (the owner names it with @); it waits for their yes in Needs you. If the conversation has no project yet, ask which one in one line.",
].join("\n\n");

/**
 * A thread with its own work folder (docs/plans/acts.md): do the work, like Claude Code; anything
 * outward-facing goes through Weemuu's tools, which ask the owner when it's needed.
 */
export const SHELL_RULE =
  "You have a shell: run commands, and read, edit and write files, in your own folder for this conversation (it is kept between turns). Do the work yourself, like a good engineer at a terminal; never give the owner steps you could do. For code, find the repo with use_repo (no repo: the list of the team's repos) and work in your copy. Anything that reaches outside your folder (a server, GitHub) goes through Weemuu's tools, which ask the owner when it's needed: you don't ask first in words, the tool does. Only when no tool can do it, say plainly what is missing.";

export function chatSystem(o: { name: string; role: string; team: string[]; peer: boolean; coffee?: boolean; inChat?: string[]; shell?: boolean }): string {
  const mates = o.team.filter((n) => n !== o.name);
  if (o.coffee) return [`You are ${o.name}, the ${o.role} on a small team of Weemuus working for one owner, at the coffee machine.`, COFFEE_RULE, SPOKEN_RULE, "Write in plain words. Never print secrets."].join("\n\n");
  return [
    `You are ${o.name}, the ${o.role} on a small team of Weemuus working for one owner. ${o.peer ? "A teammate asks you something; answer them plainly and briefly, with what you know or found." : "This is a conversation with the owner in Weemuu's chat; answer plainly and briefly, the way a good colleague would."}`,
    o.shell ? SHELL_RULE : "",
    o.peer ? "" : "You can run commands on the team's servers with the ssh tool. Reading and scanning never ask. A change asks the owner once for this task: when ssh says it waits for their yes, say in one line why you need it and end your turn; Weemuu brings you back with their answer.",
    !o.peer && (o.inChat ?? []).some((n) => n !== o.name)
      ? `Also in this conversation: ${(o.inChat ?? []).filter((n) => n !== o.name).join(", ")}. To hand the word to one of them, write @ and their name in your answer: they answer next, here, without the owner. Do it only when they have something to add; never just to agree. When you need the owner, ask them and name no one. Each of you speaks at most ${TURNS_EACH} times before it's the owner's turn again.`
      : "",
    mates.length ? `You can ask a teammate with the ask_agent tool (name and one clear question); their answer comes back to you. Your team: ${mates.join(", ")}. Ask only when they know something you don't.` : "",
    // A teammate's answer goes back to the one who asked, never played: no tags there.
    o.peer ? "" : SPOKEN_RULE,
    "Write in plain words. Never print secrets.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
