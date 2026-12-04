import { describe, expect, it } from "vitest";
import type { CiState } from "../connections/github-app.ts";
import { mergeRule, NO_CI_GRACE_MS, type MergeFacts } from "./merge-rule.ts";

const sha = "a".repeat(40);
const ci = (state: CiState["state"], o: Partial<CiState> = {}): CiState => ({ state, failing: [], pending: [], count: state === "none" ? 0 : 1, ...o });
const facts = (o: Partial<MergeFacts> = {}): MergeFacts => ({
  switchOn: true,
  shipYes: true,
  stuck: false,
  verified: sha,
  pushed: sha,
  pr: { state: "open", merged: false, draft: false, head: sha, mergeCommit: null },
  ci: ci("passed"),
  ref: "weemuu#12",
  sincePushMs: 60 * 60_000,
  ...o,
});
const code = (f: MergeFacts) => {
  const v = mergeRule(f);
  return v.go ? "go" : v.code;
};

describe("merge rule: CI (WEEM-1)", () => {
  it("merges when CI passed, and only then", () => {
    expect(code(facts())).toBe("go");
    expect(code(facts({ ci: ci("failed", { failing: ["check"] }) }))).toBe("ci_failed");
    expect(code(facts({ ci: null }))).toBe("ci_unreadable");
  });

  it("CI still running waits, in words that say Weemuu merges when it passes", () => {
    const v = mergeRule(facts({ ci: ci("pending", { pending: ["a11y", "safety"] }) }));
    expect(v).toEqual({ go: false, code: "ci_pending", reason: "Waiting for CI on weemuu#12: a11y, safety. Weemuu merges as soon as it passes." });
  });

  it("no CI: refused unless the owner said the repo runs none, and then only after the grace", () => {
    expect(code(facts({ ci: ci("none") }))).toBe("no_ci");
    expect(code(facts({ ci: ci("none"), noCi: true, sincePushMs: NO_CI_GRACE_MS - 1 }))).toBe("ci_pending");
    expect(code(facts({ ci: ci("none"), noCi: true, sincePushMs: NO_CI_GRACE_MS + 1 }))).toBe("go");
  });

  it("checks the pull request before CI", () => {
    expect(code(facts({ pr: { state: "open", merged: true, draft: false, head: sha, mergeCommit: "b".repeat(40) }, ci: ci("pending") }))).toBe("merged");
    expect(code(facts({ pr: { state: "open", merged: false, draft: false, head: "c".repeat(40), mergeCommit: null } }))).toBe("head_moved");
    expect(code(facts({ pr: { state: "open", merged: false, draft: true, head: sha, mergeCommit: null } }))).toBe("draft");
  });

  it("checked on this machine: exactly the verified commit's check decides, not GitHub's CI (part 3)", () => {
    const m = (state: "running" | "passed" | "failed" | "lost", commit = sha) => ({ commit, command: "pnpm test", state, startedAt: "x", endedAt: null, code: state === "failed" ? 1 : null, tail: "" });
    const machine = (o: Partial<MergeFacts>) => facts({ checkBy: "machine", ci: ci("failed", { failing: ["check"] }), ...o });
    expect(code(machine({ machine: null }))).toBe("check_needed");
    expect(code(machine({ machine: m("passed", "b".repeat(40)) }))).toBe("check_needed");
    expect(code(machine({ machine: m("lost") }))).toBe("check_needed");
    expect(mergeRule(machine({ machine: m("running") }))).toMatchObject({ code: "check_running", reason: "Weemuu is checking weemuu#12 on this machine: pnpm test. It merges as soon as the check passes." });
    expect(mergeRule(machine({ machine: m("failed") }))).toMatchObject({ code: "check_failed", reason: "The check on this machine failed for weemuu#12 (exit 1). Weemuu doesn't merge it." });
    expect(code(machine({ machine: m("passed"), ci: null }))).toBe("go");
    // The pull request still comes first.
    expect(code(machine({ machine: m("passed"), pr: { state: "open", merged: false, draft: true, head: sha, mergeCommit: null } }))).toBe("draft");
  });

  it("checkBy none is the owner's word that the repo runs no CI", () => {
    expect(code(facts({ ci: ci("none"), checkBy: "none", sincePushMs: NO_CI_GRACE_MS + 1 }))).toBe("go");
    expect(mergeRule(facts({ ci: ci("none"), checkBy: "github" }))).toMatchObject({ code: "no_ci", reason: expect.stringContaining("set how weemuu is checked on its project's page") });
  });
});
