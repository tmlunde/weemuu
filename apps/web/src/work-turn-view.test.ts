import { describe, expect, it } from "vitest";
import type { Item } from "./item-card-view.ts";
import { sameAsks, turnHeading, turnOrder, turnTarget } from "./work-turn-view.ts";

const ID = "11111111-2222-4333-8444-555555555555";
const ask = (id: string, createdAt: string, state = "waiting") => ({ id, createdAt, state }) as unknown as Item;

describe("Your turn on Work (simple-nav)", () => {
  it("opens the ask an address names: #<id>, and Needs you's old #all/<id> and #plans/<id>", () => {
    expect(turnTarget(`#${ID}`)).toBe(ID);
    expect(turnTarget(`#all/${ID}`)).toBe(ID);
    expect(turnTarget(`#plans/${ID.toUpperCase()}`)).toBe(ID);
    expect(turnTarget("#active")).toBeNull();
    expect(turnTarget("#pipeline")).toBeNull();
    expect(turnTarget(`#other/${ID}`)).toBeNull();
    expect(turnTarget("")).toBeNull();
  });

  it("puts the ask that waited longest first, and says how many", () => {
    const list = [ask("b", "2026-12-16T10:00:00Z"), ask("a", "2026-12-15T10:00:00Z"), ask("c", "2026-12-16T11:00:00Z")];
    expect(turnOrder(list).map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(list.map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(turnHeading(3)).toBe("Your turn · 3");
  });

  it("tells a new read from the same one by id and state", () => {
    const a = [ask("a", "x")];
    expect(sameAsks(a, [ask("a", "y")])).toBe(true);
    expect(sameAsks(a, [ask("a", "x", "answered")])).toBe(false);
    expect(sameAsks(a, [])).toBe(false);
  });
});
