// How a codebase is checked before Weemuu merges it (crew-server lean/checks.ts, part 3): the
// words on the project page, checked shapes, and what the owner's Save says.

export type CheckBy = "github" | "machine" | "none";
export type RepoChecks = { checkBy: CheckBy; checkCmd: string | null };

export const CHECK_CHOICES: { value: CheckBy; text: string }[] = [
  { value: "github", text: "CI on GitHub" },
  { value: "machine", text: "A command on this machine" },
  { value: "none", text: "No checks" },
];

export const isCheckBy = (x: unknown): x is CheckBy => x === "github" || x === "machine" || x === "none";

/** The line under a codebase: how Weemuu knows it may merge. */
export function checksLine(c: RepoChecks): string {
  if (c.checkBy === "machine" && c.checkCmd) return `Checked on this machine: ${c.checkCmd}`;
  if (c.checkBy === "none") return "No checks: Weemuu merges 10 minutes after the push";
  return "Checked by CI on GitHub";
}

/** What Save says. */
export const checksSaid = (name: string, c: RepoChecks): string => (c.checkBy === "machine" ? `Weemuu checks ${name} with ${c.checkCmd} before it merges.` : c.checkBy === "none" ? `${name} has no checks now.` : `Weemuu waits for ${name}'s CI on GitHub before it merges.`);

/** A refused Save, in the owner's words. */
export function checksError(status: number, message: string | null): string {
  if (status === 400) return message ?? "That didn't fit: the command is one line of at most 500 characters.";
  if (status === 403) return "Only the owner sets how a codebase is checked.";
  if (status === 404) return "That codebase isn't in this project any more. Reload the page.";
  return "Weemuu couldn't save that. Try again.";
}

/** The owner's choice as the PUT body, or why not: machine needs a command. */
export function checksBody(by: CheckBy, cmd: string): { body: RepoChecks } | { error: string } {
  const c = cmd.trim();
  if (by !== "machine") return { body: { checkBy: by, checkCmd: null } };
  if (!c) return { error: "Give the command Weemuu runs, for example pnpm test." };
  if (c.length > 500 || /[\r\n]/.test(c)) return { error: "The command is one line of at most 500 characters." };
  return { body: { checkBy: "machine", checkCmd: c } };
}
