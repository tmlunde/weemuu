// What a Weemuu always knows (H3; the design's Hired board): GET /api/agents/:id/knows, the five
// parts of every run's prompt (crew-server lean/knows.ts), as quiet rows that open on tap. Pure:
// the shape and the rows' words. Shared by the Hired screen (hire.ts) and a Weemuu's page.

export type KnowsId = "who" | "design" | "lessons" | "house" | "honest";
export interface Knows {
  agent: { id: string; name: string };
  parts: { id: KnowsId; title: string; text: string | null }[];
  project: { id: string; name: string } | null;
  /** How many design systems they work under; older servers leave it out. */
  designs?: number;
  lessons: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const IDS: readonly KnowsId[] = ["who", "design", "lessons", "house", "honest"];

export function isKnows(v: unknown): v is Knows {
  if (!isObj(v) || !isObj(v.agent) || typeof v.agent.id !== "string" || typeof v.agent.name !== "string") return false;
  if (!Array.isArray(v.parts) || !v.parts.every((p) => isObj(p) && IDS.includes(p.id as KnowsId) && typeof p.title === "string" && (p.text === null || typeof p.text === "string"))) return false;
  if (!(v.project === null || (isObj(v.project) && typeof v.project.id === "string" && typeof v.project.name === "string"))) return false;
  return typeof v.lessons === "number";
}

export interface KnowsRow {
  id: KnowsId;
  title: string;
  /** A few words at the row's end: "3", "None yet"; null for none. */
  value: string | null;
  /** What opens: the words the run reads, or what to do when there are none. */
  text: string;
  /** Where to go from the open row, when there is somewhere. */
  link: { text: string; href: string } | null;
}

/** The five rows, in the run's order. A design system that's missing says where to add one. */
export function knowsRows(k: Knows): KnowsRow[] {
  return k.parts.map((p) => {
    if (p.id === "design")
      return p.text
        ? { id: p.id, title: p.title, value: (k.designs ?? 0) > 1 ? `${k.designs} design systems` : (k.project?.name ?? null), text: p.text, link: null }
        : { id: p.id, title: p.title, value: "None yet", text: `${k.agent.name} gets it once a project has one. Add one in Design library, at the end of each project group in the sidebar.`, link: null };
    if (p.id === "lessons")
      return p.text
        ? { id: p.id, title: p.title, value: String(k.lessons), text: p.text, link: { text: "All lessons", href: "/lessons.html" } }
        : { id: p.id, title: p.title, value: "None yet", text: "When one Weemuu learns something, everyone keeps it. None yet.", link: null };
    return { id: p.id, title: p.title, value: null, text: p.text ?? "", link: null };
  });
}

/** GET /api/agents/:id/notes (coffee C3, crew-server lean/notes.ts): what a Weemuu keeps about the owner. */
export interface OwnerNote {
  id: string;
  text: string;
  project: { id: string; name: string } | null;
  at: string;
}

export const MAX_NOTES = 20;

export function isNotes(v: unknown): v is { notes: OwnerNote[] } {
  if (typeof v !== "object" || v === null || !Array.isArray((v as { notes?: unknown }).notes)) return false;
  return (v as { notes: unknown[] }).notes.every((n) => {
    if (typeof n !== "object" || n === null) return false;
    const x = n as Record<string, unknown>;
    const p = x.project as Record<string, unknown> | null;
    return typeof x.id === "string" && typeof x.text === "string" && typeof x.at === "string" && (p === null || (typeof p === "object" && typeof p.id === "string" && typeof p.name === "string"));
  });
}

/** Where a note is from: "earnest.io Weather · coffee, 4 Dec", "Everywhere · coffee, 1 Dec". */
export const noteWhere = (n: OwnerNote): string => `${n.project?.name ?? "Everywhere"} · coffee, ${new Date(n.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;

/** The words of the notes' card for this Weemuu. */
export function notesWords(name: string, count: number): { title: string; count: string; lead: string; empty: string; forgotten: string } {
  return {
    title: `What ${name} knows about you`,
    count: `From coffee chats. ${count} of ${MAX_NOTES} notes.`,
    lead: `${name} reads these at the start of their work, as one short part of what they know. Never the chats themselves.`,
    empty: `Nothing yet. What ${name} hears at the coffee machine and finds worth keeping shows here, and you can forget any of it.`,
    forgotten: `Forgotten. ${name} won't bring it up again.`,
  };
}
