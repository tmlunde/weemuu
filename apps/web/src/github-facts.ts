// A task on GitHub (one fixed process, step 9; board WeemuuProcess, sections 4 and 8), as the
// record (GET /api/names/<PHO-21>, work.github) says it: the repo the Ship yes pushes to, the
// pull request Weemuu opens after that yes (S11: nothing is pushed before it), the repo's merge
// switch and "runs no CI" word, and the merge. The record's side facts and the Ship card say it
// in these words, and never promise a pull request or a CI result before the yes.

export type GitHubFacts = {
  repo: string | null;
  branch: string | null;
  pr: { number: number; url: string } | null;
  verifyCommit: string | null;
  pushedCommit: string | null;
  verifiedCommit: string | null;
  pushFailed: string | null;
  mergeOn: boolean;
  /** The owner said the repo runs no CI (M-1); false from an older server. */
  noCi: boolean;
  merge: { code: string; reason: string; at: string; ci: string | null } | null;
  merged: { commit: string; at: string } | null;
};

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const strOrNull = (x: unknown): x is string | null => x === null || typeof x === "string";
const sha = (x: unknown) => (typeof x === "string" && /^[0-9a-f]{40}$/.test(x) ? x : null);

/** work.github from the record, checked; null when it isn't there or isn't right. */
export function githubFrom(work: unknown): GitHubFacts | null {
  const g = isObj(work) ? work.github : null;
  if (!isObj(g) || !strOrNull(g.repo) || !strOrNull(g.branch) || !strOrNull(g.pushFailed) || typeof g.mergeOn !== "boolean") return null;
  const pr = isObj(g.pr) && typeof g.pr.number === "number" && typeof g.pr.url === "string" && /^https:\/\/github\.com\//.test(g.pr.url) ? { number: g.pr.number, url: g.pr.url } : null;
  const m = isObj(g.merge) && typeof g.merge.code === "string" && typeof g.merge.reason === "string" && typeof g.merge.at === "string" ? { code: g.merge.code, reason: g.merge.reason, at: g.merge.at, ci: typeof g.merge.ci === "string" ? g.merge.ci : null } : null;
  const merged = isObj(g.merged) && sha(g.merged.commit) && typeof g.merged.at === "string" ? { commit: g.merged.commit as string, at: g.merged.at } : null;
  return { repo: g.repo, branch: g.branch, pr, verifyCommit: sha(g.verifyCommit), pushedCommit: sha(g.pushedCommit), verifiedCommit: sha(g.verifiedCommit), pushFailed: g.pushFailed, mergeOn: g.mergeOn, noCi: g.noCi === true, merge: m, merged };
}

/** "crew-sandbox#52", or null before the pull request opens. */
export const prRef = (g: GitHubFacts | null): string | null => (g?.repo && g.pr ? `${g.repo.split("/")[1]}#${g.pr.number}` : null);
const short = (s: string | null) => (s ? s.slice(0, 7) : "");

/** Which of the board's Ship states the card is in: the switch on, off, or no repo known yet. */
export type ShipMerge = "on" | "off" | "not_pushed";
export const shipMergeOf = (g: GitHubFacts | null): ShipMerge => (!g?.repo ? "not_pushed" : g.mergeOn ? "on" : "off");

/**
 * The Ship card's line about GitHub (board section 8; S11, the owner's decision of 28 Nov): the
 * yes pushes the commit Verify checked and opens the pull request; with the switch on Weemuu then
 * merges it once CI passes, with it off the owner merges on GitHub. Before the yes nothing is on
 * GitHub, so the line promises no pull request link and no CI result.
 */
export function shipMergeLine(g: GitHubFacts | null, you: boolean): string {
  const at = g?.verifyCommit ? ` at ${short(g.verifyCommit)}` : "";
  const after = you ? "once you tick the checks and say yes" : "after your yes";
  if (!g?.repo) return `Weemuu pushes it to GitHub and opens the pull request ${after}.`;
  const repo = g.repo.split("/")[1]!;
  const ref = prRef(g);
  const push = ref ? `pushes ${ref} forward to${at || " the checked commit"}` : `pushes ${repo}${at} and opens the pull request`;
  if (!g.mergeOn) return `Weemuu ${push} ${after}. You merge it on GitHub: Weemuu may not merge in ${repo} (Connections › GitHub).`;
  return g.noCi ? `Weemuu ${push} ${after}, and merges it. This repo runs no CI, as you said on Connections.` : `Weemuu ${push} ${after}, and merges it once CI passes.`;
}

/** The thread's line after the Ship yes (board section 8, the done line): what happens now. */
export function shipYesLine(g: GitHubFacts | null, name: string, you: boolean): string {
  const verified = you ? "You verified and said yes" : "You said yes";
  const repo = g?.repo ? g.repo.split("/")[1]! : null;
  const at = g?.verifyCommit ? ` at ${short(g.verifyCommit)}` : "";
  if (!repo) return `${verified} to ship ${name}. Weemuu pushes it to GitHub and opens the pull request; it merges once merging is on for the repo.`;
  if (g!.mergeOn) return `${verified} to ship ${name}. Weemuu pushes ${repo}${at}, opens the pull request and merges it ${g!.noCi ? "(this repo runs no CI)" : "once CI passes"}.`;
  return `${verified} to ship ${name}. Weemuu pushes ${repo}${at} and opens the pull request. You merge it on GitHub; ${name} is shipped when GitHub says it is merged.`;
}

/** The record's "Pull request" fact, and a "Merge" fact while the merge waits. */
export function githubFacts(g: GitHubFacts | null, full: boolean): { k: string; v: string; mono?: boolean }[] {
  const ref = prRef(g);
  if (!ref) {
    if (g?.pushFailed) return [{ k: "Pull request", v: `Not pushed: ${g.pushFailed}` }];
    return full || g ? [{ k: "Pull request", v: "opens after your Ship yes" }] : [];
  }
  if (g!.merged) return [{ k: "Pull request", v: `${ref} · merged at ${short(g!.merged.commit)}`, mono: true }];
  const out: { k: string; v: string; mono?: boolean }[] = [{ k: "Pull request", v: `${ref} · ${g!.mergeOn ? "Weemuu merges after your Ship yes" : "you merge on GitHub"}` }];
  if (g!.merge && g!.merge.code !== "switch_off") out.push({ k: "Merge", v: g!.merge.reason });
  return out;
}
