// New task on Work (part 7), apart from the DOM: what GET /api/work offers to choose from, and a
// refusal of POST /api/tasks in the owner's words.

export interface Choices {
  projects: { id: string; name: string; access: string }[];
  agents: { id: string; name: string; role: string }[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** The projects and live Weemuus a new task may go to; empty lists when the server sent none. */
export function choicesOf(body: unknown): Choices {
  const c = isObj(body) && isObj(body.choices) ? body.choices : {};
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
  return {
    projects: list(c.projects).flatMap((p) => (typeof p.id === "string" && typeof p.name === "string" ? [{ id: p.id, name: p.name, access: typeof p.access === "string" ? p.access : "read" }] : [])),
    agents: list(c.agents).flatMap((a) => (typeof a.id === "string" && typeof a.name === "string" ? [{ id: a.id, name: a.name, role: typeof a.role === "string" ? a.role : "" }] : [])),
  };
}

/** Why the task wasn't made. */
export function newTaskError(status: number, body: unknown): string {
  const m = isObj(body) && typeof body.message === "string" ? body.message : null;
  if (status === 401) return "Sign in again to make a task.";
  if (status === 0) return "Can't reach crew-server. Is it running?";
  if (status === 400) return isObj(body) && body.field === "title" ? "Give it a title of at most 200 characters." : "Something in the form isn't right. Check it and try again.";
  if (m) return m;
  return `Couldn't make the task (error ${status}). Try again in a moment.`;
}
