// Made of's one next step. Every state of the
// page has one card at the top with one your-turn button: Off → let the team read it; nothing read
// → read the repo; read, but not where it runs → say how it runs; all known → ask for a change.
// Pure: the step and its words. project.ts draws it.
import type { ArchNote, Site } from "./arch-note-view.ts";
import type { Level } from "./access-view.ts";

export type NextStep =
  | { kind: "off"; title: string; body: string; button: string | null }
  | { kind: "read"; title: string; body: string; button: string }
  | { kind: "tell"; title: string; body: string }
  | { kind: "work"; title: string; body: string; button: string };

export interface StepInput {
  name: string;
  access: Level | undefined;
  owner: boolean;
  /** Parts the read found that are still there. */
  parts: number;
  checkedAt: string | null;
  site: Site | null | undefined;
  note: ArchNote | undefined;
  /** Servers linked to the project (Where it runs). */
  servers: number;
  /** Who explains and plans: the view's keeper, else the Tech Lead; null with no one. */
  who: string | null;
}

export function nextStep(s: StepInput): NextStep {
  const who = s.who ?? "the team";
  if (s.access === "off")
    return {
      kind: "off",
      title: `Let the team read ${s.name}`,
      body: `${s.name} is Off, so nobody reads it. At Read, ${who} reads the code and tells you what it is and where it runs. Nothing changes in the repo.`,
      button: s.owner ? "Set it to Read" : null,
    };
  const hosting = s.site?.hosting ?? null;
  if (!s.parts && !hosting && !s.note?.text)
    return {
      kind: "read",
      title: s.checkedAt ? `Read ${s.name} again` : `Read ${s.name}`,
      body: s.checkedAt
        ? `The last read found nothing Weemuu understands. Reading again finds ${s.name}'s parts, its address and the services it uses. It takes about a minute.`
        : `Weemuu reads the code for its parts, its address and the services it uses. It takes about a minute.`,
      button: "Read the repo",
    };
  if (s.owner && !s.note?.text && !s.servers && !hosting?.sure) {
    const guess = hosting ? `Weemuu guesses ${hosting.name}${hosting.domain ? ` at ${hosting.domain}` : ""}${hosting.from.length ? `, from the repo's ${hosting.from.join(" and ")}` : ""}. ` : "The repo doesn't say. ";
    return { kind: "tell", title: `Where does ${s.name} run?`, body: `${guess}Say it in your own words and ${who} explains it back. Every task on ${s.name} will know it.` };
  }
  return { kind: "work", title: `${s.name} is mapped. What would you like changed?`, body: `${s.who ?? "The Tech Lead"} plans it with you. Nothing starts without your yes.`, button: `Ask ${s.who ?? "for a plan"}${s.who ? " for a change" : ""}` };
}

