// The merge rule and what a GitHub refusal means (kept apart so ship.ts reads the
// same rule): whether Weemuu may merge, as a table of facts, and
// an expired install as Reconnect GitHub.
import { GitHubError } from "../connections/github.ts";
import type { CiState, PullState } from "../connections/github-app.ts";
import type { ConnectionView } from "../connections/store.ts";
import type { CheckBy, MachineCheck } from "../lean/checks.ts";

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const short = (sha: string | null) => (sha ?? "").slice(0, 7);

export type MergeCode = "merged" | "no_yes" | "stuck" | "switch_off" | "not_verified" | "not_pushed" | "closed" | "head_moved" | "draft" | "ci_unreadable" | "ci_failed" | "ci_pending" | "no_ci" | "check_needed" | "check_running" | "check_failed" | "not_mergeable" | "no_connection" | "read_only_app" | "reconnect" | "github_down";
export type MergeFacts = {
  /** The repo's merge switch (Connections). */
  switchOn: boolean;
  /** The owner said this repo runs no CI (M-1). Off unless set; checkBy "none" says the same. */
  noCi?: boolean;
  /** How the repo is checked (lean/checks.ts): GitHub's CI (default), a command on this machine, or none. */
  checkBy?: CheckBy;
  /** The latest check on this machine of the hand-in, when checkBy is machine. */
  machine?: MachineCheck | null;
  /** The owner's Ship yes is the latest answer of this revision. */
  shipYes: boolean;
  stuck: boolean;
  /** The commit Verify checked, as of the Ship yes. */
  verified: string | null;
  /** The commit Weemuu last pushed. */
  pushed: string | null;
  pr: PullState;
  /** The head's CI; null when it couldn't be read (the install lacks checks and statuses). */
  ci: CiState | null;
  /** "crew-sandbox#52", for the words. */
  ref: string;
  /** How long ago Weemuu pushed the verified commit, or null when unknown (taken as just now). */
  sincePushMs?: number | null;
};

/** How long after a push "no CI" still counts as CI that hasn't shown up yet (M3). */
export const NO_CI_GRACE_MS = 10 * 60_000;
export type MergeVerdict = { go: true; ci: CiState["state"] } | { go: false; code: MergeCode; reason: string };

/**
 * Whether Weemuu may merge, as a table of facts (S8). The first that fails is the reason; only a
 * pull request that every rule lets through is merged.
 */
export function mergeRule(f: MergeFacts): MergeVerdict {
  const no = (code: MergeCode, reason: string): MergeVerdict => ({ go: false, code, reason });
  if (f.pr.merged) return no("merged", `${f.ref} is merged.`);
  if (!f.shipYes) return no("no_yes", "Weemuu merges only after your Ship yes.");
  if (f.stuck) return no("stuck", "The task is stuck, so Weemuu doesn't merge it.");
  if (!f.switchOn) return no("switch_off", `You merge ${f.ref} on GitHub. Weemuu may not merge in ${f.ref.split("#")[0]}: Connections › GitHub.`);
  if (!f.verified) return no("not_verified", "No commit was verified, so there is nothing Weemuu may merge.");
  if (f.pushed !== f.verified) return no("not_pushed", `The commit Verify checked (${short(f.verified)}) isn't on GitHub yet.`);
  if (f.pr.state !== "open") return no("closed", `${f.ref} is closed without a merge. Weemuu doesn't reopen it.`);
  if (f.pr.head !== f.verified) return no("head_moved", `Something was pushed to ${f.ref} since Verify: its head is ${short(f.pr.head)}, Verify checked ${short(f.verified)}. Weemuu merges only what Verify checked.`);
  if (f.pr.draft) return no("draft", `${f.ref} is a draft on GitHub. Mark it ready there, or merge it yourself.`);
  // Checked on this machine (part 3): exactly the verified commit's check decides, not GitHub's CI.
  if (f.checkBy === "machine") {
    const m = f.machine && f.machine.commit === f.verified ? f.machine : null;
    if (!m || m.state === "lost") return no("check_needed", `Weemuu checks ${f.ref} on this machine first.`);
    if (m.state === "running") return no("check_running", `Weemuu is checking ${f.ref} on this machine: ${clip(m.command, 120)}. It merges as soon as the check passes.`);
    if (m.state === "failed") return no("check_failed", `The check on this machine failed for ${f.ref}${m.code === null ? "" : ` (exit ${m.code})`}. Weemuu doesn't merge it.`);
    return { go: true, ci: "passed" };
  }
  if (!f.ci) return no("ci_unreadable", "Weemuu can't read CI: the GitHub app needs “checks: read” and “statuses: read”. Accept its new permissions on GitHub.");
  if (f.ci.state === "failed") return no("ci_failed", `CI fails on ${f.ref}: ${clip(f.ci.failing.join(", "), 200)}. Weemuu doesn't merge it.`);
  if (f.ci.state === "pending") return no("ci_pending", `Waiting for CI on ${f.ref}: ${clip(f.ci.pending.join(", "), 200)}. Weemuu merges as soon as it passes.`);
  // No CI on the commit is a pass only by the owner's word that the repo runs none (M-1).
  const noCi = f.noCi === true || f.checkBy === "none";
  if (f.ci.state === "none" && !noCi) return no("no_ci", `No CI reported on ${f.ref}. Weemuu merges only once CI passes: merge it on GitHub, or set how ${f.ref.split("#")[0]} is checked on its project's page.`);
  if (f.ci.state === "none" && (f.sincePushMs ?? 0) < NO_CI_GRACE_MS) return no("ci_pending", `No CI has shown up on ${f.ref} yet. You said this repo runs no CI; Weemuu still waits 10 minutes after the push in case some does.`);
  return { go: true, ci: f.ci.state };
}

/**
 * What a GitHub refusal at a merge means, in the owner's words. An install GitHub no longer
 * takes ("expired": uninstalled, suspended, its key gone) is Reconnect GitHub, never "GitHub
 * down": waiting doesn't fix it, the owner does (Connections). lean/ship.ts says it the same way.
 */
export function mergeFailure(e: unknown, conn: Pick<ConnectionView, "label" | "config">): { code: MergeCode; reason: string } {
  if (e instanceof GitHubError && e.code === "no_permission") {
    const where = typeof conn.config.manageUrl === "string" ? ` (${conn.config.manageUrl})` : "";
    return { code: "read_only_app", reason: `The GitHub app ${conn.label} may not merge. Accept its new permissions on GitHub${where}.` };
  }
  if (e instanceof GitHubError && e.code === "expired") return { code: "reconnect", reason: `GitHub says the install of ${conn.label} isn't valid any more. Reconnect GitHub in Connections.` };
  return { code: "github_down", reason: "GitHub didn't answer as expected. Weemuu tries again in a while." };
}

