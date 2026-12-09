// Hand-over, part 1: an agent's commit, taken out of its own folder into a repo Weemuu owns.
// Real git in temp folders: the shared crew-sandbox clone and an agent's own copy.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { badBranch, handIn, notHandedOver, parseNumstat } from "./handover.ts";

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@crew.invalid", ...args], { encoding: "utf8" }).trim();

describe("hand-in of an agent's commit", () => {
  let root = "";
  let shared = "";
  let feeni = "";
  let keep = "";

  beforeEach(() => {
    root = shortTempDir("crew-handin-");
    shared = join(root, "crew-sandbox");
    execFileSync("git", ["init", "-q", "-b", "main", shared]);
    writeFileSync(join(shared, "README.md"), "# crew-sandbox\n");
    git(shared, "add", ".");
    git(shared, "commit", "-qm", "init");
    feeni = join(root, "feeni");
    execFileSync("git", ["clone", "-q", shared, feeni]);
    keep = join(root, "keep");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const work = (files: Record<string, string>, branch = "docs/agent-working-rules") => {
    git(feeni, "checkout", "-qb", branch);
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(feeni, f, ".."), { recursive: true });
      writeFileSync(join(feeni, f), text);
    }
    git(feeni, "add", "-A");
    git(feeni, "commit", "-qm", "Work");
    return git(feeni, "rev-parse", "HEAD");
  };

  it("takes the commit in and lists what it changes against main", async () => {
    const commit = work({ "AGENTS.md": "# How agents work\n\nBranch names: docs/…\n", "README.md": "# crew-sandbox\nSee AGENTS.md\n" });
    const r = await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "docs/agent-working-rules", commit });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.handIn).toMatchObject({ branch: "docs/agent-working-rules", commit, base: git(shared, "rev-parse", "HEAD"), moreFiles: false, repo: keep });
    expect(r.handIn.files).toEqual([
      { path: "AGENTS.md", added: 3, removed: 0 },
      { path: "README.md", added: 1, removed: 0 },
    ]);
    // Weemuu's own repo holds the commit for the hand-over.
    expect(execFileSync("git", ["--git-dir", keep, "cat-file", "-t", commit], { encoding: "utf8" }).trim()).toBe("commit");
  });

  it("work behind main: taken when it still merges, sent back naming the files when it conflicts", async () => {
    const mine = work({ "README.md": "# crew-sandbox\nMine\n", "a.md": "a\n" });
    // Main moves on: another task changed README.md the other way, and b.md.
    writeFileSync(join(shared, "b.md"), "b\n");
    git(shared, "add", ".");
    git(shared, "commit", "-qm", "b");
    const clean = await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "docs/agent-working-rules", commit: mine });
    expect(clean.ok).toBe(true);
    writeFileSync(join(shared, "README.md"), "# crew-sandbox\nTheirs\n");
    git(shared, "commit", "-qam", "theirs");
    const r = await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "docs/agent-working-rules", commit: mine, mainHint: "Run git fetch .git/weemuu-main.bundle main:refs/remotes/origin/main" });
    expect(r).toEqual({ ok: false, reason: expect.stringMatching(/^Main moved on since you started \(it is at [0-9a-f]{7} now\), and your work conflicts with it in README\.md\. Run git fetch \.git\/weemuu-main\.bundle main:refs\/remotes\/origin\/main, rebase your commits onto it/) });
  });

  it("refuses a commit that isn't the folder's HEAD", async () => {
    const first = work({ "a.md": "a\n" });
    writeFileSync(join(feeni, "b.md"), "b\n");
    git(feeni, "add", "b.md");
    git(feeni, "commit", "-qm", "more");
    const r = await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "docs/x", commit: first });
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/Your folder's HEAD is .* not /) });
  });

  it("refuses work with no changes, a .github file, or a symlink", async () => {
    const head = git(feeni, "rev-parse", "HEAD");
    expect(await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "docs/x", commit: head })).toMatchObject({ ok: false, reason: expect.stringMatching(/no changes beyond main/) });
    const wf = work({ ".github/workflows/ci.yml": "on: push\n" }, "ci");
    expect(await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "ci", commit: wf })).toMatchObject({ ok: false, reason: expect.stringMatching(/\.github\/workflows\/ci\.yml can't be handed over: .*secrets/) });
  });

  it("refuses a symlink in the commit", async () => {
    git(feeni, "checkout", "-qb", "link");
    symlinkSync("/etc/passwd", join(feeni, "passwd"));
    git(feeni, "add", "passwd");
    git(feeni, "commit", "-qm", "link");
    const r = await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "link", commit: git(feeni, "rev-parse", "HEAD") });
    expect(r).toMatchObject({ ok: false, reason: expect.stringMatching(/passwd can't be handed over: it's a symlink/) });
  });

  it("refuses bad names and short ids before touching git", async () => {
    expect(await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "../main", commit: "a".repeat(40) })).toMatchObject({ ok: false });
    expect(await handIn({ shared, copyDir: feeni, keepDir: keep, branch: "docs/x", commit: "cd39321" })).toMatchObject({ ok: false, reason: expect.stringMatching(/full 40-character/) });
  });
});

describe("hand-over rules", () => {
  it("knows branch names Weemuu can use", () => {
    expect(badBranch("docs/agent-working-rules")).toBe(false);
    for (const b of ["../x", "a//b", "a/", "x.lock", "-x", ""]) expect(badBranch(b), b).toBe(true);
  });
  it("keeps .github, .git, symlinks and submodules out", () => {
    expect(notHandedOver(".GitHub/workflows/x.yml", "100644")).toMatch(/secrets/);
    expect(notHandedOver("src/.git/config", "100644")).toMatch(/git's own/);
    expect(notHandedOver("AGENTS.md", "100644")).toBeNull();
    expect(notHandedOver("vendor/x", "160000")).toMatch(/submodule/);
  });
  it("reads git's numstat, binaries too", () => {
    expect(parseNumstat("3\t0\tAGENTS.md\0-\t-\tlogo.png\0")).toEqual([
      { path: "AGENTS.md", added: 3, removed: 0 },
      { path: "logo.png", added: null, removed: null },
    ]);
  });
});
