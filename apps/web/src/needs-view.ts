// Needs you over the item table (part 6), apart from the DOM: GET /api/items's shape, the tab an
// ask sits under, and the groups by the thread each ask came from. queue-view.ts keeps the
// words the page already had (tabs, summary, keys, ages).
import { isItem, type Item } from "./item-card-view.ts";
import type { NeedsTab } from "./queue-view.ts";

export interface ItemsBody {
  open: Item[];
  answered: Item[];
}
export const isItemsBody = (v: unknown): v is ItemsBody =>
  typeof v === "object" && v !== null && Array.isArray((v as ItemsBody).open) && (v as ItemsBody).open.every(isItem) && Array.isArray((v as ItemsBody).answered) && (v as ItemsBody).answered.every(isItem);

const TAB: Record<string, NeedsTab> = { plan: "plans", design_pick: "plans", design_plan: "plans", change: "plans", proposal: "plans", hire: "plans", question: "plans", result_to_review: "results", view: "results", comment: "results", access: "perms", always_ask: "perms", stuck: "stuck", budget_warning: "stuck" };
export const itemTab = (kind: string): NeedsTab => TAB[kind] ?? "perms";
export const inItemTab = (items: Item[], tab: NeedsTab) => (tab === "all" ? items : items.filter((i) => itemTab(i.kind) === tab));

export type ItemGroup = { key: string; name: string; items: Item[] };
/** Grouped by the thread each ask came from, in the order of their first ask; asks from no thread last. */
export function itemGroups(items: Item[]): ItemGroup[] {
  const groups = new Map<string, ItemGroup>();
  for (const i of items) {
    const key = i.chatId ?? "none";
    const g = groups.get(key) ?? { key, name: i.chatId ? (i.chatTitle ?? "A conversation") : "Not from a conversation", items: [] };
    g.items.push(i);
    groups.set(key, g);
  }
  const all = [...groups.values()];
  return [...all.filter((g) => g.key !== "none"), ...all.filter((g) => g.key === "none")];
}

/** A row's top line: its task (PHS-41) and kind. */
export const rowTop = (i: Item): string[] => [...(i.taskRef ? [i.taskRef] : []), i.agent?.name ?? "Weemuu"];
