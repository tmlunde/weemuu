// Part 7: a task's hand-in, its push and its merge (lean spec §4.4 "one path to a PR"), with the
// old modules' rules reused as they are (hire/handover.ts, hire/handover-push.ts, process/merge.ts):
//   hand_in    Weemuu takes the commit out of the task's copy into a repo of its own (handIn:
//              never git in the agent's folder; nothing in .github/, no symlinks or submodules),
//              lists its files, and the task goes to review. Then, at Work or Ship (access.ts:
//              any live Weemuu may push), Weemuu pushes it to weemuu/<name>/<ref> with a one-hour
//              GitHub App write token for that one repo (no force, never the default branch) and
//              opens the pull request. The owner's ask is result_to_review (Work: they merge on
//              GitHub, then Done) or ship (Ship: their yes is the merge).
//   close_task the same review with nothing to push.
//   keeper     before the owner's ask, the keeper of what the hand-in touches (a codebase, or a
//              design system through a design file) looks first (lean/keeper-review.ts): pass puts
//              its line on the card, send back returns the task to its author, a failed or slow look
//              says so on the card. Never the author's own, never a gate: the Ship yes is the only one.
//   merge      after the Ship yes only: process/merge.ts's mergeRule (the head is what was handed
//              in, CI passed or the owner said the repo runs none, not a draft), GitHub's merge
//              API at that sha. Then the task is done.
// A push, pull request or merge that fails is kept on the hand-in with its reason in the owner's
// words: an expired install is "reconnect" (Reconnect GitHub), never "GitHub down".
import type { ConnectionView } from "../connections/store.ts";
import type { CiState, PullState } from "../connections/github-app.ts";
import type { Secret } from "../secret.ts";
import { GitHubError } from "../connections/github.ts";
import { handIn as takeIn, type HandInResult } from "../hire/handover.ts";
import { agentSlug, plainOnGitHub, plainTitle, pushBranch as gitPush, weemuuBranch, type PushResult } from "../hire/branch-push.ts";
import { mergeFailure, mergeRule, type MergeCode } from "../process/merge-rule.ts";
import { atLeast, type Level } from "./access.ts";
import type { CheckBy, Checks } from "./checks.ts";
import type { ItemView, LeanItems } from "./items.ts";
import type { CardKeeper, KeeperReview } from "./keeper-review.ts";
import { WorkError, type HandInView, type LeanWork, type TaskView } from "./work.ts";

const SHA = /^[0-9a-f]{40}$/;
const MAX_SHOWN_FILES = 20;
/** A merge that failed for one of these waits, and the merge sweep tries it again (WEEM-1). */
export const RETRY_CODES: MergeCode[] = ["ci_pending", "github_down", "check_needed", "check_running"];

/** The GitHub calls a task's push and merge make (connections/github-app.ts; a fake in tests and click-throughs). */
export interface ShipGitHub {
  /** The GitHub App connection that may write this repo, or null. */
  connectionFor(repo: string): Promise<ConnectionView | null>;
  writeToken(c: ConnectionView, repo: string): Promise<Secret>;
  openPullRequest(c: ConnectionView, pr: { repo: string; head: string; base: string; title: string; body: string }): Promise<{ url: string; number: number; existed: boolean }>;
  pullRequest(c: ConnectionView, repo: string, n: number): Promise<PullState>;
  ci(c: ConnectionView, repo: string, sha: string): Promise<CiState>;
  mergePullRequest(c: ConnectionView, repo: string, n: number, sha: string, title: string): Promise<{ mergeCommit: string }>;
}

export interface ShipDeps {
  work: Pick<LeanWork, "get" | "ofRun" | "setState" | "addHandIn" | "noteHandIn" | "waitingMerges">;
  items: Pick<LeanItems, "raise">;
  /** The repo a hand-in goes to: the one named (one of the task's repos), else the task's own. Throws for a repo it may not use. */
  repoOf: (t: TaskView, repo?: string | null) => Promise<{ repo: string; shared: string; defaultBranch: string | null; noCi: boolean; access?: Level; checkBy?: CheckBy; checkCmd?: string | null } | null>;
  /** Checks on this machine (lean/checks.ts), for a repo checked here; null: none. */
  checks?: Pick<Checks, "start"> | null;
  /** The task's working copy of that repo (its own folder, or the copy beside it), and where Weemuu keeps what it takes in. */
  copyDir: (t: TaskView, repo?: string | null) => string;
  keepDir: (t: TaskView) => string;
  github: ShipGitHub | null;
  /** Where git pushes a repo to (a local bare repo in tests and click-throughs). */
  remoteUrl?: (repo: string) => string;
  takeIn?: (o: { shared: string; copyDir: string; keepDir: string; branch: string; commit: string }) => Promise<HandInResult>;
  pushBranch?: (o: { repo: string; url: string; token: Secret; commit: string; branch: string }) => Promise<PushResult>;
  /** The keeper's look before the owner's ask (lean/keeper-review.ts); null: none. */
  keeperReview?: Pick<KeeperReview, "reviewers" | "begin" | "sweep"> | null;
  now?: () => number;
}

