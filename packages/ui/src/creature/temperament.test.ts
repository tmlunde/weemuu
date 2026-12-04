import { describe, expect, it } from "vitest";
import { Creature, DEFS, defFor } from "./brain.ts";
import { GESTURES, GESTURE_SECONDS, pickGesture, seeded, temperamentFor, WAYS, WORK_GESTURES, type Temperament } from "./temperament.ts";

const plain = (o: { key: string; seed: string; way?: (typeof WAYS)[number] | null }): Temperament => temperamentFor({ ...o, energy: 1, calm: 1 });

/** Runs a creature `secs` seconds at 60 fps, calling `each` after every frame. */
function run(c: Creature, secs: number, each?: (t: number) => void, from = 0): number {
  let t = from;
  for (let i = 0; i < secs * 60; i++) {
    t += 1 / 60;
    c.update(1 / 60, t);
    each?.(t);
  }
  return t;
}

describe("temperament", () => {
  it("each way's preset, jittered, stays in sane bounds", () => {
    for (const way of WAYS)
      for (let i = 0; i < 40; i++) {
        const t = plain({ key: "", seed: `a${i}`, way });
        for (const v of [t.energy, t.calm, t.bounce, t.curiosity, t.fidget]) {
          expect(v).toBeGreaterThan(0.3);
          expect(v).toBeLessThan(2);
        }
        expect(Object.values(t.gestures).every((w) => (w ?? 0) > 0)).toBe(true);
      }
  });

  it("the same Weemuu always gets the same temperament, and two makers differ", () => {
    expect(plain({ key: "", seed: "x1", way: "maker" })).toEqual(plain({ key: "", seed: "x1", way: "maker" }));
    expect(plain({ key: "", seed: "x1", way: "maker" })).not.toEqual(plain({ key: "", seed: "x2", way: "maker" }));
  });

  it("a way shows: finishers and skeptics lean in to ask, makers and explorers hop", () => {
    expect(plain({ key: "", seed: "s", way: "finisher" }).needs).toBe("lean");
    expect(plain({ key: "", seed: "s", way: "skeptic" }).needs).toBe("lean");
    expect(plain({ key: "", seed: "s", way: "maker" }).needs).toBe("hop");
    expect(plain({ key: "", seed: "s", way: "maker" }).fidget).toBeGreaterThan(plain({ key: "", seed: "s", way: "finisher" }).fidget);
  });

  it("the cast keep their own energy and calm, and their own side", () => {
    const duuni = temperamentFor({ key: "duuni", seed: "duuni", way: "maker", energy: DEFS.duuni!.energy, calm: DEFS.duuni!.calm });
    expect([duuni.energy, duuni.calm, duuni.side]).toEqual([DEFS.duuni!.energy, DEFS.duuni!.calm, -1]);
    expect(duuni.happy).toBe("cheer");
    expect(temperamentFor({ key: "duuni", seed: "duuni", energy: 0.55, calm: 1.7 }).needs).toBe("lean");
  });

  it("a Weemuu with no way still gets one of the four, from its id", () => {
    const seen = new Set(Array.from({ length: 40 }, (_, i) => plain({ key: "", seed: `n${i}` }).think));
    expect(seen.size).toBe(3);
  });

  it("picks gestures by weight, only from those allowed", () => {
    const t = plain({ key: "", seed: "s", way: "maker" });
    const r = seeded("picks");
    const got = new Set(Array.from({ length: 200 }, () => pickGesture(t, r(), WORK_GESTURES)));
    for (const g of got) expect(WORK_GESTURES).toContain(g);
    expect(pickGesture({ ...t, gestures: {} }, 0.5)).toBeNull();
  });
});

describe("gestures on the creature", () => {
  it("every gesture runs its length and returns to the plain pose", () => {
    for (const g of GESTURES) {
      const c = new Creature(DEFS.weemuu!, () => 0.5, { ...plain({ key: "weemuu", seed: "w" }), fidget: 0.0001 });
      const t = run(c, 2);
      const before = c.uniforms();
      expect(c.gesture(g)).toBe(true);
      let saw = false;
      run(c, GESTURE_SECONDS[g] - 0.05, () => (saw ||= c.gestureNow === g), t);
      expect(saw).toBe(true);
      run(c, 3, undefined, t + GESTURE_SECONDS[g]);
      expect(c.gestureNow).toBeNull();
      const after = c.uniforms();
      // Back at rest: the body, arms and lids where they were (the idle bob moves a little).
      for (const k of ["body", "arm"] as const) after[k].forEach((v, i) => expect(Math.abs(v - before[k][i]!)).toBeLessThan(0.12));
    }
  });

  it("never gestures asleep or while asking for you", () => {
    const c = new Creature(DEFS.feeni!, seeded("z"), { ...plain({ key: "feeni", seed: "f", way: "maker" }), fidget: 50 });
    c.setState("asleep");
    expect(c.gesture("stretch")).toBe(false);
    run(c, 20, () => expect(c.gestureNow).toBeNull());
    c.setState("needs-you");
    expect(c.gesture("yawn")).toBe(false);
    run(c, 20, () => expect(c.gestureNow).toBeNull(), 20);
  });

  it("a fidgety one idles with gestures; the same seed does the same ones", () => {
    const seq = (seed: string) => {
      const c = new Creature(defFor({ key: "", colour: "#3B6E80", ears: "tuft", seed: "a" }), seeded(seed), plain({ key: "", seed: "a", way: "maker" }));
      const out: string[] = [];
      run(c, 60, () => {
        const g = c.gestureNow;
        if (g && out[out.length - 1] !== g) out.push(g);
      });
      return out;
    };
    expect(seq("s1").length).toBeGreaterThan(2);
    expect(seq("s1")).toEqual(seq("s1"));
  });

  it("a face made late in the page's life waits before its first gesture (the clock is the page's)", () => {
    const c = new Creature(DEFS.feeni!, seeded("late"), { ...plain({ key: "feeni", seed: "f", way: "maker" }), fidget: 1 });
    let first: number | null = null;
    run(c, 6, (t) => (first ??= c.gestureNow ? t : null), 120);
    expect(first === null || first - 120 > 1.5).toBe(true);
    c.setState("thinking");
    c.setState("idle");
    let again: number | null = null;
    run(c, 1.5, (t) => (again ??= c.gestureNow ? t : null), 300);
    expect(again).toBeNull();
  });

  it("a still (sprites, PNG stills) is the plain key pose whatever its temperament", () => {
    const pose = (temper?: Temperament) => {
      const c = new Creature(DEFS.duuni!, () => 0.5, temper);
      c.setState("thinking");
      c.staticPose();
      return c.uniforms();
    };
    expect(pose({ ...plain({ key: "", seed: "q", way: "skeptic" }), side: 1, think: "hum", energy: 1.4, calm: 0.6 })).toEqual(pose());
  });

  it("a calm one asks by leaning in, then waves, without leaving the ground", () => {
    const c = new Creature(DEFS.formi!, () => 0.5, plain({ key: "formi", seed: "f" }));
    c.setState("needs-you");
    let lift = 0;
    run(c, 2, () => (lift = Math.max(lift, c.uniforms().pose[0])));
    expect(lift).toBe(0);
    expect(c.uniforms().arm[1]).toBeGreaterThan(1);
  });
});
