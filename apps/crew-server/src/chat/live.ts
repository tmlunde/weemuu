// Live replies (plan "Live replies and the Weemuu working signal", 26 Nov): while a Weemuu
// writes, the words it has written so far, held in memory per chat and sent to the page as
// they come, the way Claude, ChatGPT and Gemini show a reply.
//
// Only the model's own text is shown: claude's text deltas (--include-partial-messages). Tool
// input, thinking and tool results never are. Text is cleaned, redacted and capped like the
// stored reply, and never written to the database: the stored reply replaces it when the run
// ends. Text written before a tool call ("Let me check compose.yml") moves to `earlier`, since
// claude's final result keeps only the last text.
import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http-core.ts";
import { redact } from "../now/redact.ts";
import { heldBack } from "../lean/agent-words.ts";
import { spoken, type SpokenSentence } from "@workforce/shared/spoken";
import { jsonLine } from "../runs/stream.ts";
import { activityOf, lastTest, type LiveActivity, type TrailLike } from "../now/live-activity.ts";

export type LivePhase = "thinking" | "tool" | "writing" | "stopped";

export interface LiveState {
  seq: number;
  startedAt: string;
  phase: LivePhase;
  /** What it is writing now. */
  text: string;
  /** What it wrote before each tool call, oldest first. */
  earlier: string[];
  /** The tool it is on, in Weemuu's words ("Reading deploy/compose.yml"); null when none. */
  doing: string | null;
  /** How many tool steps so far, for the trail ("read 4 files"). */
  steps: number;
  /** Why it stopped, when it was cut off; the text stays for 2 minutes. */
  stopped: string | null;
  /** The run's steps so far, as the lean chats' trail (lean/trail.ts); left out by the old chats. */
  trail?: unknown[];
  /** How the finished sentences of `text` are said (their moods and weighted words), for sound in chat. */
  voice?: SpokenSentence[];
}

export const LIVE_TEXT_MAX = 4000;
export const EARLIER_MAX = 8;
export const EARLIER_TEXT_MAX = 1000;
export const LISTENERS_PER_CHAT = 5;
export const LISTENERS_MAX = 20;
const STOPPED_KEEP_MS = 2 * 60_000;

export type LiveEvent = { kind: "text"; text: string } | { kind: "tool" } | { kind: "message_start" } | null;

/** One stdout line of claude, as far as live text cares: a text delta, a tool starting, or nothing. */
export function liveOf(line: string): LiveEvent {
  if (!line.includes('"stream_event"')) return null;
  let m: { type?: string; event?: { type?: string; delta?: { type?: string; text?: unknown }; content_block?: { type?: string } } };
  try {
    m = JSON.parse(line);
  } catch {
    return null;
  }
  const e = m?.type === "stream_event" ? m.event : undefined;
  if (!e) return null;
  if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && typeof e.delta.text === "string") return { kind: "text", text: e.delta.text };
  if (e.type === "content_block_start" && e.content_block?.type === "tool_use") return { kind: "tool" };
  if (e.type === "message_start") return { kind: "message_start" };
  return null;
}

/** Lines claude writes that only live text needs: kept out of the run's stdout (its 4 MB cap). */
export const isDeltaLine = (line: string) => line.includes('"stream_event"') && jsonLine(line)?.type === "stream_event";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const tidy = (s: string) => redact(s.replaceAll("\u0000", ""));

type Listener = (s: LiveState) => void;

