import { describe, expect, it } from "vitest";
import type { Item } from "./item-card-view.ts";
import { inItemTab, isItemsBody, itemGroups, itemTab, rowTop } from "./needs-view.ts";

const item = (o: Partial<Item>): Item => ({ id: "i", kind: "access", state: "open", title: "t", why: "", agent: { id: "a", name: "Olli", role: "Ops", face: null }, chatId: null, chatTitle: null, taskRef: null, project: null, payload: {}, answer: null, answeredAt: null, answeredBy: null, createdAt: "2026-12-01T08:00:00Z", ...o });

describe("Needs you over the item table", () => {
  it("a tab per kind: Allow under Permissions, plans and questions under Plans", () => {
    expect([itemTab("access"), itemTab("plan"), itemTab("question"), itemTab("design_pick"), itemTab("comment"), itemTab("stuck"), itemTab("new_kind")]).toEqual(["perms", "plans", "plans", "plans", "results", "stuck", "perms"]);
    expect(inItemTab([item({ id: "a" }), item({ id: "b", kind: "plan" })], "plans").map((i) => i.id)).toEqual(["b"]);
  });

  it("groups by the conversation an ask came from, the ones from none last", () => {
    const g = itemGroups([item({ id: "1" }), item({ id: "2", chatId: "c", chatTitle: "Pool size" }), item({ id: "3", chatId: "c", chatTitle: "Pool size" })]);
    expect(g.map((x) => [x.name, x.items.map((i) => i.id)])).toEqual([["Pool size", ["2", "3"]], ["Not from a conversation", ["1"]]]);
    expect(rowTop(item({ taskRef: "PHS-41" }))).toEqual(["PHS-41", "Olli"]);
  });

  it("checks the body's shape", () => {
    expect(isItemsBody({ open: [item({})], answered: [] })).toBe(true);
    expect(isItemsBody({ items: [] })).toBe(false);
  });
});
