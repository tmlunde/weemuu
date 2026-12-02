// A run's trail, the way Claude Code's terminal shows it: each tool call as one
// line, its name and main argument ("Bash(git log -S PG_POOL_SIZE)", "ssh(photon02, uptime)"),
// with a short result under it ("54 lines", "exit 0", "Received 12 KB"), and what the Weemuu
// said between the steps. Built line by line from claude's stream-json (tool_use, tool_result,
// text), so a live reply and the stored one show the same steps. Pure. Everything is the agent's
// output or a server's: redacted (now/redact.ts) and cut short; a token never gets this far.
import { redact } from "../now/redact.ts";
import { jsonLine } from "../runs/stream.ts";
import { echoesOf, ownerWords } from "./agent-words.ts";

export type TrailItem = { t: "say"; text: string } | { t: "step"; id: string; tool: string; arg: string; result: string | null; ok: boolean | null };

export const MAX_ITEMS = 60;
const ARG = 160;
const RESULT = 100;
const SAY = 1000;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const clean = (s: string, n: number) => clip(oneLine(redact(s.replaceAll("\u0000", ""))), n);
const base = (p: unknown) => (typeof p === "string" && p ? p : "");
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** A tool by its short name: Weemuu's own tools lose their mcp__crew__ prefix. */
export const toolName = (name: string) => name.replace(/^mcp__[^_]+__/, "");

/** The main argument of a call, as Claude Code shows it. */
export function argOf(name: string, i: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v));
  switch (toolName(name)) {
    case "Bash":
      return s(i.command);
    case "Read":
    case "Edit":
    case "Write":
      return base(i.file_path);
    case "Glob":
    case "Grep":
      return [s(i.pattern), s(i.path)].filter(Boolean).join(", ");
    case "WebFetch":
      return s(i.url);
    case "WebSearch":
      return s(i.query);
    case "ssh":
      return [s(i.server), s(i.command)].filter(Boolean).join(", ");
    case "ask_agent":
      return [s(i.name), s(i.question)].filter(Boolean).join(", ");
    default: {
      const first = Object.values(i).find((v) => typeof v === "string");
      return s(first);
    }
  }
}

function text(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c) => (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string" ? (c as { text: string }).text : "")).join("\n");
  return "";
}

/**
 * Weemuu's own tools in the owner's words, when their answer has no `shown` (an older run's): the
 * answer itself is for the Weemuu ("…End your turn now"), never shown.
 */
export const OWN_RESULT: Record<string, string> = {
  submit_plan: "Plan sent to you",
  ask_owner: "Question sent to you",
  hand_in: "Handed in to you",
  close_task: "Handed in to you",
  propose_task: "Proposal sent to you",
};
/** The broker's answer when a change waits for the owner's Allow (broker/ssh.ts, sent as text). */
const WAITS_FOR_ALLOW = /^Not run yet: changing /;
export const WAITS_WORDS = "Waits for your Allow";

/** A result in a few words: the exit code, how many lines, how much came back. */
export function resultOf(tool: string, raw: string, isError: boolean): string {
  const lines = raw ? raw.replace(/\n+$/, "").split("\n").length : 0;
  if (isError) return clean(raw.split("\n").find((l) => l.trim()) ?? "Refused", RESULT);
  // A tool that says what the owner sees of its answer ({ shown }) is shown that, and only that.
  try {
    const r = JSON.parse(raw) as { shown?: unknown };
    if (r && typeof r === "object" && typeof r.shown === "string" && r.shown.trim()) return clean(r.shown, RESULT);
  } catch {
    /* plain text */
  }
  if (OWN_RESULT[tool]) return OWN_RESULT[tool];
  if (tool === "ssh") {
    if (WAITS_FOR_ALLOW.test(raw)) return WAITS_WORDS;
    try {
      const r = JSON.parse(raw) as { code?: unknown; exitCode?: unknown; stdout?: unknown; waiting?: unknown };
      if (r.waiting) return WAITS_WORDS;
      const code = typeof r.code === "number" ? r.code : typeof r.exitCode === "number" ? r.exitCode : "?";
      const out = typeof r.stdout === "string" && r.stdout ? r.stdout.replace(/\n+$/, "").split("\n").length : 0;
      return `exit ${code}${out ? ` · ${plural(out, "line")}` : ""}`;
    } catch {
      /* not the broker's JSON */
    }
  }
  if (tool === "ask_agent") {
    try {
      const r = JSON.parse(raw) as { answer?: unknown };
      if (typeof r.answer === "string") return clean(r.answer, RESULT);
    } catch {
      /* plain text */
    }
  }
  if (tool === "WebFetch") return `Received ${Math.max(1, Math.round(Buffer.byteLength(raw) / 1024))} KB`;
  if (tool === "Bash") return raw.trim() ? plural(lines, "line") : "done";
  if (tool === "Edit" || tool === "Write") return "done";
  return raw.trim() ? plural(lines, "line") : "nothing";
}

