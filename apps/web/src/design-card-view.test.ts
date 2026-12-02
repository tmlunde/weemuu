import { describe, expect, it } from "vitest";
import { answered, answersBody, designCardFrom, planAsAnswered, rendersLine, sendBlock, sendLabel, sentLine, type CardAnswers } from "./design-card-view.ts";

const base = "/api/work-items/PHO-21/design/r1";
const BODY = {
  name: "PHO-21",
  title: "Upload health per photo kiosk",
  item: { id: "33333333-3333-4333-8333-333333333333", revision: 1 },
  design: {
    revision: 1,
    agentId: "feeni",
    journeys: [{ name: "A post goes quiet", states: ["All sending", "One quiet"] }],
    changes: [
      { n: 1, text: "A health dot per post", answer: null },
      { n: 2, text: "A quiet post comes first", answer: null },
    ],
    files: [
      { n: 1, url: `${base}/file/1`, kind: "page", journey: 1, state: "All sending", renders: ["390-light", "1280-dark", "1280-light", "390-dark"].map((x) => ({ width: Number(x.split("-")[0]), theme: x.split("-")[1], url: `${base}/render/1-${x}.png`, name: `1-${x}.png` })) },
      { n: 2, url: `${base}/file/2`, kind: "picture", journey: 1, state: "One quiet", renders: [] },
    ],
    renderNote: null,
  },
  plan: {
    id: "p1",
    costCapUsd: 10,
    steps: [
      { id: "s1", title: "Health dots", agentId: "duuni", kind: "build", forChange: [1], costUsd: 4 },
      { id: "s2", title: "Quiet first", agentId: "duuni", kind: "build", forChange: [2], costUsd: 3 },
      { id: "s3", title: "Shared route", agentId: "duuni", kind: "build", forChange: [], costUsd: 0 },
      { id: "s4", title: "Verify", agentId: "kooti", kind: "verify", forChange: [], costUsd: 0 },
      { id: "s5", title: "Use", agentId: "feeni", kind: "use", forChange: [], costUsd: 0 },
      { id: "s6", title: "Retro", agentId: "duuni", kind: "retro", forChange: [], costUsd: 0 },
    ],
  },
};
const WHO = { feeni: "Feeni", duuni: "Duuni", kooti: "Kooti" };
const card = designCardFrom(BODY, WHO)!;
const a = (changes: CardAnswers["changes"], plan: CardAnswers["plan"] = null): CardAnswers => ({ changes, plan });

describe("the design-and-plan card", () => {
  it("reads the design, the renders desktop first, the plan and its tail", () => {
    expect(card).toMatchObject({ name: "PHO-21", title: "Upload health per photo kiosk", itemId: BODY.item.id, designer: "Feeni", cap: 10 });
    expect(card.renders.map((r) => r.label)).toEqual(["1280 · light", "1280 · dark", "390 · light", "390 · dark"]);
    expect(card.steps.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    expect(card.tail.map((s) => `${s.title} · ${s.who}`)).toEqual(["Verify · Kooti", "Use · Feeni", "Retro · Duuni"]);
    expect(rendersLine(card)).toBe("Rendered by Weemuu from Feeni's hand-in, not drawn by Feeni · 1 journey · every state");
    expect(rendersLine({ ...card, renderNote: "No render was possible: a Mac." })).toBe("No render was possible: a Mac.");
    expect(designCardFrom({ name: "PHO-21" }, WHO)).toBeNull();
    expect(designCardFrom(null, WHO)).toBeNull();
  });

  it("a No drops only the steps for that change, and the cap moves", () => {
    expect(planAsAnswered(card, a({ 1: "yes", 2: "no" }))).toMatchObject({ cap: 7, steps: [{ id: "s1", dropped: false }, { id: "s2", dropped: true }, { id: "s3", dropped: false }] });
    expect(planAsAnswered(card, a({ 1: "no", 2: "no" })).cap).toBe(3);
    // Unanswered rows drop nothing yet.
    expect(planAsAnswered(card, a({})).cap).toBe(10);
  });

  it("Send stays grey until every row is answered, and says why", () => {
    expect(sendLabel(card)).toBe("Send my 3 answers");
    expect(answered(card, a({ 1: "yes" }))).toEqual({ done: 1, total: 3 });
    expect(sendBlock(card, a({ 1: "yes" }), "")).toBe("1 of 3 answered");
    expect(sendBlock(card, a({ 1: "yes", 2: "no" }), "")).toBe("2 of 3 answered");
    expect(sendBlock(card, a({ 1: "yes", 2: "no" }, "approve"), "")).toBeNull();
    expect(sendBlock(card, a({ 1: "no", 2: "no" }, "approve"), "")).toMatch(/Drop the task instead/);
    expect(sendBlock(card, a({ 1: "yes", 2: "yes" }, "send_back"), " ")).toBe("Say what to change in the plan");
    expect(sendBlock(card, a({ 1: "yes", 2: "yes" }, "send_back"), "Bigger dots")).toBeNull();
    expect(sendBlock({ ...card, itemId: null }, a({ 1: "yes", 2: "yes" }, "approve"), "")).toBe("This card has its answers already.");
  });

  it("sends every answer in the server's shape, and says what it sent", () => {
    expect(answersBody(a({ 1: "yes", 2: "no" }, "approve"), "")).toEqual({ answers: { changes: { "1": "yes", "2": "no" }, plan: "approve" } });
    expect(answersBody(a({ 1: "yes", 2: "no" }, "send_back"), " Bigger ")).toEqual({ answers: { changes: { "1": "yes", "2": "no" }, plan: "send_back" }, note: "Bigger" });
    expect(sentLine(card, a({ 1: "yes", 2: "no" }, "approve"), 7)).toBe("Sent: 1 yes, 1 no, plan approved at $7. PHO-21 moves to Build.");
  });
});
