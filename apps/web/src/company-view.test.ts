import { describe, expect, it } from "vitest";
import { aimOf, aWay, cultureName, cultureSentence, isActs, isCompanyPage, loadError, measuredLine, pairLine, refusal, savedLine, settle, toggle, type Act, type CompanyPage, type StyleWords } from "./company-view.ts";

const style = (id: StyleWords["id"], name: string, near: StyleWords["near"]): StyleWords => ({ id, name, brings: "b", watchFor: "w", will: "x", at: { x: 10, y: 10 }, near });
const WORDS = [style("learning", "Learning", ["purpose", "enjoyment"]), style("purpose", "Purpose", ["learning", "caring"]), style("safety", "Safety", ["order", "authority"])];
const PAGE: CompanyPage = { styles: ["learning"], you: null, words: { styles: WORDS, ways: [{ id: "explorer", name: "Explorer", line: "Asks what if." }], max: 2 } };

describe("company view", () => {
  it("checks the page's shape", () => {
    expect(isCompanyPage(PAGE)).toBe(true);
    expect(isCompanyPage({ ...PAGE, you: "wizard" })).toBe(false);
    expect(isCompanyPage({ ...PAGE, styles: ["chaos"] })).toBe(false);
    expect(isCompanyPage({ ...PAGE, words: { ...PAGE.words, styles: [] } })).toBe(false);
    expect(isCompanyPage(null)).toBe(false);
  });

  it("toggles a style, keeping at most two: a third drops the first picked", () => {
    expect(toggle([], "learning", 2)).toEqual(["learning"]);
    expect(toggle(["learning"], "learning", 2)).toEqual([]);
    expect(toggle(["learning", "purpose"], "safety", 2)).toEqual(["purpose", "safety"]);
  });

  it("says whether the two sit side by side or far apart", () => {
    expect(pairLine([], WORDS)).toMatch(/^Pick one or two/);
    expect(pairLine(["safety"], WORDS)).toBe("Just Safety: simple and clear.");
    expect(pairLine(["learning", "purpose"], WORDS)).toBe("Learning and Purpose sit side by side on the map: they work well together.");
    expect(pairLine(["learning", "safety"], WORDS)).toMatch(/^Learning and Safety sit far apart on the map: they pull in different directions\./);
  });

  it("names the culture and what saving it means", () => {
    expect(cultureName(["learning", "purpose"], WORDS)).toBe("Learning and Purpose");
    expect(cultureName([], WORDS)).toBeNull();
    expect(savedLine(["learning"], WORDS)).toMatch(/^Learning leads now\./);
    expect(savedLine(["learning", "purpose"], WORDS)).toMatch(/^Learning and Purpose lead now\./);
    expect(savedLine([], WORDS)).toMatch(/^No culture is set now/);
    expect(aWay({ id: "explorer", name: "Explorer", line: "" })).toBe("an Explorer");
    expect(aWay({ id: "maker", name: "Maker", line: "" })).toBe("a Maker");
  });

  it("explains refusals and load errors in plain words", () => {
    expect(refusal(401, "the culture")).toMatch(/Sign in/);
    expect(refusal(403, "the culture")).toMatch(/Only the owner/);
    expect(refusal(500, "the culture")).toMatch(/couldn't save the culture/);
    expect(loadError(401).signIn).toBe(true);
    expect(loadError(403).text).toMatch(/Only the owner/);
  });
});

describe("the culture map with faces", () => {
  const at = (id: StyleWords["id"], name: string, x: number, y: number): StyleWords => ({ ...style(id, name, ["purpose", "enjoyment"]), at: { x, y } });
  const MAP = [at("learning", "Learning", 30, 20), at("purpose", "Purpose", 70, 20), at("results", "Results", 17, 61), at("safety", "Safety", 70, 80)];
  const act = (name: string, p: { x: number; y: number } | null, tasks = 4): Act => ({ id: name, name, role: "r", way: null, tasks, at: p, signals: { together: 0.5, planned: 0.75, options: p ? 3 : null } });

  it("checks the acts' shape", () => {
    expect(isActs({ acts: [act("Duuni", { x: 20, y: 60 })] })).toBe(true);
    expect(isActs({ acts: [{ ...act("D", null), way: "wizard" }] })).toBe(false);
    expect(isActs({})).toBe(false);
  });

  it("says where the team acts against what was asked for", () => {
    const close = [act("Duuni", { x: 22, y: 64 }), act("Formi", { x: 30, y: 58 }), act("Kooti", { x: 26, y: 70 })];
    expect(cultureSentence(["learning", "results"], close, MAP)).toEqual({ h1: "Your team acts close together, nearer Results.", sub: "You asked for Learning too." });
    expect(cultureSentence(["results"], close, MAP).sub).toBe("Right where you aimed.");
    expect(cultureSentence(["purpose"], close, MAP).sub).toBe("You asked for Purpose.");
    expect(cultureSentence(["learning"], [act("A", { x: 30, y: 20 }), act("B", { x: 70, y: 80 })], MAP).h1).toMatch(/^Your team is spread out, nearest /);
  });

  it("says so with no styles, or no one placed yet", () => {
    expect(cultureSentence([], [], MAP)).toEqual({ h1: "Pick your culture.", sub: "One or two styles every Weemuu works by." });
    expect(cultureSentence(["learning", "results"], [act("Kooti", null, 2)], MAP)).toEqual({ h1: "Your culture: Learning and Results.", sub: "Faces show here after 3 tasks each." });
  });

  it("aims at the middle of the styles, and keeps faces apart", () => {
    expect(aimOf(["learning", "results"], MAP)).toEqual({ x: 23.5, y: 40.5 });
    expect(aimOf([], MAP)).toEqual({ x: 50, y: 50 });
  });

  it("nudges faces off the labels and off each other, and leaves a clear face on its estimate", () => {
    const map = { w: 400, h: 400 };
    const label = { x: 120, y: 320, w: 90, h: 20 };
    const clear = (p: { x: number; y: number }) => Math.abs(p.x - label.x) >= label.w / 2 + 18 || Math.abs(p.y - label.y) >= label.h / 2 + 18;
    // On a label's name: out by the short side (down or up), barely more than needed.
    const [on] = settle([{ x: 125, y: 322 }], [label], map);
    expect(clear(on!)).toBe(true);
    expect(on!.x).toBe(125);
    expect(Math.abs(on!.y - 322)).toBeLessThan(40);
    // Two on one spot move apart along x, each half the way.
    const [a, b] = settle([{ x: 200, y: 100 }, { x: 200, y: 100 }], [], map);
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(44);
    expect(a!.y).toBe(100);
    // Nothing to clear: exactly where it was.
    expect(settle([{ x: 300, y: 60 }], [label], map)).toEqual([{ x: 300, y: 60 }]);
    // Never past the edge.
    for (const p of settle([{ x: 5, y: 395 }, { x: 5, y: 395 }], [], map)) expect(p.x >= 18 && p.y <= 382).toBe(true);
  });

  it("keeps every face clear of every label and face when many crowd one style", () => {
    const labels = [{ x: 120, y: 320, w: 90, h: 20 }, { x: 280, y: 320, w: 70, h: 20 }];
    const out = settle([{ x: 120, y: 320 }, { x: 122, y: 318 }, { x: 118, y: 324 }, { x: 130, y: 320 }], labels, { w: 400, h: 400 });
    for (const p of out) for (const l of labels) expect(Math.abs(p.x - l.x) >= l.w / 2 + 18 - 0.1 || Math.abs(p.y - l.y) >= l.h / 2 + 18 - 0.1).toBe(true);
    for (let i = 0; i < out.length; i += 1) for (let j = i + 1; j < out.length; j += 1) expect(Math.hypot(out[i]!.x - out[j]!.x, out[i]!.y - out[j]!.y)).toBeGreaterThanOrEqual(35.9);
  });

  it("explains each measure in plain words", () => {
    expect(measuredLine(act("Duuni", { x: 50, y: 70 }))).toBe("Duuni: 4 tasks. Asked another Weemuu in 2, planned in steps in 3, 3 options per design pick.");
    expect(measuredLine(act("Kooti", null, 2))).toBe("Kooti: 2 tasks in four weeks, too few to place.");
  });
});