type Failed = NonNullable<HandInView["failed"]>;

const PUSH_WORDS: Record<string, string> = {
  branch_taken: "A branch with that name on GitHub holds other work, so Weemuu didn't push over it.",
  github_down: "GitHub didn't take the push. It may be down; try again in a while.",
};

export function createShip(d: ShipDeps) {
  const now = d.now ?? Date.now;
  const remoteUrl = d.remoteUrl ?? ((r: string) => `https://github.com/${r}.git`);
  const take = d.takeIn ?? takeIn;
  const push = d.pushBranch ?? gitPush;
  const failed = (code: MergeCode | string, reason: string, before: Failed | null | undefined): Failed => ({ code, reason, at: new Date(now()).toISOString(), tries: before?.code === code ? before.tries + 1 : 1 });

  /** What the owner's card shows of a hand-in. */
  const cardOf = (h: HandInView | null, t: TaskView) => ({
    branch: h?.branch ?? null,
    commit: h?.commit ?? null,
    repo: h?.repo ?? null,
    files: (h?.files ?? []).slice(0, MAX_SHOWN_FILES),
    moreFiles: (h?.moreFiles ?? false) || (h?.files.length ?? 0) > MAX_SHOWN_FILES,
    report: h?.report ?? null,
    pushedBranch: h?.pushedBranch ?? null,
    pr: h?.pr ?? null,
    failed: h?.failed ?? null,
    level: t.project?.access ?? null,
  });

  /** Pushes the latest hand-in to its weemuu/ branch and opens the pull request; keeps why not. */
  async function pushOf(t: TaskView, keepRepo: string): Promise<TaskView> {
    const h = t.handIn;
    if (!h?.commit || !h.branch || !h.repo || !t.agent) return t;
    const note = async (set: Parameters<LeanWork["noteHandIn"]>[1], line?: string) => {
      await d.work.noteHandIn(t, set, line);
      return d.work.get(t.ref);
    };
    // The repo's own project says whether it is pushed (a repo the owner gave from another project too).
    const level = (await d.repoOf(t, h.repo).catch(() => null))?.access ?? t.project?.access;
    if (!t.project || !level || !atLeast(level, "work")) return t;
    const conn = d.github ? await d.github.connectionFor(h.repo).catch(() => null) : null;
    if (!d.github || !conn) return note({ failed: failed("no_connection", `No GitHub App connection may write ${h.repo}. Connect GitHub in Connections.`, h.failed) }, `${t.ref}: no GitHub connection for ${h.repo}`);
    const target = weemuuBranch(agentSlug(t.agent.name, t.agent.id), t.ref.toLowerCase());
    if (!target) return note({ failed: failed("bad_branch", "Weemuu can't make a weemuu/ branch name for this task.", h.failed) });
    try {
      const token = await d.github.writeToken(conn, h.repo);
      const pushed = await push({ repo: keepRepo, url: remoteUrl(h.repo), token, commit: h.commit, branch: target });
      if (!pushed.ok) return note({ failed: failed(pushed.code, PUSH_WORDS[pushed.code] ?? pushed.code, h.failed) }, `${t.ref}: the push to ${target} failed (${pushed.code})`);
      const r = await d.repoOf(t, h.repo);
      const pr = await d.github.openPullRequest(conn, {
        repo: h.repo,
        head: target,
        base: r?.defaultBranch ?? "main",
        title: `${t.ref}: ${plainTitle(t.title)}`.slice(0, 200),
        body: [`**Task:** ${t.ref} · ${plainOnGitHub(t.title)}`, "", `**What changed:** ${plainOnGitHub(h.report.changed)}`, "", `**How to check it:** ${plainOnGitHub(h.report.howToCheck)}`, "", ...(h.report.docs ? [`**Design system and docs:** ${plainOnGitHub(h.report.docs)}`, ""] : []), `Handed in by ${plainOnGitHub(t.agent.name)} (commit ${h.commit.slice(0, 7)}). Weemuu pushed this branch; it merges only after the owner's Ship yes.`].join("\n"),
      });
      const after = await note({ pushedBranch: target, pushedCommit: h.commit, pr: { number: pr.number, url: pr.url }, failed: null }, `Weemuu pushed ${t.ref} to ${target} and ${pr.existed ? "found" : "opened"} pull request #${pr.number}`);
      // Checked on this machine: the check starts now, so it is done or under way by the Ship yes.
      if (r?.checkBy === "machine" && r.checkCmd && d.checks) {
        await d.checks.start(t.ref, h.commit, r.checkCmd).catch(() => undefined);
        return d.work.get(t.ref);
      }
      return after;
    } catch (e) {
      const f = mergeFailure(e, conn);
      return note({ failed: failed(f.code, f.reason, h.failed) }, `${t.ref}: GitHub refused the push (${f.code})`);
    }
  }

  /** The owner's ask on a hand-in: Ship's yes at Ship, else a result to review; with the keepers' lines when they looked. */
  async function raiseReview(t: TaskView, caller: { runId: string; agentId: string }, keepers?: CardKeeper[]): Promise<ItemView> {
    const ship = !t.trial && t.project?.access === "ship" && !!t.handIn?.commit;
    return d.items.raise({
      kind: ship ? "ship" : "result_to_review",
      title: `${t.agent?.name ?? "A Weemuu"} handed in ${t.ref}: ${t.title}`.slice(0, 300),
      why: t.handIn?.report.changed ?? "",
      agentId: caller.agentId,
      runId: caller.runId,
      chatId: t.chatId,
      projectId: t.project?.id ?? null,
      taskRef: t.ref,
      payload: { ...cardOf(t.handIn, t), ...(keepers?.length ? { keepers } : {}) },
    });
  }
  /** A keeper's look is done: the owner's ask from the hand-in as it is now. */
  const raiseAfterLook = async (t0: TaskView, caller: { runId: string; agentId: string }, keepers: CardKeeper[]) => raiseReview(await d.work.get(t0.ref), caller, keepers);

  /** What hand_in answers the author; `first`: who looks before the owner. */
  const reviewWords = (t: TaskView, first?: { words: string; many: boolean }) => {
    const head = t.handIn?.pr ? `Handed in. Weemuu pushed it to ${t.handIn.pushedBranch} and opened pull request #${t.handIn.pr.number}.` : t.handIn?.failed ? `Handed in. Weemuu couldn't open the pull request yet (${t.handIn.failed.reason}); the owner sees why.` : "Handed in.";
    if (first) return `${head} ${first.words} and ${first.many ? "look" : "looks"} first, then the owner. End your turn.`;
    return t.handIn?.failed && !t.handIn.pr ? `${head} End your turn.` : `${head} The owner reviews it now: end your turn.`;
  };

  const merging = new Set<string>();
  const api = {
    cardOf,

    /** hand_in: the commit on the run's own task, taken in, pushed at Work or Ship, and one ask. */
    async handIn(caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<{ task: TaskView; item: ItemView | null; message: string }> {
      const branch = typeof body.branch === "string" ? body.branch.trim() : "";
      const commit = typeof body.commit === "string" ? body.commit.trim().toLowerCase() : "";
      const changed = typeof body.changed === "string" ? body.changed.trim() : "";
      const howToCheck = typeof body.howToCheck === "string" ? body.howToCheck.trim() : "";
      // The house rule: what changed in the design system and the docs, or "nothing to change".
      const docs = typeof body.docs === "string" ? body.docs.trim() : "";
      if (!branch || branch.length > 100 || !SHA.test(commit) || !changed || changed.length > 1500 || !howToCheck || howToCheck.length > 1500) throw new WorkError("bad_input", null, "Send {branch, commit, changed, howToCheck, docs}: the full 40-character commit id.");
      if (!docs || docs.length > 300) throw new WorkError("bad_input", "docs", 'Send docs: what you changed in the design system and the docs, in a few words, or "nothing to change".');
      let t = await d.work.ofRun(caller);
      if (t.state !== "doing") throw new WorkError("bad_state", null, `${t.ref} is ${t.state}; hand in while you work on it.`);
      // The repo it hands in: the one named, else its own.
      const named = typeof body.repo === "string" && body.repo.trim() ? body.repo.trim() : null;
      const r = await d.repoOf(t, named).catch((e: Error) => Promise.reject(new WorkError("bad_input", "repo", e.message)));
      if (!r) throw new WorkError("bad_state", null, `${t.ref} has no repo to hand code in to. Use close_task.`);
      const got = await take({ shared: r.shared, copyDir: d.copyDir(t, named ? r.repo : null), keepDir: d.keepDir(t), branch, commit });
      if (!got.ok) throw new WorkError("bad_input", null, got.reason);
      await d.work.addHandIn(t, { agentId: caller.agentId, branch, commit, repo: r.repo, files: got.handIn.files, moreFiles: got.handIn.moreFiles, report: { changed, howToCheck, docs } });
      t = await d.work.setState(t.ref, "review", { actorType: "agent", agentId: caller.agentId, runId: caller.runId }, { from: ["doing"] });
      t = await pushOf(t, got.handIn.repo);
      // The keeper of what it touches looks first; the owner's ask comes after (keeper-review.ts).
      const who = d.keeperReview ? await d.keeperReview.reviewers(t, caller.agentId).catch(() => []) : [];
      if (who.length && d.keeperReview) {
        await d.keeperReview.begin(t, caller, who, raiseAfterLook);
        return { task: t, item: null, message: reviewWords(t, { words: who.map((w) => `${w.keeper.name} keeps ${w.what.join(" and ")}`).join("; "), many: who.length > 1 }) };
      }
      const item = await raiseReview(t, caller);
      return { task: t, item, message: reviewWords(t) };
    },

    /** close_task: nothing to push; the owner reviews what was found or done. */
    async close(caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<{ task: TaskView; item: ItemView; message: string }> {
      const summary = typeof body.summary === "string" ? body.summary.trim() : "";
      const how = typeof body.howToCheck === "string" ? body.howToCheck.trim() : "";
      if (!summary || summary.length > 3000 || how.length > 1500) throw new WorkError("bad_input", null, "Send {summary} and, if you can, {howToCheck}.");
      let t = await d.work.ofRun(caller);
      if (t.state !== "doing") throw new WorkError("bad_state", null, `${t.ref} is ${t.state}.`);
      await d.work.addHandIn(t, { agentId: caller.agentId, branch: null, commit: null, repo: null, files: [], moreFiles: false, report: { changed: summary, howToCheck: how || "Read the summary." } });
      t = await d.work.setState(t.ref, "review", { actorType: "agent", agentId: caller.agentId, runId: caller.runId }, { from: ["doing"] });
      const item = await raiseReview(t, caller);
      return { task: t, item, message: "Done. The owner reviews it now: end your turn." };
    },

    /** A keeper's look a restart left hanging: the owner's ask, "couldn't look" (keeper-review.ts sweep). */
    sweepReviews: async () => (d.keeperReview ? d.keeperReview.sweep(raiseAfterLook) : 0),

    /** Pushes again (the owner's "Try again" after Reconnect, say). */
    async pushAgain(ref: string): Promise<TaskView> {
      const t = await d.work.get(ref);
      if (t.state !== "review" || !t.handIn?.commit) throw new WorkError("bad_state", null, `${t.ref} has nothing waiting to push.`);
      return pushOf(t, d.keepDir(t));
    },

    /**
     * The merges a Ship yes still waits for (CI running, GitHub down), tried again: wire/lean.ts
     * runs it each minute, so "Weemuu merges once it passes" holds (WEEM-1). Answers the tasks it
     * tried and what went wrong with any of them; one task's error doesn't stop the others.
     */
    async sweepMerges(): Promise<{ tried: string[]; errors: string[] }> {
      const tried = await d.work.waitingMerges(RETRY_CODES);
      const errors: string[] = [];
      for (const ref of tried) await api.merge(await d.work.get(ref)).catch((e: unknown) => void errors.push(`${ref}: ${e instanceof Error ? e.message : String(e)}`));
      return { tried, errors };
    },

    /** After the owner's Ship yes: merge the pull request, then the task is done. One at a time per task. */
    async merge(t0: TaskView): Promise<TaskView> {
      if (merging.has(t0.ref)) return d.work.get(t0.ref);
      merging.add(t0.ref);
      try {
        return await mergeOnce(t0);
      } finally {
        merging.delete(t0.ref);
      }
    },
  };

  async function mergeOnce(t0: TaskView): Promise<TaskView> {
    let t = await d.work.get(t0.ref);
    const h = t.handIn;
    if (t.state !== "review" || !h) return t;
    if (!t.project || !atLeast(t.project.access, "ship")) {
      await d.work.noteHandIn(t, { failed: failed("switch_off", `${t.project?.name ?? "The project"} isn't at Ship, so Weemuu doesn't merge. Merge it on GitHub.`, h.failed) });
      return d.work.get(t.ref);
    }
    if (!h.pr || !h.repo || !h.commit) {
      await d.work.noteHandIn(t, { failed: failed("not_pushed", "There is no pull request to merge yet.", h.failed) });
      return d.work.get(t.ref);
    }
    const conn = d.github ? await d.github.connectionFor(h.repo).catch(() => null) : null;
    if (!d.github || !conn) {
      await d.work.noteHandIn(t, { failed: failed("no_connection", `No GitHub App connection may write ${h.repo}. Connect GitHub in Connections.`, h.failed) });
      return d.work.get(t.ref);
    }
    const ref = `${h.repo.split("/")[1]}#${h.pr.number}`;
    try {
      const pr = await d.github.pullRequest(conn, h.repo, h.pr.number);
      const r = await d.repoOf(t, h.repo);
      const checkBy = r?.checkBy ?? "github";
      // A repo checked on this machine doesn't read GitHub's CI: its own check decides.
      const ci =
        checkBy === "machine"
          ? null
          : await d.github.ci(conn, h.repo, pr.head).catch((e: unknown) => {
              if (e instanceof GitHubError && e.code === "no_permission") return null;
              throw e;
            });
      let v = mergeRule({ switchOn: true, noCi: r?.noCi ?? false, checkBy, machine: h.machineCheck, shipYes: true, stuck: false, verified: h.commit, pushed: h.commit, pr, ci, ref, sincePushMs: now() - Date.parse(h.at) });
      if (!v.go && v.code === "check_needed" && r?.checkCmd && d.checks) {
        const started = await d.checks.start(t.ref, h.commit, r.checkCmd);
        v = mergeRule({ switchOn: true, checkBy, machine: started, shipYes: true, stuck: false, verified: h.commit, pushed: h.commit, pr, ci, ref });
      }
      if (v.go) {
        const m = await d.github.mergePullRequest(conn, h.repo, h.pr.number, h.commit, `${t.ref}: ${plainTitle(t.title)} (#${h.pr.number})`);
        await d.work.noteHandIn(t, { merged: { commit: SHA.test(m.mergeCommit) ? m.mergeCommit : null }, failed: null }, `Weemuu merged ${ref} after the owner's Ship yes`);
      } else if (v.code === "merged") {
        await d.work.noteHandIn(t, { merged: { commit: pr.mergeCommit }, failed: null }, `${ref} was merged on GitHub`);
      } else {
        await d.work.noteHandIn(t, { failed: failed(v.code, v.reason, h.failed) }, h.failed?.code === v.code ? undefined : `Weemuu doesn't merge ${ref} yet: ${v.reason}`);
        return d.work.get(t.ref);
      }
      t = await d.work.setState(t.ref, "done", { actorType: "owner" }, { from: ["review"] });
      return t;
    } catch (e) {
      const f = e instanceof GitHubError && e.code === "conflict" ? { code: "head_moved", reason: `GitHub says ${ref}'s head moved since the hand-in. Weemuu merges only what was handed in.` } : e instanceof GitHubError && e.code === "not_mergeable" ? { code: "not_mergeable", reason: `GitHub says ${ref} can't be merged: a conflict with the default branch, or a rule on it. Merge it on GitHub.` } : mergeFailure(e, conn);
      await d.work.noteHandIn(t, { failed: failed(f.code, f.reason, h.failed) }, h.failed?.code === f.code ? undefined : `Weemuu couldn't merge ${ref}: ${f.code}`);
      return d.work.get(t.ref);
    }
  }
  return api;
}

export type Ship = ReturnType<typeof createShip>;
