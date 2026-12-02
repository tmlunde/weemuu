// Who keeps what (docs/plans/keepers.md; crew-server lean/keeps.ts): shapes and words for the
// Keeps row on a Weemuu's page, "Who keeps it" on the library and Made of, New project's
// suggestion and the hand-in card's keeper lines. Pure: no DOM. Types mirror crew-server's.

export type KeptKind = "design_system" | "codebase";
export interface Kept {
  kind: KeptKind;
  id: string;
  /** "the Weemuu design system", "the weemuu codebase". */
  name: string;
}
export interface Keeper {
  id: string;
  name: string;
}
export interface Keeps {
  designSystems: { id: string; name: string; keeper: Keeper | null }[];
  codebases: { id: string; fullName: string; name: string; project: { id: string; name: string }; keeper: Keeper | null }[];
}
/** One keeper's look at a hand-in, on its card (crew-server lean/keeper-review.ts CardKeeper). */
export interface CardKeeper {
  name: string;
  state: "pass" | "send_back" | "couldnt";
  line: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
export const isKeeper = (v: unknown): v is Keeper => isObj(v) && str(v.id) && str(v.name);
const keeperOrNull = (v: unknown) => v === null || isKeeper(v);
export const isKept = (v: unknown): v is Kept => isObj(v) && (v.kind === "design_system" || v.kind === "codebase") && str(v.id) && str(v.name);
export const isKeptList = (v: unknown): v is Kept[] => Array.isArray(v) && v.every(isKept);

export function isKeeps(v: unknown): v is Keeps {
  return (
    isObj(v) &&
    Array.isArray(v.designSystems) &&
    v.designSystems.every((d) => isObj(d) && str(d.id) && str(d.name) && keeperOrNull(d.keeper)) &&
    Array.isArray(v.codebases) &&
    v.codebases.every((c) => isObj(c) && str(c.id) && str(c.fullName) && str(c.name) && isObj(c.project) && str(c.project.id) && str(c.project.name) && keeperOrNull(c.keeper))
  );
}

export const isCardKeepers = (v: unknown): v is CardKeeper[] =>
  Array.isArray(v) && v.every((k) => isObj(k) && str(k.name) && (k.state === "pass" || k.state === "send_back" || k.state === "couldnt") && (k.line === null || str(k.line)));

/** "the Weemuu design system" → "Weemuu design system" (a row's few words). */
const bare = (name: string) => name.replace(/^the /, "");

/** The Keeps row's value: what it keeps, in a few words; "Nothing yet". */
export function keepsValue(kept: readonly Kept[]): string {
  if (!kept.length) return "Nothing yet";
  if (kept.length > 2) return `${kept.length} things`;
  return kept.map((k) => bare(k.name).replace(/ codebase$/, "")).join(", ");
}

/** The picker's choices: design systems, then codebases, without what this Weemuu keeps already. */
export function giveChoices(keeps: Keeps, agentId: string): { label: string; options: { value: string; text: string }[] }[] {
  const now = (k: Keeper | null) => (k ? ` · ${k.name} keeps it` : "");
  const groups = [
    { label: "Design systems", options: keeps.designSystems.filter((d) => d.keeper?.id !== agentId).map((d) => ({ value: `design_system:${d.id}`, text: `${d.name} design system${now(d.keeper)}` })) },
    { label: "Codebases", options: keeps.codebases.filter((c) => c.keeper?.id !== agentId).map((c) => ({ value: `codebase:${c.id}`, text: `${c.name}${now(c.keeper)}` })) },
  ];
  return groups.filter((g) => g.options.length);
}

/** Where a choice is saved. */
export function keeperPath(value: string): string | null {
  const m = /^(design_system|codebase):(.+)$/.exec(value);
  if (!m) return null;
  return m[1] === "design_system" ? `/api/brands/${encodeURIComponent(m[2]!)}/keeper` : `/api/repos/${encodeURIComponent(m[2]!)}/keeper`;
}

/** "Nuvi keeps it" / "No one keeps it yet". */
export const keeperLine = (k: Keeper | null) => (k ? `${k.name} keeps it` : "No one keeps it yet");

/** What a save says. */
export function keptSaid(what: string, k: Keeper | null): string {
  return k ? `${k.name} keeps ${what} now. It's logged.` : `No one keeps ${what} now. It's logged.`;
}

/** Let go's question adds what it keeps: no one will after. */
export function letGoKeeps(name: string, kept: readonly Kept[]): string {
  if (!kept.length) return "";
  return ` ${name} keeps ${kept.map((k) => k.name).join(" and ")}; no one will after.`;
}

/**
 * New project's suggestion: designs from the main project's (brand's) design system keeper,
 * architecture from the first picked repo's keeper; null where no one keeps it.
 */
export function suggestKeepers(keeps: Keeps | null, brandId: string | null, repos: readonly string[]): { designs: string | null; architecture: string | null } {
  if (!keeps) return { designs: null, architecture: null };
  const designs = brandId ? (keeps.designSystems.find((d) => d.id === brandId)?.keeper?.id ?? null) : null;
  const first = repos[0]?.toLowerCase();
  const architecture = first ? (keeps.codebases.find((c) => c.fullName.toLowerCase() === first)?.keeper?.id ?? null) : null;
  return { designs, architecture };
}

/** One keeper's look on the hand-in card. */
export function cardKeeperLine(k: CardKeeper): string {
  if (k.state === "pass") return `${k.name} looked: ${k.line ?? ""}`.trim();
  if (k.state === "send_back") return `${k.name} would send it back: ${k.line ?? ""}`.trim();
  return `${k.name} couldn't look`;
}

/** Why a keeper wasn't saved, in the owner's words. */
export function keeperError(status: number, message: string | null): string {
  if (status === 401) return "You're signed out. Sign in again.";
  if (status === 409 && message) return message;
  if (status === 404) return "That isn't here any more. Reload the page.";
  return "Weemuu couldn't save who keeps it. Try again.";
}