export class TrailBuilder {
  readonly items: TrailItem[] = [];
  private rest = "";
  private dropped = 0;
  /** Sentences of this run's tool answers: words for the Weemuu, taken out when it repeats them. */
  readonly echoes: string[] = [];

  /** A chunk of stdout, possibly split mid-line. Returns whether the trail changed. */
  push(chunk: string): boolean {
    const lines = (this.rest + chunk).split("\n");
    this.rest = lines.pop() ?? "";
    let changed = false;
    for (const l of lines) changed = this.line(l) || changed;
    return changed;
  }

  end(): TrailItem[] {
    if (this.rest) this.line(this.rest);
    this.rest = "";
    return this.items;
  }

  /** Steps cut off the front to keep MAX_ITEMS. */
  get cut(): number {
    return this.dropped;
  }

  private add(it: TrailItem): void {
    this.items.push(it);
    while (this.items.length > MAX_ITEMS) {
      this.items.shift();
      this.dropped++;
    }
  }

  private line(raw: string): boolean {
    const m = jsonLine(raw) as { type?: unknown; message?: { content?: unknown } } | null;
    if (!m || m.type === "stream_event") return false;
    const content = Array.isArray(m.message?.content) ? (m.message!.content as Record<string, unknown>[]) : [];
    let changed = false;
    if (m.type === "assistant") {
      for (const b of content) {
        if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) {
          const said = ownerWords(b.text, this.echoes);
          if (!said) continue;
          this.add({ t: "say", text: clip(redact(said), SAY) });
          changed = true;
        } else if (b?.type === "tool_use" && typeof b.name === "string") {
          const input = b.input && typeof b.input === "object" ? (b.input as Record<string, unknown>) : {};
          this.add({ t: "step", id: typeof b.id === "string" ? b.id : `s${this.items.length}`, tool: clip(toolName(b.name), 40), arg: clean(argOf(b.name, input), ARG), result: null, ok: null });
          changed = true;
        }
      }
    } else if (m.type === "user") {
      for (const b of content) {
        if (b?.type !== "tool_result" || typeof b.tool_use_id !== "string") continue;
        this.echoes.push(...echoesOf(text(b.content)));
        const step = this.items.find((x): x is Extract<TrailItem, { t: "step" }> => x.t === "step" && x.id === b.tool_use_id);
        if (!step) continue;
        step.ok = b.is_error !== true;
        step.result = resultOf(step.tool, text(b.content), b.is_error === true);
        changed = true;
      }
    }
    return changed;
  }
}

/** The whole trail of a finished run; the last thing said is the reply itself, so it goes. */
export function trailOf(stdout: string, reply: string | null): TrailItem[] {
  return trailWith(stdout, reply).items;
}

/** The trail and the sentences of its tool answers (chat-reply.ts takes them out of the reply). */
export function trailWith(stdout: string, reply: string | null, clean: (r: string, echoes: string[]) => string = (r) => r): { items: TrailItem[]; echoes: string[]; reply: string | null } {
  const b = new TrailBuilder();
  b.push(stdout);
  const items = b.end();
  reply = reply === null ? null : clean(reply, b.echoes);
  const last = items.at(-1);
  if (last?.t === "say" && reply !== null && oneLine(last.text) === oneLine(redact(reply)).slice(0, oneLine(last.text).length)) items.pop();
  return { items, echoes: b.echoes, reply };
}
