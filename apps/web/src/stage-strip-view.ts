// The record's stage strip (plan "One fixed process", step 3; board WeemuuProcess, section 4), as
// data: each stage with its mark, whether it is the one shown, and the words a screen reader
// hears. Pure, so it is tested; stage-strip.ts draws it.
export type StageMark = "done" | "now" | "you" | "failed" | "later";

export type StripStage = { stage: string; word: string; mark: StageMark };
export type StripItem = {
  stage: string;
  word: string;
  /** ✓ done, ● now, ✕ failed, ○ later; empty while it waits for you (the yellow dot says it). */
  glyph: string;
  you: boolean;
  pressed: boolean;
  /**
   * On a phone only the shown stage keeps its word (at first that is the current one), so eight
   * 44 px stages fit one line at 390 px; the others show only their mark (● is the current one)
   * and keep the word for screen readers. Two words don't fit: "Design" and "Build" with six
   * marks need 387 px of the 374 there are.
   */
  squeeze: boolean;
  /** Said after the word: ", done", ", now", ", waits for you", ", a check failed", ", not yet". */
  state: string;
};

const GLYPH: Record<StageMark, string> = { done: "✓", now: "●", you: "", failed: "✕", later: "○" };
const STATE: Record<StageMark, string> = { done: "done", now: "now", you: "waits for you", failed: "a check failed", later: "not yet" };

export function stripItems(stages: StripStage[], selected: string): StripItem[] {
  return stages.map((s) => ({ stage: s.stage, word: s.word, glyph: GLYPH[s.mark], you: s.mark === "you", pressed: s.stage === selected, squeeze: s.stage !== selected, state: `, ${STATE[s.mark]}` }));
}
