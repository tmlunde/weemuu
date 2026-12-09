// Where a whole task at Ship stands, in one place (9 Dec: Work said "Hand-in waits for your Ship
// yes" with no card to say it on, and nothing said what blocked it). Pure: work-routes.ts shows its
// words on Work, and ship.ts's sweep keeps the one card it needs open in Needs you.
import { siteOf, type HandInView, type TaskView } from "./work.ts";
import { followWords } from "./amplify.ts";

/** What the owner does about a block: each has its card (ship.ts ensureCards). */
export type ShipFix = "push_again" | "raise_level" | "connect" | "check_how" | "on_github" | "send_back" | "amplify_build";

export type ShipState =
  /** All pushed, each with its pull request: the owner's Ship yes. */
  | { kind: "yes"; words: string }
  /** Something only the owner can put right, with what. */
  | { kind: "blocked"; words: string; fix: ShipFix; repo: string | null }
  /** The Ship yes is given; Weemuu merges once checks pass (no one needs to do anything). */
  | { kind: "shipping"; words: string }
  /** Back with its Ship holder to hand in the rest (ship.ts sendBackForRest). */
  | { kind: "hand_in"; words: string }
  /** Merged; its live check runs (gate.ts liveCheck). */
  | { kind: "live"; words: string }
  /** Merged and done. */
  | { kind: "shipped"; words: string };

/** Each failure code's fix (ship.ts mergeRule codes and pushOf's). */
const FIX: Record<string, ShipFix> = {
  not_pushed: "push_again",
  github_down: "push_again",
  branch_taken: "push_again",
  reconnect: "connect",
  no_connection: "connect",
  no_permission: "connect",
  switch_off: "raise_level",
  no_ci: "check_how",
  not_mergeable: "on_github",
  head_moved: "on_github",
  conflict: "on_github",
  check_failed: "send_back",
  ci_failed: "send_back",
};
/** Failures Weemuu waits out by itself (ship.ts RETRY_CODES). */
const WAITS = new Set(["ci_pending", "check_needed", "check_running"]);

const short = (repo: string | null) => (repo ? (repo.split("/").at(-1) ?? repo) : "the code");

/**
 * The task's Ship state, or null when it isn't at Ship. `shipYes`: the owner said Ship yes after
 * the latest hand-in (its card is answered yes).
 */
export function shipState(t: Pick<TaskView, "state" | "step" | "parent" | "trial" | "handIn" | "others" | "setup"> & { project?: { access: string } | null; amplify?: TaskView["amplify"] }, o: { shipYes: boolean }): ShipState | null {
  if (t.parent || t.trial) return null;
  const merged = t.handIn?.mergedAt;
  if (t.state === "done" && merged) return { kind: "shipped", words: `Shipped: ${prsOf([t.handIn!, ...t.others])} merged` };
  if (!t.handIn) return null;
  if (t.state === "doing") {
    if (t.step !== "ship") return null;
    // On Amplify (lean/amplify.ts): its build first; a failed one is the owner's card (Send back, Build again).
    const a = t.amplify;
    if (merged && a && (a.status === "failed" || a.status === "missing")) return { kind: "blocked", words: followWords(a), fix: "amplify_build", repo: t.handIn.repo };
    if (merged && a && a.status !== "succeed") return { kind: "live", words: followWords(a) };
    const site = siteOf(t);
    if (merged) return { kind: "live", words: site ? `Merged; checking it live at ${site.url}` : "Merged; checking it live" };
    return { kind: "hand_in", words: "Handing in the rest before it ships" };
  }
  if (t.state !== "review") return null;
  const code: HandInView[] = [...t.others, ...(t.handIn.commit && !merged ? [t.handIn] : [])];
  // Nothing to push (close_task), or a project at Work: the owner's look, not a Ship (its own card).
  if (!code.length || (t.project && t.project.access !== "ship")) return null;
  // The first block the owner can put right, in the order they meet them: push, then merge.
  for (const h of code) {
    const f = h.failed;
    if (!h.pr) return { kind: "blocked", words: f?.reason ?? `${short(h.repo)} isn't pushed yet`, fix: (f && FIX[f.code]) ?? "push_again", repo: h.repo };
    if (f && FIX[f.code] && !WAITS.has(f.code)) return { kind: "blocked", words: f.reason, fix: FIX[f.code]!, repo: h.repo };
  }
  const waiting = code.find((h) => h.failed && WAITS.has(h.failed.code));
  if (o.shipYes) return { kind: "shipping", words: waiting?.failed ? `Shipping: ${waiting.failed.reason}` : `Shipping ${prsOf(code)}` };
  return { kind: "yes", words: code.length > 1 ? `Ready: ${prsOf(code)} wait for your Ship yes` : `Ready: ${prsOf(code)} waits for your Ship yes` };
}

function prsOf(hs: readonly HandInView[]): string {
  const prs = hs.filter((h) => h.pr).map((h) => `${short(h.repo)} #${h.pr!.number}`);
  return prs.length ? prs.join(" and ") : "the hand-in";
}
