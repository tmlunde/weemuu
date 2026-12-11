// Reads claude -p's stream-json output, a line at a time: the session, the model and, from the
// `result` message, how it ended, the cost and the tokens. A run without a result (killed,
// crashed) has no known cost: budgets count it at the agent's average (lean spec, Risks).
// Pure; the runner feeds it stdout as it comes.

export interface RunOutcome {
  sawResult: boolean;
  isError: boolean;
  /** The result message's subtype ("success", "error_max_turns", …). */
  subtype: string | null;
  costUsd: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  sessionId: string | null;
  model: string | null;
  /** The result's text, capped: where claude says it is signed out. */
  resultText: string;
  /** Stdout lines that weren't JSON, last few KB: claude prints some refusals plainly. */
  plain: string;
  /**
   * A turn's result is the latest thing claude said: a result with turns in it, and no work since
   * (runner step 6 ends a claude that stays alive after it). A resumed session repeats its last
   * result first, with num_turns 0, before the new turn's work: that one doesn't count.
   */
  turnEnded: boolean;
}

const MAX_TEXT = 4000;

/**
 * One stdout line as a stream-json message, or null. Read its `.type`: never check the text's
 * shape (what the line starts with), since Claude Code may order the keys any way (2.1.333
 * puts `type` in the middle of the result).
 */
export function jsonLine(raw: string): (Record<string, unknown> & { type?: unknown }) | null {
  if (!raw.trim()) return null;
  try {
    const m = JSON.parse(raw) as unknown;
    return m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v: unknown, n = 200): string | null => (typeof v === "string" && v ? v.slice(0, n) : null);

export class StreamReader {
  readonly out: RunOutcome = { sawResult: false, isError: true, subtype: null, costUsd: null, tokensIn: null, tokensOut: null, sessionId: null, model: null, resultText: "", plain: "", turnEnded: false };
  private rest = "";

  /** A chunk of stdout, possibly split mid-line. */
  push(chunk: string): void {
    const lines = (this.rest + chunk).split("\n");
    this.rest = lines.pop() ?? "";
    for (const l of lines) this.line(l);
  }

  /** The end of stdout: a last line without a newline. */
  end(): RunOutcome {
    if (this.rest) this.line(this.rest);
    this.rest = "";
    return this.out;
  }

  private line(line: string): void {
    if (!line.trim()) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(line) as Record<string, unknown>;
    } catch {
      this.out.plain = `${this.out.plain}${line.slice(0, MAX_TEXT)}\n`.slice(-MAX_TEXT);
      return;
    }
    if (!m || typeof m !== "object") return;
    const o = this.out;
    if (m.type === "system" && m.subtype === "init") {
      o.sessionId = str(m.session_id) ?? o.sessionId;
      o.model = str(m.model, 100) ?? o.model;
    } else if (m.type === "assistant" || m.type === "user" || m.type === "stream_event") {
      o.turnEnded = false;
    }
    if (m.type === "result") {
      o.turnEnded = (num(m.num_turns) ?? 1) > 0;
      o.sawResult = true;
      o.subtype = str(m.subtype, 100);
      o.isError = m.is_error === true || m.subtype !== "success";
      o.costUsd = num(m.total_cost_usd);
      o.sessionId = str(m.session_id) ?? o.sessionId;
      o.resultText = typeof m.result === "string" ? m.result.slice(0, MAX_TEXT) : "";
      const u = m.usage && typeof m.usage === "object" ? (m.usage as Record<string, unknown>) : {};
      const input = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].map(num);
      o.tokensIn = input.every((n) => n === null) ? null : input.reduce<number>((a, n) => a + (n ?? 0), 0);
      o.tokensOut = num(u.output_tokens);
    }
  }
}

/** Whole stdout at once. */
export function readStream(stdout: string): RunOutcome {
  const r = new StreamReader();
  r.push(stdout);
  return r.end();
}

/**
 * Claude refused the run for its sign-in. Only where claude itself speaks (the result's text,
 * plain lines, stderr), never the agent's own messages, which may quote such words; and only
 * for a run that failed.
 */
export function signedOut(o: RunOutcome, stderr: string, exitCode: number | null, pattern: RegExp): boolean {
  if (o.sawResult && !o.isError && exitCode === 0) return false;
  return pattern.test(o.resultText) || pattern.test(o.plain) || pattern.test(stderr);
}
