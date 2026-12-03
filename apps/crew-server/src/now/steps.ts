// What an agent is doing, as plain steps (Roadmap after go live, 1: "watch an agent work").
// The source is Paperclip's run log: records {ts, stream, chunk, seq}, whose stdout chunks
// carry Claude Code's stream-json, possibly split mid-line. Each tool use becomes a step,
// with what came back as its detail. Everything here is the agent's output: untrusted text,
// capped, and shown by the browser as text only. Events it doesn't know become a plain step.

export type StepKind = "start" | "read" | "edit" | "write" | "run" | "tests" | "commit" | "search" | "ask" | "handin" | "propose" | "progress" | "say" | "refused" | "tool" | "end" | "other";

export interface Step {
  kind: StepKind;
  title: string;
  /** The raw output, capped. */
  detail?: string;
  /** When Paperclip logged it, if known. */
  at?: string;
  /** What the agent said the tool call is for (a command's description), if it said. */
  about?: string;
  /** What the call did, to tell two calls apart (the watchdog): a tool's name and its input. Never shown. */
  key?: string;
}

/** The same call: the same kind, the same thing done (its key, else its title), never only the same description. */
export const sameCallKey = (s: Pick<Step, "kind" | "title" | "key">) => `${s.kind}\u0000${s.key ?? s.title}`;

export const MAX_STEPS = 200;
export const MAX_DETAIL = 4000;
const MAX_TITLE = 160;

/** Claude Code's stdout from Paperclip's run log (NDJSON records, or the /log answer's content). */
export function streamFrom(log: unknown): string {
  const content = typeof log === "string" ? log : log && typeof log === "object" && typeof (log as { content?: unknown }).content === "string" ? (log as { content: string }).content : "";
  let out = "";
  for (const line of content.split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as { stream?: unknown; chunk?: unknown };
      if (r.stream === "stdout" && typeof r.chunk === "string") out += r.chunk;
    } catch {
      // A half-written last record: the next read has it whole.
    }
  }
  return out;
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const clip = (s: string, n = MAX_TITLE) => {
  const t = oneLine(s);
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
};
const cap = (s: string) => (s.length <= MAX_DETAIL ? s : `${s.slice(0, MAX_DETAIL)}\n… (cut short: ${s.length - MAX_DETAIL} more characters)`);

function text(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c) => (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string" ? (c as { text: string }).text : "")).join("\n");
  return "";
}

const firstLine = (s: string) => s.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
const lines = (s: unknown) => (typeof s === "string" && s ? s.split("\n").length : 0);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

const TESTS = /^(?:npm|pnpm|yarn)\s+(?:run\s+)?test\b|^(?:npx\s+)?(?:vitest|jest|pytest|mocha)\b|^go\s+test\b|^cargo\s+test\b/;
const COMMIT = /\bgit\s+commit\b[\s\S]*?-m\s+(?:"([^"]*)"|'([^']*)')/;

interface Pending {
  step: Step;
  name: string;
  input: Record<string, unknown>;
}

/**
 * Turns a run's log into steps a piece at a time, so a poll parses only what's new. Keeps at
 * most MAX_STEPS (the newest) and a half-written stdout line until the rest arrives.
 */
export class StepParser {
  readonly steps: Step[] = [];
  private readonly open = new Map<string, Pending>();
  private rest = "";
  private ts: string | undefined;
  private readonly cwd: string | null;

  constructor(o: { cwd?: string | null } = {}) {
    this.cwd = o.cwd ?? null;
  }

  /** Paperclip log records (NDJSON, whole lines only): their stdout goes to feed(), each step stamped with its record's time. */
  feedLog(records: string): void {
    for (const line of records.split("\n")) {
      if (!line.trim()) continue;
      let r: { stream?: unknown; chunk?: unknown; ts?: unknown };
      try {
        r = JSON.parse(line) as typeof r;
      } catch {
        continue; // A half-written last record: the next read has it whole.
      }
      if (r.stream !== "stdout" || typeof r.chunk !== "string") continue;
      if (typeof r.ts === "string" && !Number.isNaN(Date.parse(r.ts))) this.ts = new Date(r.ts).toISOString();
      this.feed(r.chunk);
    }
  }

