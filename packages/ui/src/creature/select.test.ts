import { describe, expect, it } from "vitest";
import { Creature, CREATURE_STATE, defFor, DEFS } from "./brain.ts";
import { isSoftwareRenderer } from "./renderer.ts";
import { ATTEND_SMALL_UNDER, frameFor, LIVE_MAX, pickLive, pixelsFor, smallness, spriteKey } from "./select.ts";

const slot = (id: number, size: number, o: { onScreen?: boolean; needs?: boolean; running?: boolean } = {}) => ({ id, size, onScreen: o.onScreen ?? true, needs: o.needs ?? false, running: o.running ?? false });

describe("which faces are live", () => {
  it("only at 48 px or more, only on screen, at most three", () => {
    const live = pickLive([slot(1, 24), slot(2, 48), slot(3, 96, { onScreen: false }), slot(4, 32), slot(5, 88), slot(6, 48), slot(7, 48)], false);
    expect(LIVE_MAX).toBe(3);
    expect([...live].sort()).toEqual([2, 5, 6]);
  });

  it("a face that needs the owner first, then the biggest, then the first on the page", () => {
    expect([...pickLive([slot(1, 96), slot(2, 96), slot(3, 48, { needs: true }), slot(4, 88)], false)]).toEqual([3, 1, 2]);
  });

  it("after the owner's turn, a face at work: Work's floor shows what moves, not who is biggest", () => {
    expect([...pickLive([slot(1, 96), slot(2, 48, { running: true }), slot(3, 48, { needs: true }), slot(4, 48, { running: true }), slot(5, 88)], false)]).toEqual([3, 2, 4]);
  });

  it("none under reduced motion", () => {
    expect(pickLive([slot(1, 96)], true).size).toBe(0);
  });
});

describe("small faces", () => {
  it("a small face that waits for the owner attends longer between waves (under 64 px)", () => {
    expect(ATTEND_SMALL_UNDER).toBe(64);
  });

  it("drop detail and grow their eyes as they shrink, and fill more of their box", () => {
    expect([16, 24, 32, 40, 48, 96].map(smallness)).toEqual([1, 0.7, 0.45, 0.2, 0, 0]);
    expect(frameFor(96)).toEqual([1.08, 1.3, 6, 1]);
    expect(frameFor(16)[0]).toBeCloseTo(1.02);
  });

  it("draw at the screen's density, at most 2×, and share a sprite per look, state and size", () => {
    expect([pixelsFor(24, 1), pixelsFor(24, 2), pixelsFor(24, 3), pixelsFor(24, 0)]).toEqual([24, 48, 48, 24]);
    expect(spriteKey("duuni:#2E4FA3:tuft", "idle", 48)).toBe("duuni:#2E4FA3:tuft|idle|48");
  });
});

describe("the creature", () => {
  it("takes each face's colour and ears, and keeps the cast's own coat", () => {
    expect(defFor({ key: "feeni", colour: "#8E3A86", ears: "long" })).toMatchObject({ id: "feeni", tuft: DEFS.feeni!.tuft, coat: DEFS.feeni!.coat });
    const recoloured = defFor({ key: "duuni", colour: "#4F6B2E", ears: "flop" });
    expect(recoloured.color).toBe("#4F6B2E");
    expect(recoloured.flop).toEqual(DEFS.kooti!.flop);
    expect(recoloured.coat.shade).not.toBe(DEFS.duuni!.coat.shade);
    expect(defFor({ key: "", colour: "#6A4CB0", ears: "nub", seed: "a1" }).tuft).toEqual(DEFS.formi!.tuft);
  });

  it("maps every face state, settles a still pose, and keeps its uniforms finite", () => {
    for (const [state, as] of Object.entries(CREATURE_STATE)) {
      const c = new Creature(DEFS.kooti!, () => 0.5);
      c.setState(as);
      for (let i = 0; i < 30; i++) c.update(1 / 60, i / 60);
      c.staticPose();
      const u = c.uniforms({ small: 0.45 });
      const nums = [...u.body, ...u.pose, ...u.eye, ...u.lid, ...u.mouth, ...u.arm, ...u.g.flat()];
      expect(nums.every(Number.isFinite), state).toBe(true);
    }
    // Asleep: the lids are shut; needs you: the right arm is up.
    const asleep = new Creature(DEFS.duuni!, () => 0.5);
    asleep.setState("asleep");
    asleep.staticPose();
    expect(asleep.uniforms().lid[0]).toBeLessThan(0);
    const needs = new Creature(DEFS.duuni!, () => 0.5);
    needs.setState("needs-you");
    needs.staticPose();
    expect(needs.uniforms().arm[1]).toBeGreaterThan(1);
  });
});

describe("software renderers", () => {
  it("are told apart from a GPU, so faces stay stills there", () => {
    for (const r of ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", "llvmpipe (LLVM 15.0.7, 256 bits)", "Microsoft Basic Render Driver"]) expect(isSoftwareRenderer(r), r).toBe(true);
    for (const r of ["ANGLE Metal Renderer: Apple M6", "ANGLE (NVIDIA GeForce RTX 4070)", "Mali-G78"]) expect(isSoftwareRenderer(r), r).toBe(false);
  });
});
