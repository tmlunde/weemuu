import { describe, expect, it } from "vitest";
import { cardKeeperLine, giveChoices, isCardKeepers, isKeeps, isKeptList, keeperError, keeperLine, keeperPath, keepsValue, keptSaid, letGoKeeps, suggestKeepers, type Keeps } from "./keeps-view.ts";

const NUVI = { id: "n1", name: "Nuvi" };
const DUUNI = { id: "d1", name: "Duuni" };
const KEEPS: Keeps = {
  designSystems: [
    { id: "weemuu-brand", name: "Weemuu", keeper: NUVI },
    { id: "b2", name: "Photon", keeper: null },
  ],
  codebases: [
    { id: "r1", fullName: "ada/weemuu", name: "weemuu", project: { id: "p1", name: "Weemuu app" }, keeper: DUUNI },
    { id: "r2", fullName: "ada/scan", name: "scan", project: { id: "p2", name: "Scan" }, keeper: null },
  ],
};

describe("keeps", () => {
  it("checks the shapes", () => {
    expect(isKeeps(KEEPS)).toBe(true);
    expect(isKeeps({ designSystems: [{ id: "x", name: "X", keeper: "Nuvi" }], codebases: [] })).toBe(false);
    expect(isKeptList([{ kind: "codebase", id: "r1", name: "the weemuu codebase" }])).toBe(true);
    expect(isKeptList([{ kind: "server", id: "r1", name: "x" }])).toBe(false);
    expect(isCardKeepers([{ name: "Duuni", state: "pass", line: "ok" }])).toBe(true);
    expect(isCardKeepers([{ name: "Duuni", state: "looking", line: null }])).toBe(false);
  });

  it("says what a Weemuu keeps in a few words", () => {
    expect(keepsValue([])).toBe("Nothing yet");
    expect(keepsValue([{ kind: "design_system", id: "b", name: "the Weemuu design system" }, { kind: "codebase", id: "r", name: "the weemuu codebase" }])).toBe("Weemuu design system, weemuu");
    expect(keepsValue([1, 2, 3].map((i) => ({ kind: "codebase" as const, id: `r${i}`, name: `the r${i} codebase` })))).toBe("3 things");
  });

  it("offers what it doesn't keep yet, saying who keeps it now, and saves each where it lives", () => {
    expect(giveChoices(KEEPS, "n1")).toEqual([
      { label: "Design systems", options: [{ value: "design_system:b2", text: "Photon design system" }] },
      { label: "Codebases", options: [{ value: "codebase:r1", text: "weemuu · Duuni keeps it" }, { value: "codebase:r2", text: "scan" }] },
    ]);
    expect(giveChoices({ designSystems: [], codebases: [] }, "n1")).toEqual([]);
    expect(keeperPath("design_system:weemuu")).toBe("/api/brands/weemuu/keeper");
    expect(keeperPath("codebase:r1")).toBe("/api/repos/r1/keeper");
    expect(keeperPath("nope")).toBeNull();
  });

  it("suggests New project's keepers from the brand and the first repo", () => {
    expect(suggestKeepers(KEEPS, "weemuu-brand", ["ada/weemuu", "ada/scan"])).toEqual({ designs: "n1", architecture: "d1" });
    expect(suggestKeepers(KEEPS, "b2", ["other/repo"])).toEqual({ designs: null, architecture: null });
    expect(suggestKeepers(null, "b2", [])).toEqual({ designs: null, architecture: null });
  });

  it("words: who keeps it, what a save says, Let go, the card, refusals", () => {
    expect(keeperLine(NUVI)).toBe("Nuvi keeps it");
    expect(keeperLine(null)).toBe("No one keeps it yet");
    expect(keptSaid("the Weemuu design system", NUVI)).toBe("Nuvi keeps the Weemuu design system now. It's logged.");
    expect(keptSaid("the scan codebase", null)).toBe("No one keeps the scan codebase now. It's logged.");
    expect(letGoKeeps("Nuvi", [{ kind: "design_system", id: "b", name: "the Weemuu design system" }])).toBe(" Nuvi keeps the Weemuu design system; no one will after.");
    expect(letGoKeeps("Nuvi", [])).toBe("");
    expect(cardKeeperLine({ name: "Duuni", state: "pass", line: "Fine." })).toBe("Duuni looked: Fine.");
    expect(cardKeeperLine({ name: "Duuni", state: "couldnt", line: null })).toBe("Duuni couldn't look");
    expect(keeperError(409, "Only a Weemuu on the team keeps something.")).toBe("Only a Weemuu on the team keeps something.");
    expect(keeperError(401, null)).toBe("You're signed out. Sign in again.");
    expect(keeperError(500, null)).toBe("Weemuu couldn't save who keeps it. Try again.");
  });
});