  /** Claude Code's stdout (stream-json), possibly ending mid-line. */
  feed(stdout: string): void {
    const text = this.rest + stdout;
    const end = text.lastIndexOf("\n");
    this.rest = end < 0 ? text : text.slice(end + 1);
    if (end < 0) return;
    for (const raw of text.slice(0, end).split("\n")) this.line(raw);
  }

  /** At the end of a log: a last line with no newline. */
  flush(): void {
    const r = this.rest;
    this.rest = "";
    if (r.trim()) this.line(r);
  }

  private rel(p: unknown): string {
    const f = typeof p === "string" ? p : "";
    return this.cwd && f.startsWith(`${this.cwd}/`) ? f.slice(this.cwd.length + 1) : f;
  }

  private add(s: Step): Step {
    const step: Step = { ...s, title: clip(s.title) };
    if (step.at === undefined && this.ts) step.at = this.ts;
    this.steps.push(step);
    if (this.steps.length > MAX_STEPS) this.steps.splice(0, this.steps.length - MAX_STEPS);
    return step;
  }

  private line(raw: string): void {
    if (!raw.trim()) return;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = e.type;
    if (type === "system") {
      if (e.subtype === "init") this.add({ kind: "start", title: "Started" });
      return; // Claude Code's own bookkeeping (thinking tokens, permissions, vcs state).
    }
    if (type === "rate_limit_event") return;
    if (type === "assistant") {
      const content = ((e.message as { content?: unknown[] } | undefined)?.content ?? []) as Record<string, unknown>[];
      for (const c of content) {
        if (c.type === "text" && typeof c.text === "string" && c.text.trim()) this.add({ kind: "say", title: `Said: ${firstLine(c.text)}`, detail: cap(c.text) });
        if (c.type !== "tool_use") continue;
        const name = String(c.name ?? "");
        const input = (c.input && typeof c.input === "object" ? c.input : {}) as Record<string, unknown>;
        const step = this.add(toolStep(name, input, (p) => this.rel(p)));
        if (typeof c.id === "string") {
          this.open.set(c.id, { step, name, input });
          // Tool uses whose result never comes don't pile up.
          if (this.open.size > MAX_STEPS) this.open.delete(this.open.keys().next().value!);
        }
      }
      return;
    }
    if (type === "user") {
      const content = ((e.message as { content?: unknown[] } | undefined)?.content ?? []) as Record<string, unknown>[];
      for (const c of content) {
        if (c.type !== "tool_result" || typeof c.tool_use_id !== "string") continue;
        const p = this.open.get(c.tool_use_id);
        if (!p) continue;
        this.open.delete(c.tool_use_id);
        finish(p, text(c.content), c.is_error === true);
      }
      return;
    }
    if (type === "result") {
      this.add({ kind: "end", title: e.subtype === "success" || e.subtype === undefined ? "Finished" : `Stopped: ${String(e.subtype)}` });
      return;
    }
    this.add({ kind: "other", title: `Something else happened (${clip(String(type ?? "unknown"), 40)})` });
  }
}

/** The agent's steps, oldest first: at most MAX_STEPS, the newest kept. */
export function stepsFrom(stream: string, o: { cwd?: string | null } = {}): Step[] {
  const p = new StepParser(o);
  p.feed(stream);
  p.flush();
  return p.steps;
}

