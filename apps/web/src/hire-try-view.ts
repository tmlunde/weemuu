// What Try <name> first shows (H4, inside Meet), kept apart from the DOM. The shape is crew-server's
// POST /api/hires/try (lean/hire-try.ts): the brief they got, their answer, and one verdict line.
import { isFallback, type Fallback } from "./hire-meet-view.ts";

export type How = "asked" | "pushed_back" | "flagged" | "missed";
export interface Verdict {
  noticed: boolean;
  how: How;
  line: string;
  /** The small label over the line; null when Weemuu couldn't judge. */
  label: string | null;
}
export interface Tried {
  brief: string;
  answer: string | null;
  verdict: Verdict | null;
  fallback: Fallback | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";
const HOWS: readonly unknown[] = ["asked", "pushed_back", "flagged", "missed"];

export const isVerdict = (v: unknown): v is Verdict => isObj(v) && typeof v.noticed === "boolean" && HOWS.includes(v.how) && isStr(v.line) && (v.label === null || isStr(v.label));
export const isTried = (v: unknown): v is Tried => isObj(v) && isStr(v.brief) && (v.answer === null || isStr(v.answer)) && (v.verdict === null || isVerdict(v.verdict)) && isFallback(v.fallback);

/** The quiet row's words: first time "Try Pikko first", after a try (or a change) "Try again". */
export const tryLabel = (name: string, tried: boolean) => (tried ? "Try again" : `Try ${name.trim() || "them"} first`);

/** What the working state says. */
export const workingText = (name: string) => `${name.trim() || "They"} is on it…`;

/** Why there's no answer: crew-server's own words for the cap, else one calm line. */
export function tryError(status: number, body: unknown): string {
  const b = isObj(body) ? body : {};
  if (status === 429 && isStr(b.message) && b.message.trim()) return b.message;
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (status === 200 && isTried(body) && body.fallback === "signed_out") return "Claude isn't connected, so they couldn't try.";
  return "Weemuu couldn't run the try just now.";
}
