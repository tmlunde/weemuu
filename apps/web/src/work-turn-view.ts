// Your turn, Work's first section (docs/plans/simple-nav.md), apart from the DOM: which ask an
// address names, the order the asks come in, and the section's words. Needs you's asks are these.
import type { Item } from "./item-card-view.ts";

/** The ask an address names: Work's #<id>, or Needs you's old #all/<id> and #plans/<id> (they redirect here keeping the hash). */
export function turnTarget(hash: string): string | null {
  const m = /^#(?:(?:all|plans|results|perms|stuck)\/)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(hash);
  return m ? m[1]!.toLowerCase() : null;
}

/** Oldest first: the ask that has waited longest is answered first. */
export const turnOrder = (items: readonly Item[]): Item[] => [...items].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));

/** The section's heading: "Your turn · 3". */
export const turnHeading = (n: number): string => `Your turn · ${n}`;

/** Whether two reads of the asks differ, by id and state (the poll redraws only then). */
export const sameAsks = (a: readonly Item[], b: readonly Item[]): boolean => a.map((i) => `${i.id}:${i.state}`).join() === b.map((i) => `${i.id}:${i.state}`).join();
