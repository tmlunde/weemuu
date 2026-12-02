// A project's access level (lean spec §1 new-project and project; crew-server lean/access.ts):
// Off, Read, Work, Ship, one per project, set by the owner only. The words under the picker are
// the server's own (AccessState.words); these are the same, for the picker before anything is
// saved. Pure, so it is tested; access-picker.ts puts it on the page.

export const LEVELS = ["off", "read", "work", "ship"] as const;
export type Level = (typeof LEVELS)[number];
export const isLevel = (v: unknown): v is Level => (LEVELS as readonly unknown[]).includes(v);

export const LEVEL_NAMES: Record<Level, string> = { off: "Off", read: "Read", work: "Work", ship: "Ship" };

/** The one line of meaning under the picker (lean/access.ts levelWords). */
export const LEVEL_WORDS: Record<Level, string> = {
  off: "Nobody reads it.",
  read: "The team reads the code and answers. Nothing changes.",
  work: "Plans and builds. Weemuu pushes weemuu/ branches and opens pull requests you review and merge.",
  ship: "As Work. After your Ship yes, Weemuu merges once checks pass.",
};

/** A new project starts here unless the owner picks another level. */
export const DEFAULT_LEVEL: Level = "read";

/** GET/PUT /api/projects/:id/access. */
export interface AccessState {
  level: Level;
  at: string | null;
  by: string | null;
  words: string;
}

const isStr = (v: unknown): v is string => typeof v === "string";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function isAccessState(v: unknown): v is AccessState {
  return isObj(v) && isLevel(v.level) && (v.at === null || isStr(v.at)) && (v.by === null || isStr(v.by)) && isStr(v.words);
}

/** Whether going from one level to another takes something away from the team. */
export const lowers = (from: Level, to: Level): boolean => LEVELS.indexOf(to) < LEVELS.indexOf(from);

/** What the owner is asked before lowering a level. */
export function lowerQuestion(name: string, to: Level): { question: string; note: string; yes: string } {
  return { question: `Set ${name} to ${LEVEL_NAMES[to]}?`, note: `Plans under way stop at their next step. ${LEVEL_WORDS[to]}`, yes: `Set it to ${LEVEL_NAMES[to]}` };
}

/** One sentence for a refused change of level. */
export function accessError(status: number, body: unknown): string {
  if (status === 0) return "Weemuu can't reach its server right now. Try again in a moment.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (status === 404) return "Weemuu can't find that project any more.";
  const m = isObj(body) && isStr(body.message) ? body.message.trim() : "";
  return m ? m.slice(0, 300) : "Weemuu couldn't change the level. Try again.";
}
