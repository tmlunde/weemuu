import { describe, expect, it } from "vitest";
import { ageOf, cardOf, cardsFor, doingOf, dotsOf, groupCards, holderLine, mayDrop, noteOf, phoneTabs, pipelineOf, pipelineSummary, processOf, stripOf, type PipelineTask } from "./pipeline-view.ts";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const task = (o: Partial<PipelineTask>): PipelineTask => ({
  id: o.name ?? "t",
  title: "Fresh look",
  name: "EAR-1",
  project: { id: "p", name: "earnest.io app" },
  agent: "Nuvi",
  agentId: "nuvi",
  goal: "",
  stage: "working",
  doneWhen: [],
  limits: [],
  stuck: null,
  note: null,
  sentBack: false,
  proof: null,
  updatedAt: "2026-12-03T09:00:00Z",
  step: "design",
  path: "full",
  stepAt: "2026-12-03T09:00:00Z",
  running: true,
  ...o,
});

describe("the pipeline", () => {
  it("time in step in short words", () => {
    expect(ageOf("2026-12-03T11:59:40Z", NOW)).toBe("now");
    expect(ageOf("2026-12-03T11:55:00Z", NOW)).toBe("5 min");
    expect(ageOf("2026-12-03T09:00:00Z", NOW)).toBe("3 h");
    expect(ageOf("2026-11-30T12:00:00Z", NOW)).toBe("3 d");
    expect(ageOf(undefined, NOW)).toBe("");
  });

  it("dots: done, now or yours, not yet; a small task skips design and plan", () => {
    expect(dotsOf(task({}))).toEqual(["past", "now", "later", "later", "later", "later"]);
    expect(dotsOf(task({ stage: "review", step: "ship", path: "small" }))).toEqual(["past", "skip", "skip", "past", "past", "you"]);
  });

  it("who has it and what they do; the owner's turn, the line and parts in one note", () => {
    expect(doingOf(task({}))).toBe("Nuvi · designing");
    expect(doingOf(task({ running: false, turnDue: true }))).toBe("Nuvi · next, when free");
    expect(doingOf(task({ stage: "approved", inLine: true, running: false }))).toBe("Nuvi · in line");
    expect(doingOf(task({ stage: "review", step: "ship" }))).toBe("Nuvi handed it in");
    expect(doingOf(task({ agent: null, parts: [{ name: "EAR-1.1", title: "a", step: "verify", done: true, agent: "Feeni" }, { name: "EAR-1.2", title: "b", step: "build", done: false, agent: "Nuvi" }] }))).toBe("Waiting for its parts: 1 of 2 in");
    expect(noteOf(task({ stage: "review", step: "ship" }))).toBe("Your turn: Ship it?");
    expect(noteOf(task({ stage: "review", step: "ship", shipping: true }))).toBe("Shipping: Weemuu merges when the checks pass");
    expect(doingOf(task({ stage: "review", step: "ship", shipping: true }))).toBe("Nuvi handed it in · shipping");
    expect(dotsOf(task({ stage: "review", step: "ship", shipping: true }))).not.toContain("you");
    expect(noteOf(task({ stage: "approved", inLine: true, agent: "Feeni", waitsFor: { name: "PHO-14", handedIn: false } }))).toBe("In line for Feeni, after PHO-14");
    expect(noteOf(task({ name: "EAR-1.1", parent: "EAR-1" }))).toBe("Part of EAR-1");
    expect(noteOf(task({}))).toBeNull();
  });

  it("six columns, the owner's turn first in each; phone tabs with Your turn first", () => {
    const tasks = [
      task({ id: "a", name: "EAR-1", step: "design", stepAt: "2026-12-03T09:00:00Z" }),
      task({ id: "b", name: "EAR-2", step: "ship", stage: "review" }),
      task({ id: "c", name: "PHO-14", step: "build", agent: "Feeni", stepAt: "2026-12-03T11:00:00Z" }),
      task({ id: "d", name: "PHO-15", step: "build", agent: "Feeni", stepAt: "2026-12-03T10:00:00Z" }),
      task({ id: "e", name: "OTH-1", step: "brief", project: { id: "q", name: "Other" } }),
    ];
    const cols = pipelineOf(tasks, NOW);
    expect(cols.map((c) => `${c.word} ${c.cards.map((x) => x.ref).join(",")}`)).toEqual(["Brief OTH-1", "Design EAR-1", "Plan ", "Build PHO-15,PHO-14", "Verify ", "Ship EAR-2"]);
    expect(pipelineOf(tasks, NOW, "q").flatMap((c) => c.cards.map((x) => x.ref))).toEqual(["OTH-1"]);
    expect(phoneTabs(cols).map((t) => `${t.label} ${t.count}`)).toEqual(["Your turn 1", "Brief 1", "Design 1", "Plan 0", "Build 2", "Verify 0", "Ship 1"]);
    expect(cardsFor(cols, "you").map((c) => c.ref)).toEqual(["EAR-2"]);
    expect(cardOf(tasks[1]!, NOW)).toMatchObject({ yours: true, note: "Your turn: Ship it?", age: "3 h" });
    expect(pipelineSummary([...tasks, task({ id: "f", stage: "approved", inLine: true })])).toEqual({ you: "1 waits for you.", rest: "4 are moving, 1 is in line." });
    expect(pipelineSummary([])).toEqual({ you: null, rest: "Nothing is moving." });
  });
});

