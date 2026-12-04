// The git tool's push (docs/plans/acts.md 3): one exact push the owner saw on its card, from a repo
// Weemuu owns (the commit taken in with importCopy, never git run in the agent's folder), with the
// token in git's one-off config (connections/github.ts withGitAuth).
//
// Every push carries a lease on what the owner saw, and never a "+" refspec: with "+", git forces
// the push whatever the lease says (checked on git 2.54, 4 Dec). So:
//   a new branch       --force-with-lease=<ref>:      GitHub takes it only if the branch still isn't there
//   a fast-forward     --force-with-lease=<ref>:<tip> only if the branch is still at the tip shown
//   a force push       --force-with-lease=<ref>:<tip> the same: nothing the owner didn't see is overwritten
import { withGitAuth } from "../connections/github.ts";
import type { Secret } from "../secret.ts";
import { gitEnv, runGit } from "./copygit.ts";
import { badBranch } from "./handover.ts";

const SHA = /^[0-9a-f]{40}$/;

export type LeasedPush = { ok: true } | { ok: false; code: "moved" | "refused" | "github_down"; detail: string };

export async function leasedPush(o: { repo: string; url: string; token: Secret; commit: string; branch: string; tip: string | null; timeoutMs?: number }): Promise<LeasedPush> {
  if (!SHA.test(o.commit) || (o.tip !== null && !SHA.test(o.tip)) || badBranch(o.branch) || o.url.startsWith("-")) throw new Error("leasedPush: not a commit, tip and branch");
  const ref = `refs/heads/${o.branch}`;
  return withGitAuth(o.token, gitEnv({ GIT_DIR: o.repo }), async (env) => {
    const r = await runGit(["-c", "protocol.https.allow=always", "push", "--porcelain", "--no-follow-tags", `--force-with-lease=${ref}:${o.tip ?? ""}`, o.url, `${o.commit}:${ref}`], { cwd: o.repo, env, timeout: o.timeoutMs ?? 5 * 60_000 });
    const line = r.out.split("\n").find((l) => l.includes(`:${ref}\t`)) ?? "";
    if (r.code === 0 && /^[ *+=]\t/.test(line)) return { ok: true };
    const detail = (line.split("\t")[2] ?? r.err.trim().split("\n").at(-1) ?? "").slice(0, 300);
    if (/stale info/.test(line)) return { ok: false, code: "moved", detail };
    if (line.startsWith("!")) return { ok: false, code: "refused", detail };
    return { ok: false, code: "github_down", detail: detail || "git push failed" };
  });
}
