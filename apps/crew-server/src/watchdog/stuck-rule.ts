// The stuck rule's pure part (watchdog/stuck.ts; owner's yes 26 Nov): when a run last made
// progress, from its steps, its progress lines and its hand-ins. Nothing here reaches Paperclip,
// so the lean watchdog (lean/watchdog.ts) uses it too.
import type { Step } from "../now/steps.ts";

/** A Weemuu's own progress line and when it said it. */
export interface ProgressLine {
  line: string;
  at: string;
}

export const STUCK_AFTER_MS = 45 * 60_000;

const NOT_A_CALL = new Set(["start", "say", "end", "other"]);

/** When the run last made progress, in ms: its start, or the newest progress signal after it. */
export function lastProgressAt(startedAt: string, steps: readonly Step[], lines: readonly ProgressLine[], events: readonly { at: string }[]): number {
  let last = Date.parse(startedAt);
  const bump = (at: string | undefined) => {
    const t = at ? Date.parse(at) : NaN;
    if (!Number.isNaN(t) && t > last) last = t;
  };
  const seen = new Set<string>();
  for (const s of steps) {
    if (s.kind === "commit" || s.kind === "handin" || s.kind === "progress") bump(s.at);
    if (NOT_A_CALL.has(s.kind)) continue;
    const key = `${s.kind}\u0000${s.about ?? s.title}`;
    if (!seen.has(key)) bump(s.at);
    seen.add(key);
  }
  let before: string | null = null;
  for (const p of lines) {
    if (p.line !== before) bump(p.at);
    before = p.line;
  }
  for (const e of events) bump(e.at);
  return last;
}

