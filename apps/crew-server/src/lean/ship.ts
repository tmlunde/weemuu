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
import { mainHint } from "../hire/main-bundle.ts";
import { gitIn } from "../hire/copygit.ts";
import { STACK_DOC, stackRule } from "../spaces/stack-doc.ts";
import { shipState, type ShipState } from "./ship-state.ts";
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
  /**
   * After the merge, before done: a task with a site gets its live check (lean/gate.ts liveCheck),
   * and stays open until its Tester says it went live. True when it took the task over.
   */
  afterMerge?: ((t: TaskView) => Promise<boolean>) | null;
  work: Pick<LeanWork, "get" | "ofRun" | "setState" | "setStep" | "addHandIn" | "noteHandIn" | "waitingMerges" | "atReview" | "handInTurnsOver" | "leaveOut"> & Partial<Pick<LeanWork, "lastPushed">>;
  items: Pick<LeanItems, "raise"> & Partial<Pick<LeanItems, "openWith" | "openOfKind" | "lastCard" | "coverOpen" | "openNoCi" | "coverTask">>;
  /** The repo a hand-in goes to: the one named (one of the task's repos), else the task's own. Throws for a repo it may not use. */
  repoOf: (t: TaskView, repo?: string | null) => Promise<{ repo: string; shared: string; defaultBranch: string | null; noCi: boolean; access?: Level; checkBy?: CheckBy; checkCmd?: string | null; project?: { id: string; name: string } } | null>;
  /** Checks on this machine (lean/checks.ts), for a repo checked here; null: none. */
  checks?: Pick<Checks, "start"> | null;
  /** The task's working copy of that repo (its own folder, or the copy beside it), and where Weemuu keeps what it takes in. */
  copyDir: (t: TaskView, repo?: string | null) => string;
  /** Where Weemuu keeps a repo's handed-in commits for the task (the task's own repo: the task's keep repo). */
  keepDir: (t: TaskView, repo?: string | null) => string;
  /**
   * Where a repo's handed-in commits are read from (push again, the suggested check): its own keep
   * repo, else the task's, where hand-ins before per-repo keep repos (rc.72) still are.
   */
  keptAt?: (t: TaskView, repo?: string | null) => string;
  /**
   * The repos the task changed in its copies that aren't handed in yet (Ship ships them all, 9 Dec:
   * EAR-1 handed in its backend alone, and the app its parts built stayed in its folder).
   */
  pending?: (t: TaskView) => Promise<{ repo: string; why: string; commit?: string }[]>;
  /** The holder's last words in the task's thread: why it left work out (lean/chats.ts). */
  lastWords?: (t: TaskView) => Promise<string | null>;
  /** The owner's answer on how a repo with no CI is checked (lean/checks.ts setRepo, by name). */
  setChecks?: (repo: string, v: { checkBy: CheckBy; checkCmd: string | null }) => Promise<void>;
  github: ShipGitHub | null;
  /** Where git pushes a repo to (a local bare repo in tests and click-throughs). */
  remoteUrl?: (repo: string) => string;
  takeIn?: (o: { shared: string; copyDir: string; keepDir: string; branch: string; commit: string; mainHint?: string }) => Promise<HandInResult>;
  /** A file of the taken-in commit, or null when it has none (the stack page's rule; git show in Weemuu's own repo). */
  fileAt?: (repo: string, commit: string, path: string) => Promise<string | null>;
  pushBranch?: (o: { repo: string; url: string; token: Secret; commit: string; branch: string; replace?: string | null }) => Promise<PushResult>;
  /** The keeper's look before the owner's ask (lean/keeper-review.ts); null: none. */
  keeperReview?: Pick<KeeperReview, "reviewers" | "begin" | "sweep"> | null;
  /** AWS Amplify (lean/amplify.ts): the merged tasks whose build it follows, and a failed build's one card. */
  hosting?: { following(): Promise<string[]>; failedCard(t: TaskView): Promise<unknown> } | null;
  now?: () => number;
}

type Failed = NonNullable<HandInView["failed"]>;

const PUSH_WORDS: Record<string, string> = {
  branch_taken: "A branch with that name on GitHub holds other work, so Weemuu didn't push over it.",
  github_down: "GitHub didn't take the push. It may be down; try again in a while.",
};

