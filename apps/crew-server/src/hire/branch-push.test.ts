// pushBranch against local bare repos: a task's hand-in goes to its weemuu/ branch, and a later
// hand-in of the same task replaces only the commit Weemuu itself pushed there (9 Dec, EGW-4).
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { pushBranch } from "./branch-push.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

describe("pushBranch", () => {
  let dir: string, gh: string, keep: string;
  let a: string, b: string, c: string;
  const token = new Secret("t");
  const at = (branch: string) => {
    try {
      return git(gh, "rev-parse", `refs/heads/${branch}`);
    } catch {
      return null;
    }
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "branch-push-"));
    gh = join(dir, "gh.git");
    keep = join(dir, "keep.git");
    git(dir, "init", "-q", "--bare", gh);
    git(dir, "init", "-q", "-b", "main", "w");
    const w = join(dir, "w");
    git(w, "commit", "-q", "--allow-empty", "-m", "a");
    a = git(w, "rev-parse", "HEAD");
    git(w, "commit", "-q", "--allow-empty", "-m", "b");
    b = git(w, "rev-parse", "HEAD");
    // c: the same work rebuilt on another base, not a fast-forward from b.
    git(w, "reset", "-q", "--hard", a);
    git(w, "commit", "-q", "--allow-empty", "-m", "c");
    c = git(w, "rev-parse", "HEAD");
    git(dir, "clone", "-q", "--bare", w, keep);
  });
  afterAll(async () => rm(dir, { recursive: true, force: true }));

  it("a branch someone else holds is never pushed over, replace or not", async () => {
    git(keep, "push", "-q", gh, `${a}:refs/heads/weemuu/kiko/other`);
    expect(await pushBranch({ repo: keep, url: gh, token, commit: c, branch: "weemuu/kiko/other" })).toEqual({ ok: false, code: "branch_taken" });
    // A replace names Weemuu's own last push; the branch is at another commit, so it stays.
    expect(await pushBranch({ repo: keep, url: gh, token, commit: c, branch: "weemuu/kiko/other", replace: b })).toEqual({ ok: false, code: "branch_taken" });
    expect(at("weemuu/kiko/other")).toBe(a);
  });

  it("a task handed in again replaces its own last push, even rebuilt on a new base", async () => {
    expect(await pushBranch({ repo: keep, url: gh, token, commit: b, branch: "weemuu/kiko/egw-4" })).toEqual({ ok: true, already: false });
    expect(at("weemuu/kiko/egw-4")).toBe(b);
    expect(await pushBranch({ repo: keep, url: gh, token, commit: c, branch: "weemuu/kiko/egw-4", replace: b })).toEqual({ ok: true, already: false });
    expect(at("weemuu/kiko/egw-4")).toBe(c);
    // The same commit again: already there, nothing pushed.
    expect(await pushBranch({ repo: keep, url: gh, token, commit: c, branch: "weemuu/kiko/egw-4", replace: c })).toEqual({ ok: true, already: true });
  });

  it("refuses a replace that isn't a full commit id", async () => {
    await expect(pushBranch({ repo: keep, url: gh, token, commit: c, branch: "weemuu/kiko/egw-4", replace: "HEAD" })).rejects.toThrow(/not a commit/);
  });
});
