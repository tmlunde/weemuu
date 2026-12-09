// What a running run is doing now, for Work's faces (the alive Work page, 8 Dec): the kind of its
// latest step (reading, writing code, running the tests, looking at screens, thinking), in a few
// words, and when it began and when the run last said anything. Read from the live trail the
// thread already keeps in memory (chat/live.ts, lean/trail.ts items): no database, no new source.
// Pure, so it is unit-tested. Everything here is the agent's output: redacted and cut short.
import { redact } from "./redact.ts";
import { TESTS } from "./steps.ts";

/** What kind of work a run's latest step is. "run" is a command that is none of the others; "think" is no tool at all. */
export type LiveKind = "read" | "write" | "tests" | "look" | "run" | "think";

/** One trail item as lean/trail.ts builds it (only what this reads). */
export type TrailLike = { t: "say"; text: string } | { t: "step"; id: string; tool: string; arg: string; result: string | null; ok: boolean | null };

export interface LiveActivity {
  /** chat/live.ts's phase: thinking (nothing yet), tool, writing (its words stream now), stopped. */
  phase: "thinking" | "tool" | "writing" | "stopped";
  kind: LiveKind;
  /** The step in words: "Reading src/cache.ts", "Editing src/tiles.ts", "Running the tests". */
  what: string;
  startedAt: string;
  /** When its latest step began (the run's start before any). */
  stepAt: string;
  /** When the run last put anything out (a word, a call, a result). */
  lastAt: string;
  /** The latest step is a call still waiting for its result (a command still running). */
  open: boolean;
  /** The latest test run that finished in this run: how it went, and when Weemuu saw it. */
  test: { outcome: "passed" | "failed"; at: string } | null;
}

/** The See your work kit's command (docs/plans/see-your-work.md): look … */
export const LOOK = /^(?:\S*\/)?look(?:\s|$)/;
/** Test runners through a package manager too ("pnpm vitest cache", "pnpm exec playwright test", "pnpm vt"). */
const RUNNER = /^(?:pnpm|npm|yarn|npx|bunx?)\s+(?:exec\s+|run\s+|dlx\s+)?(?:vitest|jest|mocha|pytest|playwright\s+test|vt|test(?::\S+)?)(?:\s|$)/;
/** Each command of a line ("cd app && pnpm test"). */
const parts = (cmd: string) => cmd.split(/&&|\|\||;/).map((x) => x.trim()).filter(Boolean);
/** A command that runs tests, alone or after a cd. */
export const isTests = (cmd: string) => parts(cmd).some((c) => TESTS.test(c) || RUNNER.test(c));
/** A command that looks at screens with the See your work kit. */
export const isLook = (cmd: string) => parts(cmd).some((c) => LOOK.test(c));

const READS = new Set(["Read", "Glob", "Grep", "WebFetch", "WebSearch", "ssh", "LS"]);
const WRITES = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/** The kind of one call: its tool, and for Bash its command. */
export function kindOf(tool: string, arg: string): LiveKind {
  if (READS.has(tool)) return "read";
  if (WRITES.has(tool)) return "write";
  if (tool === "Bash") {
    const cmd = arg.trim();
    if (isTests(cmd)) return "tests";
    if (isLook(cmd)) return "look";
    return "run";
  }
  return "think";
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const one = (s: string) => redact(s.replace(/\s+/g, " ").trim());
/** A file as the board says it: its last two parts ("src/tiles.ts"), never where Weemuu keeps it. */
export const shortPath = (p: string) => p.split("/").filter(Boolean).slice(-2).join("/");

/** "look --phone /forecast --pass api.x" → ": /forecast, phone". */
function screens(cmd: string): string {
  const look = parts(cmd).find((c) => LOOK.test(c)) ?? "";
  const words = look.split(/\s+/).slice(1);
  const out: string[] = [];
  let phone = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (w === "--pass" || w === "--size" || w === "--out") {
      i++;
      continue;
    }
    if (w.startsWith("/")) out.push(w);
    else if (w === "--phone") phone = true;
  }
  // The screens first, then where they were seen ("/forecast, phone").
  if (phone) out.push("phone");
  return out.length ? `: ${clip(out.join(", "), 60)}` : "";
}

/** A call in the owner's words. `doing`: chat/live.ts's words for it (chat-reply.ts nowWords), for a plain command. */
export function whatOf(tool: string, arg: string, doing: string | null): string {
  const a = one(arg);
  switch (kindOf(tool, arg)) {
    case "read":
      if (tool === "Glob" || tool === "Grep") return clip(`Looking for ${a.split(",")[0]}`, 80);
      if (tool === "ssh") return clip(`Looking at ${a.split(",")[0]}`, 80);
      if (tool === "WebFetch" || tool === "WebSearch") return tool === "WebSearch" ? clip(`Searching the web for ${a}`, 80) : "Reading a web page";
      return clip(`Reading ${shortPath(a) || "a file"}`, 80);
    case "write":
      return clip(`${tool === "Write" ? "Writing" : "Editing"} ${shortPath(a) || "a file"}`, 80);
    case "tests":
      return "Running the tests";
    case "look":
      return `Looking at screens${screens(a)}`;
    case "run": {
      const d = doing ? one(doing) : "";
      return clip(d ? `${d.charAt(0).toUpperCase()}${d.slice(1)}` : `Running ${a}`, 80);
    }
    default:
      return "Thinking";
  }
}

/** The latest finished test run of a trail, by its step id; null when none has finished. */
export function lastTest(items: readonly TrailLike[]): { id: string; outcome: "passed" | "failed" } | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const x = items[i]!;
    if (x.t === "step" && x.tool === "Bash" && isTests(x.arg) && x.ok !== null) return { id: x.id, outcome: x.ok ? "passed" : "failed" };
  }
  return null;
}

/** A live run's activity from its state and trail. */
export function activityOf(o: { phase: LiveActivity["phase"]; doing: string | null; trail: readonly TrailLike[]; startedAt: string; stepAt: string; lastAt: string; test: LiveActivity["test"] }): LiveActivity {
  const last = o.trail.at(-1);
  const base = { phase: o.phase, startedAt: o.startedAt, stepAt: o.stepAt, lastAt: o.lastAt, test: o.test };
  if (!last || last.t === "say") return { ...base, kind: "think", what: "Thinking", open: false };
  return { ...base, kind: kindOf(last.tool, last.arg), what: whatOf(last.tool, last.arg, o.doing), open: last.result === null };
}