function toolStep(name: string, input: Record<string, unknown>, rel: (p: unknown) => string): Step {
  const cmd = typeof input.command === "string" ? input.command : "";
  switch (name) {
    case "Read":
      return { kind: "read", title: `Reading ${rel(input.file_path)}` };
    case "Edit": {
      const d = lines(input.new_string) - lines(input.old_string);
      return { kind: "edit", title: `Edited ${rel(input.file_path)}${d ? ` (${d > 0 ? "+" : "−"}${plural(Math.abs(d), "line")})` : ""}` };
    }
    case "Write":
      return { kind: "write", title: `Wrote ${rel(input.file_path)} (+${plural(lines(input.content) - (String(input.content ?? "").endsWith("\n") ? 1 : 0) || 1, "line")})` };
    case "Glob":
    case "Grep":
      return { kind: "search", title: `Looked for ${String(input.pattern ?? "")}` };
    case "Bash": {
      const m = COMMIT.exec(cmd);
      const about = typeof input.description === "string" && input.description.trim() ? { about: clip(input.description, 100) } : {};
      if (m) return { kind: "commit", title: `Committed: ${firstLine(m[1] ?? m[2] ?? "")}`, ...about };
      if (TESTS.test(cmd.trim())) return { kind: "tests", title: "Ran tests", ...about };
      return { kind: "run", title: `Ran: ${cmd}`, ...about };
    }
    case "mcp__crew__progress":
      return { kind: "progress", title: `Progress: ${String(input.line ?? "")}` };
    case "mcp__crew__ask_owner":
      return { kind: "ask", title: `Asked you: ${String(input.question ?? "")}` };
    case "mcp__crew__close_task":
      return { kind: "handin", title: "Handed in" };
    case "mcp__crew__propose_task":
      return { kind: "propose", title: `Proposed: ${String(input.title ?? "")}` };
    default:
      // Six different ssh commands are six steps, not one.
      return { kind: "tool", title: `Used a tool: ${name.replace(/^mcp__[^_]+__/, "")}`, key: `${name}\u0000${JSON.stringify(input).slice(0, 2000)}` };
  }
}

/** Fills a step in from what came back. */
function finish(p: Pending, out: string, isError: boolean): void {
  const s = p.step;
  s.detail = cap(out);
  if (isError) {
    if (s.kind === "handin") s.title = clip(`Tried to hand in: ${firstLine(out)}`);
    else if (s.kind === "run" || s.kind === "tests" || s.kind === "commit") s.title = clip(`Refused: ${String(p.input.command ?? "")}`);
    s.kind = s.kind === "handin" ? "handin" : "refused";
    return;
  }
  if (s.kind === "tests") s.title = clip(`Ran tests: ${lastResultLine(out)}`);
  else if (s.kind === "run" && firstLine(out)) s.title = clip(`${s.title} → ${firstLine(out)}`);
}

/** The test runner's summary: the last line mentioning passed or failed, else the last line. */
function lastResultLine(out: string): string {
  const ls = out.split("\n").map((l) => l.trim()).filter(Boolean);
  return [...ls].reverse().find((l) => /\b(pass|fail)/i.test(l)) ?? ls.at(-1) ?? "done";
}

/** What the agent is on now: a tool call, in words, and since when. */
export interface Activity {
  label: string;
  since: string;
}

const NOT_ACTIVITY = new Set<StepKind>(["start", "say", "end", "other"]);
const VERBS: Record<string, string> = { run: "Running", get: "Getting", set: "Setting", stop: "Stopping", put: "Putting", cut: "Cutting", plan: "Planning" };
const ING = new Set(["add", "build", "check", "clean", "commit", "compare", "compile", "convert", "copy", "count", "create", "delete", "deploy", "export", "fetch", "find", "fix", "format", "generate", "import", "install", "lint", "list", "load", "look", "make", "measure", "merge", "move", "open", "print", "pull", "push", "read", "remove", "render", "rename", "search", "show", "start", "test", "type", "update", "verify", "view", "write", "draw", "save", "sort", "wait", "watch", "zip", "unzip", "download", "upload", "scan", "inspect", "parse", "prepare", "package", "bundle", "close", "capture", "take", "use", "try", "apply", "resize", "crop"]);

/** "Run the full checks" → "Running the full checks": a command's description as what is going on. */
export function going(about: string): string {
  const [first = "", ...rest] = about.trim().split(/\s+/);
  const w = first.toLowerCase();
  let ing = VERBS[w];
  if (!ing && ING.has(w)) ing = `${w.endsWith("e") && !w.endsWith("ee") ? w.slice(0, -1) : w}ing`;
  if (!ing) return about.trim();
  return [`${ing.charAt(0).toUpperCase()}${ing.slice(1)}`, ...rest].join(" ");
}

/**
 * The activity label: the last tool call of a live run, in words ("Running
 * the full checks") and since when, for "Running the full checks · 2 min 22 s". Null when the
 * run's last step isn't a tool call, or Paperclip gave no time.
 */
export function activityOf(steps: readonly Step[]): Activity | null {
  const last = steps.at(-1);
  if (!last || NOT_ACTIVITY.has(last.kind) || !last.at) return null;
  return { label: clip(last.about ? going(last.about) : last.title, 120), since: last.at };
}