export function createShip(d: ShipDeps) {
  const now = d.now ?? Date.now;
  const fileAt =
    d.fileAt ??
    (async (repo: string, commit: string, path: string) => {
      const r = await gitIn(repo, ["show", `${commit}:${path}`]);
      return r.code === 0 ? r.out : null;
    });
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
  async function pushOf(t: TaskView, keepRepo: string, h: HandInView | null = t.handIn): Promise<TaskView> {
    if (!h?.commit || !h.branch || !h.repo || !t.agent) return t;
    const note = async (set: Parameters<LeanWork["noteHandIn"]>[1], line?: string) => {
      await d.work.noteHandIn(t, set, line, h.id);
      return d.work.get(t.ref);
    };
    // The repo's own project says whether it is pushed (a repo the owner gave from another project too).
    const level = (await d.repoOf(t, h.repo).catch(() => null))?.access ?? t.project?.access;
    if (!t.project || !level || !atLeast(level, "work")) return note({ failed: failed("switch_off", `${h.repo}'s project isn't at Work or Ship, so Weemuu doesn't push it. Raise it on the project's page, then Push again.`, h.failed) }, `${t.ref}: ${h.repo} isn't pushed, its project is below Work`);
    const conn = d.github ? await d.github.connectionFor(h.repo).catch(() => null) : null;
    if (!d.github || !conn) return note({ failed: failed("no_connection", `No GitHub App connection may write ${h.repo}. Connect GitHub in Connections.`, h.failed) }, `${t.ref}: no GitHub connection for ${h.repo}`);
    const target = weemuuBranch(agentSlug(t.agent.name, t.agent.id), t.ref.toLowerCase());
    if (!target) return note({ failed: failed("bad_branch", "Weemuu can't make a weemuu/ branch name for this task.", h.failed) });
    try {
      const token = await d.github.writeToken(conn, h.repo);
      // A task handed in again (sent back, rebuilt on today's main) replaces only its own last push.
      const replace = (await d.work.lastPushed?.(t, h.repo, target).catch(() => null)) ?? null;
      const pushed = await push({ repo: keepRepo, url: remoteUrl(h.repo), token, commit: h.commit, branch: target, replace });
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

  /**
   * Work a task changed and never handed in (9 Dec: EAR-1 sat at Ship with its backend alone, the
   * app on a branch in its folder): it goes back to the holder of Ship, whose turn hands in the
   * rest; the Ship card comes once all is in. False when nothing is left.
   */
  async function sendBackForRest(t: TaskView): Promise<boolean> {
    if (t.trial || t.parent || !d.pending || (t.state !== "review" && t.state !== "doing")) return false;
    const left = await d.pending(t).catch(() => []);
    if (!left.length) return false;
    const list = left.map((x) => `${x.repo} (${x.why})`).join("; ");
    if (t.state === "review") await d.work.setState(t.ref, "doing", { actorType: "system" }, { from: ["review"] });
    await d.work.setStep(t.ref, "ship", { actorType: "system" }, { agentId: t.agent?.id ?? null, note: `Not handed in yet, so it can't ship: ${list}. Hand in each with hand_in and its repo.`, due: true });
    return true;
  }

  const short = (repo: string | null) => (repo ? (repo.split("/").at(-1) ?? repo) : "the code");

  /** When the latest of its code was handed in: a card or a yes from before it is about older work. */
  const latestAt = (t: TaskView): string => [t.handIn, ...t.others].reduce((m, h) => (h && h.at > m ? h.at : m), "");

  /** Whether the owner's Ship yes came after the latest hand-in. */
  async function shipYesSince(t: TaskView): Promise<boolean> {
    const c = d.items.lastCard ? await d.items.lastCard(t.ref, { kinds: ["ship"] }) : null;
    return !!c && c.state === "yes" && c.choice !== null && c.createdAt >= latestAt(t);
  }

  /** The task's hand-ins with code that Ship merges: other repos' first, then the latest. */
  const codeHandIns = (t: TaskView): HandInView[] => [...t.others, ...(t.handIn?.commit && !t.handIn.mergedAt ? [t.handIn] : [])];

  /** A hand-in Weemuu couldn't push: one card (while open) with why, and Push again. */
  async function pushFailedCard(t: TaskView, caller: { runId: string | null; agentId: string | null }, hs: HandInView[]): Promise<ItemView> {
    const why = hs.map((h) => `${h.repo}: ${h.failed?.reason ?? "it wasn't pushed"}`).join(" ");
    // The card holds its own fix: a project below Work is raised by the owner's answer itself
    // (items.ts levelOption, logged and undoable, never the lead's); a lost connection links to it.
    const low = hs.find((h) => h.failed?.code === "switch_off" && h.repo);
    const proj = low ? (await d.repoOf(t, low.repo).catch(() => null))?.project : undefined;
    const connect = hs.some((h) => ["reconnect", "no_connection", "no_permission"].includes(h.failed?.code ?? ""));
    const options = proj ? [`Set ${proj.name} to Work and push`, "Leave it for now"] : ["Push again", "Leave it for now"];
    const extra = proj
      ? { level: { projectId: proj.id, option: 0, to: "work" }, link: { label: `Open ${proj.name}`, href: `/project.html?id=${proj.id}` } }
      : connect
        ? { link: { label: "Open Connections", href: "/connections.html" } }
        : {};
    return d.items.raise({
      kind: "question",
      title: `Weemuu couldn't push ${t.ref} yet, so it isn't ready to ship`.slice(0, 300),
      why: why.slice(0, 2000),
      agentId: caller.agentId,
      runId: caller.runId,
      chatId: t.chatId,
      projectId: t.project?.id ?? null,
      taskRef: t.ref,
      payload: { options, recommended: 0, pushFailed: true, repos: hs.map((h) => h.repo), ...extra },
    });
  }

  /** The owner's ask on a hand-in: Ship's yes at Ship, else a result to review; with the keepers' lines when they looked. */
  async function raiseReview(t: TaskView, caller: { runId: string | null; agentId: string | null }, keepers?: CardKeeper[]): Promise<ItemView> {
    const ship = !t.trial && t.project?.access === "ship" && !!t.handIn?.commit;
    // A Ship card is a yes to merge what is pushed: with a repo not pushed, the owner hears why instead.
    const unpushed = ship ? codeHandIns(t).filter((h) => !h.pr) : [];
    if (unpushed.length) return pushFailedCard(t, caller, unpushed);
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
      const got = await take({ shared: r.shared, copyDir: d.copyDir(t, named ? r.repo : null), keepDir: d.keepDir(t, r.repo), branch, commit, mainHint: mainHint(r.defaultBranch ?? "main") });
      if (!got.ok) throw new WorkError("bad_input", null, got.reason);
      // What runs, where and how it gets there stays on the repo's stack page (spaces/stack-doc.ts).
      if (!t.trial) {
        const page = await fileAt(got.handIn.repo, commit, STACK_DOC);
        const why = stackRule(got.handIn.files.map((f) => f.path), page);
        if (why) throw new WorkError("bad_input", "docs", why);
      }
      await d.work.addHandIn(t, { agentId: caller.agentId, branch, commit, repo: r.repo, files: got.handIn.files, moreFiles: got.handIn.moreFiles, report: { changed, howToCheck, docs } });
      t = await pushOf(await d.work.get(t.ref), got.handIn.repo);
      // Every repo the task changed is handed in before the owner's ask: Ship ships them all.
      const left = d.pending ? await d.pending(t).catch(() => []) : [];
      if (left.length) {
        const pushed = t.handIn?.pr ? ` Weemuu pushed it and opened pull request #${t.handIn.pr.number}.` : "";
        return { task: t, item: null, message: `Handed in ${r.repo}.${pushed} Hand in the rest too, each with hand_in and its repo: ${left.map((x) => `${x.repo} (${x.why})`).join("; ")}. The owner's Ship ships them together.` };
      }
      t = await d.work.setState(t.ref, "review", { actorType: "agent", agentId: caller.agentId, runId: caller.runId }, { from: ["doing"] });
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
      let t = await d.work.get(ref);
      if (t.state !== "review" || !t.handIn?.commit) throw new WorkError("bad_state", null, `${t.ref} has nothing waiting to push.`);
      if (await sendBackForRest(t)) return d.work.get(t.ref);
      for (const h of codeHandIns(t).filter((x) => !x.pr)) t = await pushOf(t, (d.keptAt ?? d.keepDir)(t, h.repo), h);
      // All pushed now, and no review card is open: the owner's ask comes now.
      if (codeHandIns(t).every((h) => h.pr) && !(await d.items.openOfKind?.(t.ref, ["ship", "result_to_review"]))) await raiseReview(t, { runId: null, agentId: t.agent?.id ?? null });
      return t;
    },

    /**
     * The owner's answer on a card Ship raised: Push again (then the Ship card, once all is pushed),
     * or how a repo with no CI is checked (then the merge goes on). True when it was one of those.
     */
    async onAnswer(item: ItemView): Promise<boolean> {
      const choice = typeof item.answer?.choice === "string" ? item.answer.choice : "";
      if (item.payload.pushFailed === true) {
        // Push again, or the level raised in the answer itself, then the push.
        if ((choice !== "Push again" && !(choice.startsWith("Set ") && choice.endsWith(" to Work and push"))) || !item.taskRef) return true;
        await api.pushAgain(item.taskRef);
        return true;
      }
      if (item.payload.shipBlocked === true) {
        if (!item.taskRef) return true;
        if (choice === "Try again") await api.merge(await d.work.get(item.taskRef));
        // As the Ship card's Send back (gate.ts onAnswer no): back to build, with what blocked it.
        if (choice.startsWith("Send back")) {
          const t = await d.work.get(item.taskRef);
          if (t.state !== "review") return true;
          const why = typeof item.payload.why === "string" ? item.payload.why : item.title;
          const branch = (await d.repoOf(t, typeof item.payload.repo === "string" ? item.payload.repo : null).catch(() => null))?.defaultBranch ?? "main";
          const note = `Sent back: it can't ship. ${why} ${mainHint(branch)}, rebase your own commits onto origin/${branch} (only this task's; leave out work that is already on ${branch}), fix the conflicts so both changes still work, check it, commit, and hand it in again. Weemuu replaces the pull request's branch with it.`.slice(0, 4000);
          await d.work.setState(t.ref, "doing", { actorType: "owner" }, { from: ["review"], note });
          if (t.step !== "build") await d.work.setStep(t.ref, "build", { actorType: "owner" }, { note });
        }
        return true;
      }
      if (typeof item.payload.finishTask === "string") {
        // finish_task's card: only the owner's Mark it done closes the task unmerged.
        if (choice !== "Mark it done" || !item.taskRef || item.answeredBy !== "owner") return true;
        await api.finish(item.taskRef, { actorType: "owner" }, { unmerged: true });
        return true;
      }
      if (typeof item.payload.noCi === "string") {
        if (!item.taskRef || !d.setChecks || choice === "Leave it for now" || !choice) return true;
        const cmd = typeof item.payload.cmd === "string" ? item.payload.cmd : null;
        const repo = item.payload.noCi;
        await d.setChecks(repo, choice.startsWith("Check it on this machine") && cmd ? { checkBy: "machine", checkCmd: cmd } : { checkBy: "none", checkCmd: null });
        await api.merge(await d.work.get(item.taskRef));
        // The answer is the repo's: the other tasks that asked the same about it go on too.
        for (const ref of await d.work.atReview()) {
          if (ref === item.taskRef || !(await d.items.openNoCi?.(ref, repo))) continue;
          await d.items.coverOpen?.(ref, "noCi", `answered for ${repo} in ${item.taskRef}`);
          await api.merge(await d.work.get(ref)).catch(() => undefined);
        }
        return true;
      }
      return false;
    },

    /**
     * The merges a Ship yes still waits for (CI running, GitHub down), tried again: wire/lean.ts
     * runs it each minute, so "Weemuu merges once it passes" holds (WEEM-1). Answers the tasks it
     * tried and what went wrong with any of them; one task's error doesn't stop the others.
     */
    /** Tasks waiting at Ship with work in their folders not handed in: back to the holder's turn (a minute's timer). */
    async sweepUnhanded(): Promise<string[]> {
      const sent: string[] = [];
      for (const ref of await d.work.atReview()) if (await sendBackForRest(await d.work.get(ref)).catch(() => false)) sent.push(ref);
      return sent;
    },

    /**
     * A "hand in the rest" turn that is over with work still in the folders: the holder judged it
     * isn't this task's (EGW-3 on 9 Dec: the app work it started from was EAR-1's). It is noted as
     * left out with the holder's words, never asked for again, and the owner gets the Ship card.
     */
    async sweepLeft(): Promise<string[]> {
      const back: string[] = [];
      for (const ref of await d.work.handInTurnsOver(new Date(now()))) {
        try {
          const t = await d.work.get(ref);
          const left = d.pending ? await d.pending(t) : [];
          const words = left.length && d.lastWords ? ((await d.lastWords(t).catch(() => null)) ?? "") : "";
          const why = `${t.agent?.name ?? "Its holder"} left it out: ${words.replace(/\s+/g, " ").slice(0, 600) || "no words"}`;
          if (left.length) await d.work.leaveOut(ref, left.filter((l) => l.commit).map((l) => ({ repo: l.repo, commit: l.commit!, why })));
          const r = await d.work.setState(ref, "review", { actorType: "system" }, { from: ["doing"] });
          if (!(await d.items.openOfKind?.(ref, ["ship", "result_to_review"]))) await raiseReview(r, { runId: null, agentId: t.agent?.id ?? null });
          back.push(ref);
        } catch {
          // Tried again next minute.
        }
      }
      return back;
    },

    /** The Ship state of a task (ship-state.ts), with whether the owner's Ship yes came after its latest hand-in. */
    async stateOf(t: TaskView): Promise<ShipState | null> {
      return shipState(t, { shipYes: await shipYesSince(t) });
    },

    /**
     * Every whole task waiting at Ship has the one card its state needs, and no stale one (9 Dec:
     * Work said "waits for your Ship yes" with no card anywhere). Ready: the Ship card. Blocked:
     * why and what fixes it, unless the owner said Leave it for this hand-in. A Ship yes given
     * before the last of it was handed in and pushed: the merge goes on. Each minute.
     */
    async ensureCards(): Promise<{ ref: string; did: string }[]> {
      const did: { ref: string; did: string }[] = [];
      for (const ref of await d.work.atReview()) {
        try {
          const t = await d.work.get(ref);
          const st = await api.stateOf(t);
          if (!st || !d.items.lastCard || !d.items.coverOpen) continue;
          const since = latestAt(t);
          const left = async (key: string) => {
            const c = await d.items.lastCard!(ref, { key });
            return !!c && c.choice === "Leave it for now" && c.createdAt >= since;
          };
          if (st.kind !== "blocked") {
            await d.items.coverOpen(ref, "pushFailed", "it is pushed now");
            await d.items.coverOpen(ref, "shipBlocked", "nothing blocks it now");
          }
          if (st.kind === "yes" && !(await d.items.openOfKind?.(ref, ["ship", "result_to_review"]))) {
            await raiseReview(t, { runId: null, agentId: t.agent?.id ?? null });
            did.push({ ref, did: "ship card" });
          } else if (st.kind === "shipping" && !codeHandIns(t).some((h) => h.failed)) {
            await api.merge(t);
            did.push({ ref, did: "merge" });
          } else if (st.kind === "blocked") {
            const h = codeHandIns(t).find((x) => x.repo === st.repo) ?? t.handIn!;
            if (st.fix === "check_how") {
              if (!(await left("noCi"))) await noCiCard(t, h);
            } else if (st.fix === "push_again" || st.fix === "raise_level" || st.fix === "connect") {
              if (!(await d.items.openWith?.(ref, "pushFailed")) && !(await left("pushFailed"))) {
                await pushFailedCard(t, { runId: null, agentId: t.agent?.id ?? null }, codeHandIns(t).filter((x) => !x.pr || (!!x.failed && x.failed.code === h.failed?.code)));
                did.push({ ref, did: "push card" });
              }
            } else if ((await d.items.openWith?.(ref, "shipBlocked")) && !(await d.items.openWith?.(ref, "why"))) {
              // A card from before it held its fix (rc.77): replaced next minute by one that does.
              await d.items.coverOpen(ref, "shipBlocked", "replaced by a card with its fix");
            } else if (!(await d.items.openWith?.(ref, "shipBlocked")) && !(await left("shipBlocked"))) {
              // A conflict or failed checks are the team's to fix: the card sends it back with why.
              const holder = t.agent?.name ?? "the team";
              await d.items.raise({
                kind: "question",
                title: `${t.ref} can't ship yet: ${st.words}`.slice(0, 300),
                why: st.fix === "on_github" ? `Send it back and ${holder} brings the branch up to date with the default branch, checks it still works, and hands it in again. Or look at the pull request on GitHub first.` : `Send it back and ${holder} fixes what the checks found and hands it in again.`,
                agentId: t.agent?.id ?? null,
                runId: null,
                chatId: t.chatId,
                projectId: t.project?.id ?? null,
                taskRef: t.ref,
                payload: { options: [`Send back to ${holder}`, "Try again", "Leave it for now"], recommended: 0, shipBlocked: true, why: st.words, repo: h.repo, ...(h.pr ? { pr: h.pr.url, link: { label: `Open ${short(h.repo)} #${h.pr.number} on GitHub`, href: h.pr.url } } : {}) },
              });
              did.push({ ref, did: "blocked card" });
            }
          }
        } catch {
          // Tried again next minute.
        }
      }
      // Merged and built on Amplify: a failed build has its one card (Send back, Build again,
      // Leave it for now), unless the owner said Leave it for that build; any other state, none.
      for (const ref of d.hosting ? await d.hosting.following().catch(() => []) : []) {
        try {
          const t = await d.work.get(ref);
          const st = await api.stateOf(t);
          if (!d.items.coverOpen) continue;
          if (st?.kind !== "blocked" || st.fix !== "amplify_build") {
            await d.items.coverOpen(ref, "amplifyBuild", "it built");
            continue;
          }
          const last = d.items.lastCard ? await d.items.lastCard(ref, { key: "amplifyBuild" }) : null;
          const leftIt = !!last && last.choice === "Leave it for now";
          if (!(await d.items.openWith?.(ref, "amplifyBuild")) && !leftIt) {
            await d.hosting!.failedCard(t);
            did.push({ ref, did: "amplify card" });
          }
        } catch {
          // Tried again next minute.
        }
      }
      return did;
    },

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

    /**
     * Mark done (12 Dec, EAR-28: deployed and checked, its pull request in a conflict, and no way to
     * close it): a whole task at Ship is done without a merge by Weemuu. A pull request merged on
     * GitHub meanwhile is noted as merged. One that isn't stops it, and says which, unless
     * `unmerged` is true: the owner's (or their Allow's) say that it is done all the same; its pull
     * request stays open on GitHub. Its open cards are covered: nothing about it is asked any more.
     */
    async finish(ref: string, by: { actorType: "owner" } | { actorType: "agent"; agentId: string; name: string; why: string }, o: { unmerged?: boolean } = {}): Promise<{ task: TaskView; done: boolean; unmerged: string[] }> {
      let t = await d.work.get(ref);
      if (t.parent) throw new WorkError("bad_state", null, `${t.ref} is a part: it is done with ${t.parent.ref}.`);
      if (t.state === "done") return { task: t, done: true, unmerged: [] };
      if (t.state === "dropped") throw new WorkError("bad_state", null, `${t.ref} is dropped.`);
      if (t.step !== "ship" || t.state !== "review") throw new WorkError("bad_state", null, `${t.ref} isn't waiting at Ship: it is marked done from there, once its work is handed in.`);
      if (t.running) throw new WorkError("bad_state", null, `${t.agent?.name ?? "Its Weemuu"} is working on ${t.ref} now: mark it done when this turn ends.`);
      const open: string[] = [];
      for (const h of codeHandIns(t).filter((x) => !x.mergedAt)) {
        const name = `${short(h.repo)}${h.pr ? ` #${h.pr.number}` : ""}`;
        const conn = h.pr && h.repo && d.github ? await d.github.connectionFor(h.repo).catch(() => null) : null;
        const pr = conn && h.repo && h.pr ? await d.github!.pullRequest(conn, h.repo, h.pr.number).catch(() => null) : null;
        if (pr?.merged) await d.work.noteHandIn(t, { merged: { commit: pr.mergeCommit }, failed: null }, `${h.repo!.split("/")[1]}#${h.pr!.number} was merged on GitHub`, h.id);
        else open.push(h.pr ? name : `${name} (not pushed)`);
      }
      if (open.length && !o.unmerged) return { task: t, done: false, unmerged: open };
      const who = by.actorType === "owner" ? "the owner" : by.name;
      const said = by.actorType === "agent" ? `Marked done by ${who}: ${by.why.replace(/[.\s]+$/, "")}.` : `Marked done by ${who}.`;
      const note = `${said}${open.length ? ` Not merged by Weemuu: ${open.join(", ")}.` : ""}`.slice(0, 4000);
      t = await d.work.setState(t.ref, "done", by.actorType === "owner" ? { actorType: "owner" } : { actorType: "agent", agentId: by.agentId }, { from: ["review"], note });
      await d.items.coverTask?.(t.ref, "the task is done").catch(() => undefined);
      return { task: t, done: true, unmerged: open };
    },

    /**
     * finish_task, the Tech Lead's when the owner asks: done at once when nothing is left unmerged;
     * else one card in Needs you, and only the owner's Mark it done there closes it unmerged.
     */
    async finishByLead(ref: string, by: { agentId: string; name: string; why: string; runId: string | null; chatId: string | null }): Promise<{ done: boolean; itemId?: string; message: string }> {
      const got = await api.finish(ref, { actorType: "agent", agentId: by.agentId, name: by.name, why: by.why });
      if (got.done) return { done: true, message: `${ref} is done.` };
      const t = got.task;
      const open = await d.items.openWith?.(t.ref, "finishTask");
      if (!open) {
        const item = await d.items.raise({
          kind: "question",
          title: `Mark ${t.ref} done? ${got.unmerged.join(", ")} ${got.unmerged.length === 1 ? "isn't" : "aren't"} merged`.slice(0, 300),
          why: `${by.name} asks to mark ${t.ref} done: ${by.why}\n\nWeemuu hasn't merged ${got.unmerged.join(", ")}. Marked done, ${t.ref} closes as it is, and ${got.unmerged.length === 1 ? "its pull request stays" : "the pull requests stay"} open on GitHub.`.slice(0, 1500),
          agentId: by.agentId,
          runId: by.runId,
          chatId: by.chatId ?? t.chatId,
          projectId: t.project?.id ?? null,
          taskRef: t.ref,
          payload: { options: ["Mark it done", "Leave it open"], recommended: 0, finishTask: t.ref },
        });
        return { done: false, itemId: item.id, message: `${got.unmerged.join(", ")} ${got.unmerged.length === 1 ? "isn't" : "aren't"} merged, so the owner says: one card in Needs you. Tell them, and end your turn.` };
      }
      return { done: false, message: `${t.ref}'s card to mark it done is already in Needs you. Tell the owner, and end your turn.` };
    },
  };

  /**
   * After the Ship yes: each repo's hand-in merged in turn (other repos' first, then the latest),
   * each by its own rule; the task is done (or goes to its live check) once all are merged.
   */
  async function mergeOnce(t0: TaskView): Promise<TaskView> {
    let t = await d.work.get(t0.ref);
    if (t.state !== "review" || !t.handIn) return t;
    if (await sendBackForRest(t)) return d.work.get(t.ref);
    if (!t.project || !atLeast(t.project.access, "ship")) {
      await d.work.noteHandIn(t, { failed: failed("switch_off", `${t.project?.name ?? "The project"} isn't at Ship, so Weemuu doesn't merge. Merge it on GitHub.`, t.handIn.failed) });
      return d.work.get(t.ref);
    }
    for (const h of codeHandIns(t)) {
      if (!(await mergeOne(t, h))) return d.work.get(t.ref);
      t = await d.work.get(t.ref);
    }
    if (!t.handIn?.commit) return t;
    if (d.afterMerge && (await d.afterMerge(await d.work.get(t.ref)).catch(() => false))) return d.work.get(t.ref);
    return d.work.setState(t.ref, "done", { actorType: "owner" }, { from: ["review"] });
  }

  /** One hand-in's merge; true once it is merged. */
  async function mergeOne(t: TaskView, h: HandInView): Promise<boolean> {
    const note = (set: Parameters<LeanWork["noteHandIn"]>[1], line?: string) => d.work.noteHandIn(t, set, line, h.id);
    if (!h.pr || !h.repo || !h.commit) {
      await note({ failed: failed("not_pushed", "There is no pull request to merge yet.", h.failed) });
      return false;
    }
    const conn = d.github ? await d.github.connectionFor(h.repo).catch(() => null) : null;
    if (!d.github || !conn) {
      await note({ failed: failed("no_connection", `No GitHub App connection may write ${h.repo}. Connect GitHub in Connections.`, h.failed) });
      return false;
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
        await note({ merged: { commit: SHA.test(m.mergeCommit) ? m.mergeCommit : null }, failed: null }, `Weemuu merged ${ref} after the owner's Ship yes`);
        return true;
      }
      if (v.code === "merged") {
        await note({ merged: { commit: pr.mergeCommit }, failed: null }, `${ref} was merged on GitHub`);
        return true;
      }
      await note({ failed: failed(v.code, v.reason, h.failed) }, h.failed?.code === v.code ? undefined : `Weemuu doesn't merge ${ref} yet: ${v.reason}`);
      // A repo with no CI: the owner says once how it is checked, on a card, and the merge goes on.
      if (v.code === "no_ci") await noCiCard(t, h).catch(() => undefined);
      return false;
    } catch (e) {
      const f = e instanceof GitHubError && e.code === "conflict" ? { code: "head_moved", reason: `GitHub says ${ref}'s head moved since the hand-in. Weemuu merges only what was handed in.` } : e instanceof GitHubError && e.code === "not_mergeable" ? { code: "not_mergeable", reason: `GitHub says ${ref} can't be merged: a conflict with the default branch, or a rule on it. Merge it on GitHub.` } : mergeFailure(e, conn);
      await note({ failed: failed(f.code, f.reason, h.failed) }, h.failed?.code === f.code ? undefined : `Weemuu couldn't merge ${ref}: ${f.code}`);
      return false;
    }
  }

  /** The check a repo with no CI gets: its package.json's build and test, else nothing to suggest. */
  async function suggestedCheck(t: TaskView, h: HandInView): Promise<string | null> {
    const pkg = await fileAt((d.keptAt ?? d.keepDir)(t, h.repo), h.commit!, "package.json").catch(() => null);
    if (!pkg) return null;
    let scripts: Record<string, unknown> = {};
    try {
      scripts = ((JSON.parse(pkg) as { scripts?: Record<string, unknown> }).scripts ?? {}) as Record<string, unknown>;
    } catch {
      return null;
    }
    const has = (k: string) => typeof scripts[k] === "string" && !/no test specified/.test(String(scripts[k]));
    const steps = ["npm ci", ...(has("build") ? ["npm run build"] : []), ...(has("test") ? ["npm test"] : [])];
    return steps.length > 1 ? steps.join(" && ") : null;
  }

  async function noCiCard(t: TaskView, h: HandInView): Promise<void> {
    const open = await d.items.openWith?.(t.ref, "noCi");
    if (open) return;
    const cmd = await suggestedCheck(t, h);
    await d.items.raise({
      kind: "question",
      title: `${h.repo} has no CI, so Weemuu can't merge ${t.ref} yet. How should it be checked?`.slice(0, 300),
      why: `GitHub reports no checks on ${h.repo}. Weemuu can run them on this machine before it merges, or merge with none. You can change it later on the project's Made of page.`,
      agentId: null,
      runId: null,
      chatId: t.chatId,
      projectId: t.project?.id ?? null,
      taskRef: t.ref,
      payload: { options: [...(cmd ? [`Check it on this machine: ${cmd}`] : []), "Ship without checks", "Leave it for now"], recommended: 0, noCi: h.repo, ...(cmd ? { cmd } : {}) },
    });
  }

  return api;
}

export type Ship = ReturnType<typeof createShip>;