describe("the record's process", () => {
  const raw = { step: "design", path: "full", stepAt: "2026-12-03T09:00:00Z", inLine: false, parent: null, parts: [], waitsFor: null, cameFrom: "coffee" };
  it("checks the shape", () => {
    expect(processOf(raw)).toMatchObject({ step: "design", cameFrom: "coffee" });
    expect(processOf({ ...raw, step: "nowhere" })).toBeNull();
    expect(processOf(null)).toBeNull();
  });
  it("the strip: the path's steps, now or yours, done when shipped", () => {
    const p = processOf(raw)!;
    expect(stripOf(p, { yours: false, done: false }).map((s) => `${s.word}:${s.mark}`)).toEqual(["Brief:done", "Design:now", "Plan:later", "Build:later", "Verify:later", "Ship:later"]);
    expect(stripOf({ ...p, path: "small", step: "build" }, { yours: true, done: false }).map((s) => `${s.word}:${s.mark}`)).toEqual(["Brief:done", "Build:you", "Verify:later", "Ship:later"]);
    expect(stripOf(p, { yours: false, done: true }).every((s) => s.mark === "done")).toBe(true);
  });
  it("the holder line", () => {
    const p = processOf(raw)!;
    expect(holderLine(p, { agent: "Nuvi", state: "doing", running: true, now: NOW })).toBe("Nuvi has it at Design, 3 h in it, designing. The full path: all six steps.");
    expect(holderLine({ ...p, inLine: true, step: "brief" }, { agent: "Duuni", state: "todo", running: false, now: NOW })).toBe("In line for Duuni, at Brief. The full path: all six steps.");
    expect(holderLine(p, { agent: "Nuvi", state: "done", running: false, now: NOW })).toBe("Shipped. The full path: all six steps.");
  });
});

describe("one card per task", () => {
  const whole = task({ id: "w", name: "EAR-1", step: "build", agent: null, agentId: null, running: false, parts: [1, 2, 3].map((n) => ({ name: `EAR-1.${n}`, title: `Part ${n}`, step: "build" as const, done: false, agent: "Duuni" })) });
  const p1 = task({ id: "p1", name: "EAR-1.1", title: "Rarity data", parent: "EAR-1", step: "build", agent: "Duuni", running: false, asks: 2 });
  const p2 = task({ id: "p2", name: "EAR-1.2", title: "Today screen", parent: "EAR-1", step: "build", agent: "Duuni", stage: "approved", running: false, inLine: true });
  const p3 = task({ id: "p3", name: "EAR-1.3", title: "Wake me", parent: "EAR-1", step: "build", agent: "Duuni", stage: "approved", running: false, inLine: true });
  const other = task({ id: "o", name: "HAR-8", step: "verify", running: true });

  it("a task's parts are rows on its card, not cards; the owner's turn when a part waits for them", () => {
    const cards = groupCards([whole, p1, p2, p3, other], NOW);
    expect(cards.map((c) => c.ref)).toEqual(["EAR-1", "HAR-8"]);
    expect(cards[0]).toMatchObject({ step: "build", yours: true, doing: "3 parts · 2 in line", note: "Your turn: 1 part waits for you" });
    expect(cards[0]!.parts!.map((r) => [r.ref, r.doing, r.note])).toEqual([["EAR-1.1", "Duuni · waiting for you", "Your turn: 2 asks"], ["EAR-1.2", "Duuni · in line", "In line for Duuni"], ["EAR-1.3", "Duuni · in line", "In line for Duuni"]]);
    const cols = pipelineOf([whole, p1, p2, p3, other], NOW);
    expect(cols.find((c) => c.step === "build")!.cards).toHaveLength(1);
    expect(pipelineSummary([whole, p1, p2, p3, other])).toEqual({ you: "1 waits for you.", rest: "2 are moving." });
  });

  it("stands at its earliest open part's step; a part whose task isn't shown keeps its own card", () => {
    const ahead = { ...p1, step: "verify" as const, asks: 0, running: true };
    expect(groupCards([whole, ahead, p2], NOW)[0]).toMatchObject({ step: "build", doing: "3 parts · 1 working · 1 in line" });
    expect(groupCards([p1], NOW).map((c) => c.ref)).toEqual(["EAR-1.1"]);
  });
});

describe("where a dragged card may go", () => {
  it("another step, never Ship; a part or a task with parts only design, build or verify", () => {
    // Whether it is a part comes from its row's parent, never from how its name looks.
    expect(mayDrop(cardOf(task({ step: "brief" }), NOW), "design")).toBe(true);
    expect(mayDrop(cardOf(task({ step: "brief" }), NOW), "brief")).toBe(false);
    expect(mayDrop(cardOf(task({ step: "verify" }), NOW), "ship")).toBe(false);
    const part = cardOf(task({ step: "build", parent: "X-9" }), NOW);
    expect(mayDrop(part, "design")).toBe(true);
    expect(mayDrop(part, "plan")).toBe(false);
    const whole = cardOf(task({ step: "build" }), NOW);
    expect(mayDrop({ ...whole, parts: [part] }, "verify")).toBe(true);
    expect(mayDrop({ ...whole, parts: [part] }, "brief")).toBe(false);
  });
});
