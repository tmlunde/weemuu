// Lessons (part 8: GET /api/lessons, crew-server lean/lessons.ts): what the page says, kept
// apart from the DOM so it can be tested. A Weemuu's proposed lesson waits as its item (answered
// at POST /api/items/:id/answer); the lessons in use go into every run's system prompt, for one
// project or for every project. Every line here comes from those rows.

export type Answer = "add" | "change" | "not";

export interface ProposedLesson {
  id: string;
  /** The item the owner answers it through. */
  itemId: string;
  /** "Every project", or the project's name. */
  scope: string;
  text: string;
  why: string;
  /** "Proposed by Duuni · PHS-4". */
  by: { name: string | null; task: string | null };
}
export interface LessonRow {
  id: string;
  /** Its place in the list, from 1: the newest first. */
  n: string;
  scope: string;
  text: string;
  /** "By Duuni · 1 Dec", "Yours · 1 Dec". */
  caught: string;
}
export interface LessonsView {
  /** "2 of 25 in use · every Weemuu reads them at the start of each run." */
  lead: string;
  proposed: ProposedLesson[];
  rows: LessonRow[];
  projects: { id: string; name: string }[];
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;
const str = (x: unknown): x is string => typeof x === "string" && x.length > 0;
type Raw = { id: string; text: string; why?: unknown; project?: unknown; by?: unknown; taskRef?: unknown; itemId?: unknown; activatedAt?: unknown; createdAt?: unknown };
const isLesson = (x: unknown): x is Raw => isObj(x) && str(x.id) && str(x.text);
const scopeOf = (l: Raw) => (isObj(l.project) && str(l.project.name) ? l.project.name : "Every project");
const byName = (l: Raw) => (isObj(l.by) && str(l.by.name) ? l.by.name : null);

/** "1 Dec", in the viewer's own zone. */
export const dayText = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The page from GET /api/lessons, or null when it isn't that. */
export function lessonsView(body: unknown): LessonsView | null {
  if (!isObj(body) || !Array.isArray(body.proposed) || !Array.isArray(body.active) || typeof body.max !== "number") return null;
  const active = body.active.filter(isLesson);
  const projects = Array.isArray(body.projects) ? body.projects.filter((p): p is { id: string; name: string } => isObj(p) && str(p.id) && str(p.name)) : [];
  return {
    lead: `${active.length} of ${body.max} in use · every Weemuu reads them at the start of each run.`,
    proposed: body.proposed.filter(isLesson).filter((l) => str(l.itemId)).map((l) => ({
      id: l.id,
      itemId: l.itemId as string,
      scope: scopeOf(l),
      text: l.text,
      why: str(l.why) ? l.why : "",
      by: { name: byName(l), task: str(l.taskRef) ? l.taskRef : null },
    })),
    rows: active.map((l, i) => {
      const when = str(l.activatedAt) ? l.activatedAt : str(l.createdAt) ? l.createdAt : null;
      const who = byName(l);
      return { id: l.id, n: String(i + 1), scope: scopeOf(l), text: l.text, caught: `${who ? `By ${who}` : "Yours"}${when ? ` · ${dayText(when)}` : ""}` };
    }),
    projects,
  };
}

/** The done line after an answer, true to what the server did. */
export function doneLine(a: Answer, l: Pick<ProposedLesson, "scope" | "by">): string {
  if (a === "add") return `Added. Every run ${l.scope === "Every project" ? "" : `in ${l.scope} `}reads it from now on.`;
  if (a === "change") return `Sent back to ${l.by.name ?? "its Weemuu"} with your note.`;
  return "Not a lesson. Nothing changes.";
}

/** What an answer sends to the item's one answer route. */
export function answerBody(a: Answer, note?: string): { choice: "yes" | "no"; note?: string } {
  return a === "add" ? { choice: "yes" } : { choice: "no", ...(a === "change" && note ? { note } : {}) };
}

/** The words of a refusal from the lessons or items routes, or a plain one. */
export function refusal(status: number, body: unknown): string {
  if (isObj(body) && str(body.message)) return body.message;
  if (status === 401) return "You're signed out. Sign in again, then try once more.";
  return "Weemuu couldn't take that just now. Nothing changed; try again in a moment.";
}
