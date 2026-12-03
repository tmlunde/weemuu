import { describe, expect, it } from "vitest";
import { ACTORS, CAPTIONS, CUES, cuesBetween, layoutFor, PROMO_SECONDS, STEP_AT, backOut, span } from "./promo-view.ts";

describe("the commercial's timeline", () => {
  it("every cue is inside the film and names someone in it", () => {
    const ids = new Set(ACTORS.map((a) => a.id));
    for (const c of CUES) {
      expect(c.at).toBeGreaterThanOrEqual(0);
      expect(c.at).toBeLessThanOrEqual(PROMO_SECONDS);
      expect(c.who === "all" || ids.has(c.who)).toBe(true);
      expect(c.state ?? c.gesture).toBeTruthy();
    }
    for (const c of CAPTIONS) expect(c.to).toBeGreaterThan(c.from);
    expect([...STEP_AT]).toEqual([...STEP_AT].sort((a, b) => a - b));
  });

  it("each cue fires exactly once however the frames fall", () => {
    for (const fps of [24, 30, 60]) {
      const fired: number[] = [];
      let last = -1;
      for (let i = 0; i <= PROMO_SECONDS * fps; i++) {
        const t = i / fps;
        fired.push(...cuesBetween(last, t).map((c) => CUES.indexOf(c)));
        last = t;
      }
      expect(fired.sort((a, b) => a - b)).toEqual(CUES.map((_, i) => i));
    }
  });

  it("a gesture never lands while that face sleeps or asks", () => {
    const stateAt = (who: string, t: number) => CUES.filter((c) => c.who === who && c.state && c.at <= t).at(-1)?.state ?? "idle";
    for (const c of CUES.filter((x) => x.gesture)) expect(["asleep", "needs"]).not.toContain(stateAt(c.who, c.at));
  });

  it("the row of five fits upright and wide, faces big enough to be live", () => {
    for (const [w, h] of [[1080, 1920], [1920, 1080]] as const) {
      const l = layoutFor(w, h);
      expect(l.face).toBeGreaterThanOrEqual(48);
      expect(l.slotX[0]! - l.face / 2).toBeGreaterThan(0);
      expect(l.slotX[4]! + l.face / 2).toBeLessThan(w);
      expect(l.slotX[2]).toBeCloseTo(w / 2, 0);
      expect(l.captionY).toBeLessThan(l.rowY);
      expect(l.chipsY).toBeGreaterThan(l.rowY);
    }
  });

  it("eases start at 0 and end at 1", () => {
    expect(span(1, 2, 3)).toBe(0);
    expect(span(4, 2, 3)).toBe(1);
    expect(backOut(0)).toBe(0);
    expect(backOut(1)).toBeCloseTo(1);
  });
});
