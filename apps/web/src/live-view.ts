// Live replies (plan "Live replies and the Weemuu working signal", 26 Nov): the server's state of
// a reply being written, and the words of the working line. Pure, so it is tested.

export type LivePhase = "thinking" | "tool" | "writing" | "stopped";

/** What the working line shows: a live phase, or idle (nothing live) and done (it finished). */
export type LineState = LivePhase | "idle" | "done";

export interface LiveState {
  seq: number;
  startedAt: string;
  phase: LivePhase;
  text: string;
  earlier: string[];
  doing: string | null;
  steps: number;
  stopped: string | null;
  /** The run's steps so far (lean chats only; run-trail-view.ts checks each). */
  trail?: unknown[];
  /** How its finished sentences are said (moods, weighted words), for sound in chat; chat-sound-view.ts checks it. */
  voice?: unknown[];
}

const PHASES = new Set(["thinking", "tool", "writing", "stopped"]);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** `{ live: … }` from the server: the state, null when nothing is live, undefined when it isn't one. */
export function liveFrom(body: unknown): LiveState | null | undefined {
  if (!isObj(body) || !("live" in body)) return undefined;
  const l = body.live;
  if (l === null) return null;
  if (!isObj(l) || typeof l.seq !== "number" || typeof l.startedAt !== "string" || !PHASES.has(l.phase as string) || typeof l.text !== "string") return undefined;
  if (!Array.isArray(l.earlier) || !l.earlier.every((e) => typeof e === "string") || typeof l.steps !== "number") return undefined;
  return {
    seq: l.seq,
    startedAt: l.startedAt,
    phase: l.phase as LivePhase,
    text: l.text,
    earlier: l.earlier as string[],
    doing: typeof l.doing === "string" ? l.doing : null,
    steps: l.steps,
    stopped: typeof l.stopped === "string" ? l.stopped : null,
    ...(Array.isArray(l.trail) ? { trail: l.trail as unknown[] } : {}),
    ...(Array.isArray(l.voice) ? { voice: l.voice as unknown[] } : {}),
  };
}

/** "8 s", "1 min 12 s", "12 min". */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m >= 10 ? `${m} min` : `${m} min ${s % 60} s`;
}

/** The quiet line a finished reply leaves: "Looked at 4 things · thought for 38 s". */
export function trailText(steps: number, ms: number): string {
  const looked = steps === 1 ? "Looked at one thing" : steps > 1 ? `Looked at ${steps} things` : "";
  return [looked, `thought for ${elapsedText(ms)}`].filter(Boolean).join(" · ").replace(/^thought/, "Thought");
}

/** "Reading deploy/compose.yml" → "reading deploy/compose.yml"; "API check" stays as it is. */
const lowerFirst = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t);

/**
 * The one live line under the last message (review 2, pchat-live): who and what, in words that
 * change: "Duuni is reading api/src/upload.ts", "Duuni is writing". The time follows it.
 */
export function lineWords(phase: LivePhase, doing: string | null, name: string, stopped: string | null = null): string {
  if (phase === "stopped") return stopped ?? `${name} is done`;
  if (phase === "tool") {
    const d = doing ?? "Looking";
    return /^[A-Z][a-z]*ing\b/.test(d) ? `${name} is ${lowerFirst(d)}` : `${name}: ${d}`;
  }
  if (phase === "writing") return `${name} is writing`;
  return `${name} is thinking`;
}

/** The fold under a finished reply: "Looked at 4 things", or null when it looked at nothing. */
export function foldText(steps: number): string | null {
  return steps === 1 ? "Looked at one thing" : steps > 1 ? `Looked at ${steps} things` : null;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * The trail beside the reply being written: its last words go when they are that reply, which
 * shows once, in ink (claude sends the reply's text as a message too, so the trail has it).
 */
export function liveSteps<T extends { t: string; text?: string }>(items: T[], text: string): T[] {
  const now = flat(text);
  const last = items.at(-1);
  if (!now || last?.t !== "say" || typeof last.text !== "string") return items;
  const said = flat(last.text);
  return said.startsWith(now) || now.startsWith(said) ? items.slice(0, -1) : items;
}

/** A run that has stopped draws nothing live: the thread's stored reply or stop line says it, once. */
export const liveShown = (s: LiveState): boolean => s.phase !== "stopped";
