// Today's main as a bundle in a task's folder: the agent fetches it and rebases on it; Weemuu
// never writes through a link the agent left.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { MAIN_BUNDLE, mainFetch, putMainBundle } from "./main-bundle.ts";

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@crew.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();

describe("today's main in a task's folder", () => {
  let root = "", shared = "", copy = "", scratch = "";
  beforeEach(() => {
    root = shortTempDir("crew-mainb-");
    shared = join(root, "shared");
    execFileSync("git", ["init", "-q", "-b", "main", shared]);
    writeFileSync(join(shared, "a.md"), "a\n");
    git(shared, "add", ".");
    git(shared, "commit", "-qm", "a");
    copy = join(root, "copy");
    execFileSync("git", ["clone", "-q", shared, copy]);
    scratch = join(root, "scratch");
    mkdirSync(scratch);
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("brings main's new commits in, so the agent can rebase on them", async () => {
    writeFileSync(join(shared, "b.md"), "b\n");
    git(shared, "add", ".");
    git(shared, "commit", "-qm", "b");
    const r = await putMainBundle({ shared, copyDir: copy, branch: "main", scratch });
    expect(r).toEqual({ ok: true, commit: git(shared, "rev-parse", "HEAD"), fresh: true });
    expect(mainFetch("main")).toBe(`git fetch .git/${MAIN_BUNDLE} main:refs/remotes/origin/main`);
    execFileSync("sh", ["-c", mainFetch("main")], { cwd: copy });
    expect(git(copy, "rev-parse", "origin/main")).toBe(git(shared, "rev-parse", "HEAD"));
    // Unchanged main: not written again.
    expect(await putMainBundle({ shared, copyDir: copy, branch: "main", scratch })).toMatchObject({ ok: true, fresh: false });
  });

  it("replaces a link the agent left, never writing through it", async () => {
    const victim = join(root, "victim.txt");
    writeFileSync(victim, "keep\n");
    symlinkSync(victim, join(copy, ".git", MAIN_BUNDLE));
    const r = await putMainBundle({ shared, copyDir: copy, branch: "main", scratch });
    expect(r.ok).toBe(true);
    expect(readFileSync(victim, "utf8")).toBe("keep\n");
    expect(lstatSync(join(copy, ".git", MAIN_BUNDLE)).isSymbolicLink()).toBe(false);
  });

  it("refuses a .git that is a link, and a bad branch name", async () => {
    const other = join(root, "other");
    execFileSync("git", ["clone", "-q", shared, other]);
    const linked = join(root, "linked");
    mkdirSync(linked);
    symlinkSync(join(other, ".git"), join(linked, ".git"));
    expect(await putMainBundle({ shared, copyDir: linked, branch: "main", scratch })).toMatchObject({ ok: false });
    expect(existsSync(join(other, ".git", MAIN_BUNDLE))).toBe(false);
    expect(await putMainBundle({ shared, copyDir: copy, branch: "../x", scratch })).toMatchObject({ ok: false });
  });
});
