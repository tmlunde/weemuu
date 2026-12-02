// What a Weemuu always knows (H3; the design's Hired board): GET /api/agents/:id/knows, the five
// parts of every run's prompt (crew-server lean/knows.ts), as quiet rows that open on tap. Pure:
// the shape and the rows' words. Shared by the Hired screen (hire.ts) and a Weemuu's page.

export type KnowsId = "who" | "design" | "lessons" | "house" | "honest";
export interface Knows {
  agent: { id: string; name: string };
  parts: { id: KnowsId; title: string; text: string | null }[];
  project: { id: string; name: string } | null;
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
        ? { id: p.id, title: p.title, value: k.project?.name ?? null, text: p.text, link: null }
        : { id: p.id, title: p.title, value: "None yet", text: `${k.agent.name} gets it once a project has one. Add one in Design library, at the end of each project group in the sidebar.`, link: null };
    if (p.id === "lessons")
      return p.text
        ? { id: p.id, title: p.title, value: String(k.lessons), text: p.text, link: { text: "All lessons", href: "/lessons.html" } }
        : { id: p.id, title: p.title, value: "None yet", text: "When one Weemuu learns something, everyone keeps it. None yet.", link: null };
    return { id: p.id, title: p.title, value: null, text: p.text ?? "", link: null };
  });
}
