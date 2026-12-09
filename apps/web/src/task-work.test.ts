import { describe, expect, it } from "vitest";
import { turnsKey } from "./task-work.ts";

describe("turnsKey", () => {
  it("is the same for a read that brings nothing new, so the log isn't redrawn while a reply comes", () => {
    const a = [{ id: "1", text: "Hi", tools: null }, { id: "2", text: "On it", tools: { items: [1, 2] } }];
    expect(turnsKey(a)).toBe(turnsKey(a.map((m) => ({ ...m }))));
    expect(turnsKey(a)).not.toBe(turnsKey([...a, { id: "3", text: "Done", tools: null }]));
    expect(turnsKey(a)).not.toBe(turnsKey([a[0]!, { ...a[1]!, tools: { items: [1, 2, 3] } }]));
  });
});