export function createLive(o: { now?: () => Date; secrets?: () => string[] } = {}) {
  const now = o.now ?? (() => new Date());
  const states = new Map<string, LiveState>();
  const listeners = new Map<string, Set<Listener>>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Work's clocks per reply (never sent with the reply itself): the latest step's start, the last output, the latest test run. */
  const marks = new Map<string, { stepAt: string; lastAt: string; last: string; test: { id: string; outcome: "passed" | "failed"; at: string } | null }>();
  const touch = (key: string) => {
    const m = marks.get(key);
    if (m) m.lastAt = now().toISOString();
  };
  let total = 0;

  const emit = (key: string) => {
    const s = states.get(key);
    if (!s) return;
    s.seq++;
    for (const l of listeners.get(key) ?? []) l(s);
  };
  // Weemuu's instructions to the Weemuu never show as its words, even half written (agent-words.ts).
  // The tags saying how it is said (spoken.ts) come out too, a half-written one held back.
  const words = (t: string) => {
    const known = o.secrets?.() ?? [];
    return spoken(heldBack(known.length ? redact(t.replaceAll("\u0000", ""), known) : tidy(t)), { live: true });
  };
  const clean = (t: string) => words(t).text;
  const view = (s: LiveState): LiveState => {
    const w = words(s.text);
    return { ...s, text: w.text, ...(w.sentences.length ? { voice: w.sentences } : {}), earlier: [...s.earlier], ...(s.trail ? { trail: structuredClone(s.trail) } : {}) };
  };

  return {
    /** A reply starts: thinking, nothing written yet. Clears what a cut-off reply left. */
    begin(key: string): void {
      clearTimeout(timers.get(key));
      timers.delete(key);
      const at = now().toISOString();
      states.set(key, { seq: 0, startedAt: at, phase: "thinking", text: "", earlier: [], doing: null, steps: 0, stopped: null });
      marks.set(key, { stepAt: at, lastAt: at, last: "", test: null });
      emit(key);
    },

    /** One line of claude's stdout. */
    line(key: string, raw: string): void {
      const s = states.get(key);
      if (!s || s.phase === "stopped") return;
      const e = liveOf(raw);
      if (!e) return;
      if (e.kind === "text") {
        if (s.text.length >= LIVE_TEXT_MAX) return;
        s.text = clip(s.text + e.text, LIVE_TEXT_MAX);
        s.phase = "writing";
        s.doing = null;
      } else if (e.kind === "tool") {
        const said = s.text.trim();
        if (said) s.earlier = [...s.earlier, clip(clean(said), EARLIER_TEXT_MAX)].slice(-EARLIER_MAX);
        s.text = "";
        s.phase = "tool";
        s.steps++;
      } else return;
      touch(key);
      emit(key);
    },

    /** What the Weemuu is doing, in Weemuu's words (activityOf). */
    doing(key: string, text: string): void {
      const s = states.get(key);
      if (!s || s.phase === "stopped") return;
      s.doing = clip(text, 200);
      s.phase = "tool";
      touch(key);
      emit(key);
    },

    /** The run's steps so far (lean/trail.ts items, already redacted and cut short). */
    trail(key: string, items: readonly unknown[]): void {
      const s = states.get(key);
      if (!s || s.phase === "stopped") return;
      s.trail = [...items];
      const m = marks.get(key);
      if (m) {
        const at = now().toISOString();
        // A new item is a new step; a result coming in is output, not a new step. (The trail keeps
        // its newest 60, so a step is told by its last item, not by how many there are.)
        const last = items.at(-1) as TrailLike | undefined;
        const id = !last ? "" : last.t === "step" ? `step:${last.id}` : `say:${items.length}:${last.text.slice(0, 80)}`;
        if (id !== m.last) m.stepAt = at;
        m.last = id;
        m.lastAt = at;
        const t = lastTest(items as TrailLike[]);
        if (t && t.id !== m.test?.id) m.test = { ...t, at };
      }
      emit(key);
    },

    /** The reply is stored: the live text goes. Cut off: it stays 2 minutes, marked. */
    end(key: string, stopped: string | null = null): void {
      const s = states.get(key);
      if (!s) return;
      marks.delete(key);
      if (!stopped) {
        states.delete(key);
        for (const l of listeners.get(key) ?? []) l({ ...s, seq: s.seq + 1, phase: "stopped", stopped: null, text: "", earlier: [] });
        return;
      }
      s.phase = "stopped";
      s.stopped = stopped;
      s.doing = null;
      emit(key);
      timers.set(
        key,
        setTimeout(() => {
          states.delete(key);
          timers.delete(key);
        }, STOPPED_KEEP_MS),
      );
    },

    /** The state as the page sees it: cleaned and redacted; null when nothing is live. */
    get(key: string): LiveState | null {
      const s = states.get(key);
      return s ? view(s) : null;
    },

    /** What a reply in flight is doing now, for Work (GET /api/work): its latest step's kind and clocks; null when none is. */
    activity(key: string): LiveActivity | null {
      const s = states.get(key);
      const m = marks.get(key);
      if (!s || !m || s.phase === "stopped") return null;
      return activityOf({ phase: s.phase, doing: s.doing, trail: (s.trail ?? []) as TrailLike[], startedAt: s.startedAt, stepAt: m.stepAt, lastAt: m.lastAt, test: m.test ? { outcome: m.test.outcome, at: m.test.at } : null });
    },

    /** Calls `fn` on every change; null when there are too many listeners already. */
    subscribe(key: string, fn: Listener): (() => void) | null {
      const set = listeners.get(key) ?? new Set<Listener>();
      if (set.size >= LISTENERS_PER_CHAT || total >= LISTENERS_MAX) return null;
      const wrapped: Listener = (s) => fn(view(s));
      set.add(wrapped);
      listeners.set(key, set);
      total++;
      let gone = false;
      return () => {
        if (gone) return;
        gone = true;
        set.delete(wrapped);
        total--;
        if (!set.size) listeners.delete(key);
      };
    },
  };
}

export type Live = ReturnType<typeof createLive>;

/**
 * A reply as it is written, for GET …/live (the old chats and lean/chat-routes.ts alike). With
 * Accept: text/event-stream, a stream: the state now, then each change at most every 100 ms, a
 * ping every 15 s, unbuffered through a proxy. Otherwise the state now as JSON ({ live: null }
 * when nothing is live), for a page that can't hold a stream.
 */
export function serveLive(req: IncomingMessage, res: ServerResponse, live: Pick<Live, "get" | "subscribe">, key: string): void {
  if (!(req.headers.accept ?? "").includes("text/event-stream")) return sendJson(res, 200, { live: live.get(key) });
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: LiveState | null = null;
  const send = (s: LiveState | null) => res.write(`id: ${s?.seq ?? 0}\ndata: ${JSON.stringify({ live: s })}\n\n`);
  const off = live.subscribe(key, (s) => {
    pending = s;
    timer ??= setTimeout(() => {
      timer = null;
      send(pending);
    }, 100);
  });
  if (!off) return sendJson(res, 429, { error: "too_many_listeners" });
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no", connection: "keep-alive" });
  send(live.get(key));
  const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
  req.on("close", () => {
    off();
    clearInterval(ping);
    if (timer) clearTimeout(timer);
  });
}
