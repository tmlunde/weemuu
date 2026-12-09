// Pushing a weemuu/ branch and the words Weemuu puts on GitHub (kept apart so
// ship.ts and every other caller use the same rules): a branch only under
// weemuu/, never forced, the token in git's one-off config; agent words as plain text.
import { withGitAuth } from "../connections/github.ts";
import type { Secret } from "../secret.ts";
import { gitEnv, runGit } from "./copygit.ts";
import { badBranch } from "./handover.ts";

const SHA = /^[0-9a-f]{40}$/;
const PREFIX = "weemuu/";

/** The agent's part of the branch name: its name in lower case letters, digits and dashes. */
export function agentSlug(name: string | null, agentId: string): string {
  const s = (name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/, "");
  return s || `agent-${agentId.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toLowerCase() || "x"}`;
}

/** weemuu/<agent>/<branch>, or null when that isn't a branch Weemuu may push. */
export function weemuuBranch(slug: string, branch: string): string | null {
  if (badBranch(branch)) return null;
  const full = `${PREFIX}${slug}/${branch}`;
  return full.length <= 160 ? full : null;
}

export type PushResult = { ok: true; already: boolean } | { ok: false; code: "branch_taken" | "github_down" };

/**
 * Pushes `commit` from Weemuu's own repo to a new branch at `url`, with the token in git's
 * one-off config (never in argv or the environment). No force: a branch already there is left
 * alone, and is fine only when it points at this very commit. With `from` (a task's push again
 * after a repair, process/push.ts), a branch at `from`, which Weemuu pushed itself, moves on to
 * `commit` with a plain refspec, so GitHub takes it only as a fast-forward.
 *
 * With `replace` (9 Dec: EGW-4 sent back to be rebuilt on a main that moved): the commit Weemuu
 * itself last pushed to this branch for this same task. A branch still at exactly that commit is
 * moved to the new one even when it isn't a fast-forward, with a lease on that commit, so nothing
 * anyone else pushed is ever overwritten; at any other commit it is still branch_taken.
 */
export async function pushBranch(o: { repo: string; url: string; token: Secret; commit: string; branch: string; from?: string; replace?: string | null; timeoutMs?: number }): Promise<PushResult> {
  if (!SHA.test(o.commit) || !o.branch.startsWith(PREFIX) || o.url.startsWith("-") || (o.from !== undefined && !SHA.test(o.from)) || (o.replace != null && !SHA.test(o.replace))) throw new Error("pushBranch: not a commit and weemuu/ branch");
  const ref = `refs/heads/${o.branch}`;
  const timeout = o.timeoutMs ?? 5 * 60_000;
  return withGitAuth(o.token, gitEnv({ GIT_DIR: o.repo }), async (env) => {
    // SAFE_GIT allows local files only; this one call may reach GitHub over https.
    const git = (args: string[]) => runGit(["-c", "protocol.https.allow=always", ...args], { cwd: o.repo, env, timeout });
    const there = async (): Promise<string | null | undefined> => {
      const ls = await git(["ls-remote", "--refs", o.url, ref]);
      if (ls.code !== 0) return undefined;
      const line = ls.out.split("\n").find((l) => l.endsWith(`\t${ref}`));
      return line ? line.split("\t")[0]! : null;
    };
    const before = await there();
    if (before === undefined) return { ok: false, code: "github_down" };
    const replacing = !!before && !!o.replace && before === o.replace && before !== o.commit;
    if (before && before !== o.from && !replacing) return before === o.commit ? { ok: true, already: true } : { ok: false, code: "branch_taken" };
    // A plain refspec, no "+": git refuses to move a branch someone made in between. Replacing
    // Weemuu's own last push: a lease on exactly that commit, never a bare force.
    const push = await git(["push", "--porcelain", "--no-follow-tags", ...(replacing ? [`--force-with-lease=${ref}:${o.replace}`] : []), o.url, `${o.commit}:${ref}`]);
    if (push.code === 0) return { ok: true, already: false };
    const after = await there();
    if (after === o.commit) return { ok: true, already: true };
    return after ? { ok: false, code: "branch_taken" } : { ok: false, code: "github_down" };
  });
}

/**
 * Agent-written words on GitHub, as plain text (L-9): no @mention that notifies anyone, no
 * link or image, no Markdown. A zero-width space after every @ keeps a mention from resolving;
 * the words go into a code span, so links, images and emphasis show as text.
 */
export function plainOnGitHub(text: string): string {
  const t = text.replace(/[\r\n]+/g, " ").replace(/@/g, "@\u200b").replace(/`/g, "'");
  return `\`${t}\``;
}
/** A title on GitHub (pull request, merge commit): no mention resolves. */
export const plainTitle = (text: string): string => text.replace(/@/g, "@\u200b");

