// leasedPush against local bare repos: a push goes only where the owner's card said it would.
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { leasedPush } from "./git-push.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" }).trim();

describe("leasedPush", () => {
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
    dir = await mkdtemp(join(tmpdir(), "leased-"));
    gh = join(dir, "gh.git");
    keep = join(dir, "keep.git");
    git(dir, "init", "-q", "--bare", gh);
    git(dir, "init", "-q", "-b", "main", "w");
    const w = join(dir, "w");
    git(w, "commit", "-q", "--allow-empty", "-m", "a");
    a = git(w, "rev-parse", "HEAD");
    git(w, "commit", "-q", "--allow-empty", "-m", "b");
    b = git(w, "rev-parse", "HEAD");
    git(w, "reset", "-q", "--hard", a);
    git(w, "commit", "-q", "--allow-empty", "-m", "c");
    c = git(w, "rev-parse", "HEAD");
    git(w, "push", "-q", gh, `${b}:refs/heads/test`);
    git(dir, "clone", "-q", "--bare", w, keep);
  });
  afterAll(async () => rm(dir, { recursive: true, force: true }));

  it("a new branch: made when it isn't there, refused when someone made it in between", async () => {
    expect(await leasedPush({ repo: keep, url: gh, token, commit: a, branch: "new", tip: null })).toEqual({ ok: true });
    expect(at("new")).toBe(a);
    expect(await leasedPush({ repo: keep, url: gh, token, commit: c, branch: "new", tip: null })).toMatchObject({ ok: false, code: "moved" });
    expect(at("new")).toBe(a);
  });

  it("a force push overwrites only the tip the owner saw", async () => {
    expect(await leasedPush({ repo: keep, url: gh, token, commit: c, branch: "test", tip: a })).toMatchObject({ ok: false, code: "moved" });
    expect(at("test")).toBe(b);
    expect(await leasedPush({ repo: keep, url: gh, token, commit: c, branch: "test", tip: b })).toEqual({ ok: true });
    expect(at("test")).toBe(c);
  });

  it("refuses what isn't a commit or a branch name, before git runs", async () => {
    await expect(leasedPush({ repo: keep, url: gh, token, commit: "HEAD", branch: "x", tip: null })).rejects.toThrow(/not a commit/);
    await expect(leasedPush({ repo: keep, url: gh, token, commit: a, branch: "../x", tip: null })).rejects.toThrow(/not a commit/);
    await expect(leasedPush({ repo: keep, url: "--upload-pack=x", token, commit: a, branch: "x", tip: null })).rejects.toThrow(/not a commit/);
  });
});
