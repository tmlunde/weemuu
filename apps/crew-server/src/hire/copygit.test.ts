// An agent's copy is read without running git in it: each attack below runs a command or reaches
// outside the copy when git runs with the copy as its repo, and none does through copygit.ts.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { clearSandboxLeftovers, copyConfigProblems, copyGitDir, copyHead, crewRepo, gitIn, gitListing, importCopy, packProblem, snapshotObjects, worktreeChanges } from "./copygit.ts";
import { checkOwnCopy } from "./sandbox.ts";

const URL = "https://github.com/tmlunde/crew-sandbox.git";
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@crew.invalid", ...args], { encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } }).trim();

describe("reading an agent's copy", () => {
  let root = "";
  let data = "";
  let copy = "";
  let scratch = "";
  let mark = "";

  beforeEach(() => {
    root = shortTempDir("crew-cg-");
    data = join(root, "data");
    copy = join(data, "sandboxes", "a1");
    scratch = join(root, "scratch");
    mark = join(root, "ran");
    mkdirSync(join(data, "sandboxes"), { recursive: true });
    execFileSync("git", ["init", "-q", "-b", "main", copy]);
    git(copy, "remote", "add", "origin", URL);
    writeFileSync(join(copy, "README.md"), "# crew-sandbox\n");
    writeFileSync(join(copy, "hello.sh"), "echo hello\n");
    chmodSync(join(copy, "hello.sh"), 0o755);
    git(copy, "add", ".");
    git(copy, "commit", "-qm", "init");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** Replaces a file (the sandbox's are read-only, 0444). */
  const put = (p: string, text: string) => (rmSync(join(copy, p), { recursive: true, force: true }), writeFileSync(join(copy, p), text));
  const config = (text: string) => writeFileSync(join(copy, ".git/config"), `${execFileSync("cat", [join(copy, ".git/config")], { encoding: "utf8" })}${text}`);
  /** Everything grading reads, the new way. */
  const readAll = async () => {
    const repo = await crewRepo(scratch);
    const imported = await importCopy(copy, repo, { maxBytes: 10_000_000 });
    if (!imported.ok) throw new Error(imported.reason);
    const tree = await gitIn(repo, ["ls-tree", "-r", "-z", imported.head]);
    const blob = tree.out.split("\0").find((r) => r.endsWith("\thello.sh"))!.split(/[ \t]/)[2]!;
    return { head: imported.head, tree, text: (await gitIn(repo, ["cat-file", "blob", blob])).out, dirty: await worktreeChanges(copy, tree.out) };
  };

  it("doesn't run the copy's fsmonitor, which git status in the copy would", async () => {
    config(`[core]\n\tfsmonitor = "touch ${mark}; false"\n`);
    try {
      git(copy, "status", "--porcelain");
    } catch {
      // It may fail too; what matters is that it ran.
    }
    expect(existsSync(mark)).toBe(true);
    rmSync(mark);
    expect((await readAll()).text).toBe("echo hello\n");
    expect(existsSync(mark)).toBe(false);
  });

  it("doesn't run a smudge or textconv filter the copy sets for its files", async () => {
    config(`[filter "x"]\n\tsmudge = "touch ${mark}; cat"\n\tclean = "touch ${mark}; cat"\n[diff "x"]\n\ttextconv = "touch ${mark}; cat"\n`);
    mkdirSync(join(copy, ".git/info"), { recursive: true });
    writeFileSync(join(copy, ".git/info/attributes"), "* filter=x diff=x\n");
    // Git only re-reads (and cleans) a file whose stat differs from the index, or one written in
    // the same instant as the index. Which of these held depended on the clock, so the check below
    // failed now and then. A tracked file with a new mtime is always re-read: the trap is armed.
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(copy, "README.md"), later, later);
    git(copy, "-c", "core.hooksPath=/dev/null", "status", "--porcelain");
    expect(existsSync(mark)).toBe(true);
    rmSync(mark);
    await readAll();
    expect(existsSync(mark)).toBe(false);
  });

  it("reads only the copy's own files, whatever core.worktree says", async () => {
    const victim = join(root, "victim");
    mkdirSync(victim);
    writeFileSync(join(victim, "secret.txt"), "x");
    config(`[core]\n\tworktree = ${victim}\n`);
    expect(git(copy, "status", "--porcelain")).toContain("secret.txt");
    expect((await readAll()).dirty).toEqual([]);
  });

  it("refuses a .git that is a gitfile or a symlink to another repo", async () => {
    const other = join(root, "other");
    execFileSync("git", ["init", "-q", other]);
    rmSync(join(copy, ".git"), { recursive: true });
    writeFileSync(join(copy, ".git"), `gitdir: ${join(other, ".git")}\n`);
    await expect(copyHead(copy)).rejects.toThrow(/isn't a plain folder/);
    expect(await checkOwnCopy(data, "a1", copy, [])).toMatchObject({ ok: false, reason: expect.stringContaining("isn't a plain folder") });
    rmSync(join(copy, ".git"));
    symlinkSync(join(other, ".git"), join(copy, ".git"));
    await expect(copyGitDir(copy)).rejects.toThrow(/isn't a plain folder/);
  });

  it("refuses objects borrowed from another repo", async () => {
    writeFileSync(join(copy, ".git/objects/info/alternates"), `${join(root, "other/.git/objects")}\n`);
    await expect(copyGitDir(copy)).rejects.toThrow(/alternates/);
  });

  it("a forged commit-graph can't make history look like it builds on a commit it doesn't", async () => {
    // R, then A and B both on R: A isn't an ancestor of B.
    const r = git(copy, "rev-parse", "HEAD");
    git(copy, "commit", "-q", "--allow-empty", "-m", "A");
    const a = git(copy, "rev-parse", "HEAD");
    git(copy, "checkout", "-q", "-b", "other", r);
    git(copy, "commit", "-q", "--allow-empty", "-m", "B");
    const b = git(copy, "rev-parse", "HEAD");
    git(copy, "commit-graph", "write", "--reachable");
    forgeParent(join(copy, ".git/objects/info/commit-graph"), b, a);
    // Through git in the copy, the forged graph says A is B's ancestor.
    expect(() => git(copy, "merge-base", "--is-ancestor", a, b)).not.toThrow();
    const repo = await crewRepo(scratch);
    // A comes in first (HEAD on it), then B.
    git(copy, "checkout", "-q", "main");
    expect(await importCopy(copy, repo, { maxBytes: 10_000_000 })).toMatchObject({ ok: true, head: a });
    git(copy, "checkout", "-q", "other");
    expect(await importCopy(copy, repo, { maxBytes: 10_000_000 })).toMatchObject({ ok: true, head: b });
    expect((await gitIn(repo, ["merge-base", "--is-ancestor", a, b])).code).toBe(1);
  });

  it("refuses a symlink anywhere in .git: a pack folder, a loose object, a ref folder", async () => {
    const other = join(root, "other");
    execFileSync("git", ["clone", "-q", copy, other]);
    const cases: [string, () => void][] = [
      ["objects/pack", () => (rmSync(join(copy, ".git/objects/pack"), { recursive: true }), symlinkSync(join(other, ".git/objects/pack"), join(copy, ".git/objects/pack")))],
      ["a loose object", () => {
        const sha = git(other, "hash-object", "-w", "--stdin");
        void sha;
        mkdirSync(join(copy, ".git/objects/ab"), { recursive: true });
        symlinkSync(join(other, ".git/HEAD"), join(copy, ".git/objects/ab/cdef0123456789abcdef0123456789abcdef01"));
      }],
      ["refs/heads", () => (rmSync(join(copy, ".git/refs/heads"), { recursive: true }), symlinkSync(join(other, ".git/refs/heads"), join(copy, ".git/refs/heads")))],
    ];
    for (const [what, make] of cases) {
      const saved = join(root, "saved-git");
      execFileSync("cp", ["-R", join(copy, ".git"), saved]);
      make();
      await expect(copyGitDir(copy), what).rejects.toThrow(/symlink/);
      rmSync(join(copy, ".git"), { recursive: true, force: true });
      execFileSync("mv", [saved, join(copy, ".git")]);
    }
  });

  it("refuses a .git that points git at another repo or another history", async () => {
    for (const [f, make] of [
      ["commondir", () => writeFileSync(join(copy, ".git/commondir"), "/tmp\n")],
      ["config.worktree", () => writeFileSync(join(copy, ".git/config.worktree"), "[core]\n")],
      ["info/grafts", () => (mkdirSync(join(copy, ".git/info"), { recursive: true }), writeFileSync(join(copy, ".git/info/grafts"), "x\n"))],
      ["worktrees", () => mkdirSync(join(copy, ".git/worktrees/x"), { recursive: true })],
      ["shallow", () => writeFileSync(join(copy, ".git/shallow"), "x\n")],
    ] as [string, () => void][]) {
      make();
      await expect(copyGitDir(copy), f).rejects.toThrow(f);
      rmSync(join(copy, ".git", f), { recursive: true, force: true });
    }
    await expect(copyGitDir(copy)).resolves.toBeTruthy();
  });

  // What a sandboxed run on Linux leaves when Claude Code ends with a sandboxed command still
  // running (seen on a trial, 20 Nov: every test refused for config.worktree).
  it("takes a copy with the empty mount points Claude Code's Linux sandbox leaves, and grades it as clean", async () => {
    sandboxLeftovers(copy);
    await expect(copyGitDir(copy)).resolves.toBeTruthy();
    const all = await readAll();
    expect(all.text).toBe("echo hello\n");
    expect(all.dirty).toEqual([]);
    // The sandbox may make the folders as empty files instead: those too.
    rmSync(join(copy, ".git/worktrees"), { recursive: true });
    writeFileSync(join(copy, ".git/worktrees"), "", { mode: 0o444 });
    rmSync(join(copy, ".github"), { recursive: true });
    writeFileSync(join(copy, ".github"), "", { mode: 0o444 });
    expect((await readAll()).dirty).toEqual([]);
  });

  it("still refuses those mount points with anything in them", async () => {
    for (const [f, make] of [
      ["commondir", () => put(".git/commondir", "\n")],
      ["commondir", () => put(".git/commondir", ".")],
      ["config.worktree", () => put(".git/config.worktree", " ")],
      ["worktrees", () => put(".git/worktrees", "x")],
      ["worktrees", () => writeFileSync(join(copy, ".git/worktrees/.keep"), "")],
      ["worktrees", () => (rmSync(join(copy, ".git/worktrees"), { recursive: true }), symlinkSync("/tmp", join(copy, ".git/worktrees")))],
    ] as [string, () => void][]) {
      sandboxLeftovers(copy);
      make();
      await expect(copyGitDir(copy), f).rejects.toThrow(f);
      for (const p of ["commondir", "config.worktree", "config.worktree.lock", "worktrees", "modules", "glab-cli"]) rmSync(join(copy, ".git", p), { recursive: true, force: true });
      for (const p of [".gitmodules", ".github"]) rmSync(join(copy, p), { recursive: true, force: true });
    }
  });

  it("counts a .gitmodules or .github with something in it, or one the commit has, as a change", async () => {
    sandboxLeftovers(copy);
    put(".gitmodules", "[submodule]\n");
    writeFileSync(join(copy, ".github/x.yml"), "x\n");
    expect((await readAll()).dirty).toEqual([".github/x.yml", ".gitmodules"]);
    // Committed empty, then removed: still a change. (Git refuses a repo with an empty commondir.)
    rmSync(join(copy, ".git/commondir"));
    git(copy, "add", ".gitmodules");
    git(copy, "commit", "-qm", "modules");
    rmSync(join(copy, ".gitmodules"));
    expect((await readAll()).dirty).toContain(".gitmodules");
  });

  it("removes the sandbox's empty leftovers before a run, after which git works in the copy again", async () => {
    sandboxLeftovers(copy);
    writeFileSync(join(copy, ".git/config.lock"), "", { mode: 0o444 });
    // Git refuses a repo with an empty commondir: the agent's next run couldn't use git.
    expect(() => git(copy, "status", "--porcelain")).toThrow(/commondir/);
    mkdirSync(join(copy, ".git/index.lock"));
    // Only what breaks git goes; the harmless ones stay, so Crew doesn't fight the sandbox's mounts.
    expect(await clearSandboxLeftovers(copy)).toEqual([".git/commondir", ".git/config.lock", ".git/config.worktree.lock", ".git/index.lock"]);
    for (const p of [".git/config.worktree", ".git/glab-cli", ".git/modules", ".git/worktrees", ".github", ".gitmodules"]) expect(existsSync(join(copy, p)), p).toBe(true);
    expect(git(copy, "status", "--porcelain")).not.toContain("fatal");
    git(copy, "commit", "-q", "--allow-empty", "-m", "works");
    git(copy, "config", "user.name", "Feeni");
    expect(await clearSandboxLeftovers(copy)).toEqual([]);
  });

  it("removes nothing with content, nothing a commit checked out, and follows no symlink", async () => {
    put(".git/commondir", "/elsewhere\n");
    mkdirSync(join(copy, ".git/worktrees/x"), { recursive: true });
    writeFileSync(join(copy, ".git/config.worktree"), "[core]\n");
    // An empty .gitmodules from a commit is 0644, not the sandbox's 0444.
    writeFileSync(join(copy, ".gitmodules"), "");
    // .github a symlink to an empty folder elsewhere: neither it nor the folder goes.
    const outside = join(root, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(copy, ".github"));
    symlinkSync(outside, join(copy, ".git/modules"));
    expect(await clearSandboxLeftovers(copy)).toEqual([]);
    expect(existsSync(outside)).toBe(true);
    expect(readFileSync(join(copy, ".git/commondir"), "utf8")).toBe("/elsewhere\n");
    // A .git that is a symlink: nothing in it is touched.
    const other = join(root, "other");
    execFileSync("git", ["init", "-q", other]);
    writeFileSync(join(other, ".git/commondir"), "", { mode: 0o444 });
    const linked = join(root, "linked");
    mkdirSync(linked);
    symlinkSync(join(other, ".git"), join(linked, ".git"));
    expect(await clearSandboxLeftovers(linked)).toEqual([]);
    expect(existsSync(join(other, ".git/commondir"))).toBe(true);
  });

  // What Claude Code pins at its start on Linux behind its flags, before any command: Paperclip's
  // hello probe made them in every trial copy on resume (rc.6 on e3, 20 Nov: every test refused
  // for objects/info/alternates before it started).
  it("takes a copy with the empty files and folders Claude Code pins at its start, at the gate and when graded", async () => {
    sandboxPins(copy);
    expect(await copyConfigProblems(copy)).toEqual([]);
    expect(await copyHead(copy)).toMatch(/^[0-9a-f]{40}$/);
    const all = await readAll();
    expect(all.text).toBe("echo hello\n");
    expect(all.dirty).toEqual([]);
    // Git reads an empty alternates as none.
    expect(git(copy, "status", "--porcelain")).toBe("");
  });

  it("still refuses an alternates or http-alternates with anything in it", async () => {
    for (const [f, text] of [["objects/info/alternates", "\n"], ["objects/info/alternates", "/elsewhere/objects\n"], ["objects/info/http-alternates", "https://example.invalid/objects\n"]]) {
      sandboxPins(copy);
      put(`.git/${f}`, text!);
      await expect(copyGitDir(copy), f).rejects.toThrow(f!);
      for (const p of ["objects/info/alternates", "objects/info/http-alternates", "remotes", "branches", "info/.claude-sandbox-noreplace", "objects/info/.claude-sandbox-noreplace", "objects/info/commit-graphs"]) rmSync(join(copy, ".git", p), { recursive: true, force: true });
    }
    // A folder there, even empty, isn't the file git reads: refused.
    mkdirSync(join(copy, ".git/objects/info/alternates"), { recursive: true });
    writeFileSync(join(copy, ".git/objects/info/alternates/x"), "");
    await expect(copyGitDir(copy)).rejects.toThrow(/alternates/);
  });

  it("leaves the start pins alone before a run: they don't break git", async () => {
    sandboxPins(copy);
    expect(await clearSandboxLeftovers(copy)).toEqual([]);
    expect(existsSync(join(copy, ".git/objects/info/alternates"))).toBe(true);
    expect(git(copy, "status", "--porcelain")).toBe("");
    git(copy, "commit", "-q", "--allow-empty", "-m", "works");
  });

  // Whatever Claude Code's flags pin next: an empty file or folder can't point git anywhere.
  it("takes a fresh copy with every placeholder seen, empty ones at every path that points git elsewhere, and new ones", async () => {
    const elsewhere = ["commondir", "config.worktree", "info/grafts", "worktrees", "objects/info/alternates", "objects/info/http-alternates", "shallow"];
    // A fresh copy, made as makeOwnCopy does: a clone of the shared clone, origin set back.
    const shared = join(root, "shared");
    execFileSync("git", ["clone", "-q", copy, shared]);
    for (const kind of ["file", "folder"] as const) {
      rmSync(copy, { recursive: true, force: true });
      execFileSync("git", ["clone", "-q", "--no-hardlinks", shared, copy]);
      git(copy, "remote", "set-url", "origin", URL);
      git(copy, "config", "user.name", "Feeni");
      // The mount points a cut-off run leaves, then what the tester saw at the start (it makes
      // glab-cli a folder where the mount point was a file).
      sandboxLeftovers(copy);
      sandboxPins(copy);
      for (const f of elsewhere) {
        const full = join(copy, ".git", f);
        rmSync(full, { recursive: true, force: true });
        mkdirSync(join(full, ".."), { recursive: true });
        if (kind === "file") writeFileSync(full, "", { mode: 0o444 });
        else mkdirSync(full);
      }
      // From the binary, not seen on a run yet: http-alternates as a mount point. Then invented:
      // what a later flag might pin.
      if (!existsSync(join(copy, ".git/objects/info/http-alternates"))) writeFileSync(join(copy, ".git/objects/info/http-alternates"), "", { mode: 0o444 });
      writeFileSync(join(copy, ".git/claude-future-pin"), "", { mode: 0o444 });
      mkdirSync(join(copy, ".git/refs/.claude-sandbox-noreplace"));
      mkdirSync(join(copy, ".git/objects/pack/.claude-future"), { recursive: true });
      writeFileSync(join(copy, ".git/objects/info/future-pin"), "");
      expect(await copyConfigProblems(copy), kind).toEqual([]);
      expect(await copyHead(copy), kind).toMatch(/^[0-9a-f]{40}$/);
      const all = await readAll();
      expect(all.text, kind).toBe("echo hello\n");
      expect(all.dirty, kind).toEqual([]);
      // After the gate's cleanup, git works in it.
      await clearSandboxLeftovers(copy);
      git(copy, "commit", "-q", "--allow-empty", "-m", "works");
    }
    // Still refused: content in any of them, a symlink, or a special file.
    put(".git/shallow", "0000000000000000000000000000000000000000\n");
    await expect(copyGitDir(copy)).rejects.toThrow(/shallow/);
    rmSync(join(copy, ".git/shallow"), { recursive: true, force: true });
    symlinkSync("/tmp", join(copy, ".git/claude-future-link"));
    await expect(copyGitDir(copy)).rejects.toThrow(/symlink/);
    rmSync(join(copy, ".git/claude-future-link"));
    execFileSync("mkfifo", [join(copy, ".git/claude-future-fifo")]);
    await expect(copyGitDir(copy)).rejects.toThrow(/isn't a file/);
  });

  it("removes only what breaks git, and nothing behind a symlinked .git", async () => {
    for (const f of ["commondir", "config.lock", "HEAD.lock"]) writeFileSync(join(copy, ".git", f), "", { mode: 0o444 });
    writeFileSync(join(copy, ".git/packed-refs.lock"), "in use\n");
    expect(await clearSandboxLeftovers(copy)).toEqual([".git/HEAD.lock", ".git/commondir", ".git/config.lock"]);
    expect(existsSync(join(copy, ".git/packed-refs.lock"))).toBe(true);
  });

  it("lists objects/info too, where alternates are", async () => {
    sandboxPins(copy);
    const listing = await gitListing(copy);
    expect(listing).toMatch(/^file 0 \d+ objects\/info\/alternates$/m);
    expect(listing).toMatch(/^dir - \d+ objects\/info\/\.claude-sandbox-noreplace$/m);
  });

  it("lists the copy's .git by name, kind and size for the trial report, without contents", async () => {
    sandboxLeftovers(copy);
    put(".git/commondir", "/elsewhere\n");
    const listing = await gitListing(copy);
    expect(listing).toContain("file 11 644 commondir");
    expect(listing).toMatch(/^file 0 444 config\.worktree$/m);
    expect(listing).toMatch(/^dir - \d+ worktrees$/m);
    expect(listing).not.toContain("/elsewhere");
    expect(await gitListing(join(root, "nowhere"))).toBe("(no .git to list)");
  });

  it("refuses a delta that declares a huge result, before git unpacks anything (a delta bomb)", async () => {
    const bomb = deltaBomb(2 ** 30);
    expect(bomb.length).toBeLessThan(200);
    expect(packProblem(bomb)).toMatch(/delta declares 1073741824 bytes/);
    expect(packProblem(deltaBomb(10))).toBeNull();
    // In a copy, a pack like that stops the import before any git run reads it.
    writeFileSync(join(copy, ".git/objects/pack", `pack-${"a".repeat(40)}.pack`), bomb);
    expect(await importCopy(copy, await crewRepo(scratch), { maxBytes: 10_000_000 })).toMatchObject({ ok: false, reason: expect.stringMatching(/delta declares/) });
  });

  it("refuses an object that declares more than the cap, and a pack that isn't one", () => {
    const body = deflateSync(Buffer.alloc(16));
    const big = Buffer.concat([pack(1), Buffer.from([0xb0, 0x80, 0x80, 0x80, 0x40]), body, Buffer.alloc(20)]);
    expect(packProblem(big)).toMatch(/declares/);
    expect(packProblem(Buffer.from("not a pack at all, not at all, not at all"))).toMatch(/isn't a git pack/);
  });

  it("snapshots only loose objects and packs, each a plain file, never objects/info", async () => {
    const objects = join(copy, ".git/objects");
    mkdirSync(join(objects, "info"), { recursive: true });
    writeFileSync(join(objects, "info/alternates"), "/elsewhere/objects\n");
    const dest = join(root, "snap");
    mkdirSync(dest);
    await snapshotObjects(objects, dest);
    expect(existsSync(join(dest, "info"))).toBe(false);
    expect(existsSync(join(dest, git(copy, "rev-parse", "HEAD").slice(0, 2)))).toBe(true);
    // A loose object swapped for a symlink to another repo's file isn't followed.
    const head = git(copy, "rev-parse", "HEAD");
    const loose = join(objects, head.slice(0, 2), head.slice(2));
    rmSync(loose);
    symlinkSync("/etc/hosts", loose);
    const dest2 = join(root, "snap2");
    mkdirSync(dest2);
    await expect(snapshotObjects(objects, dest2)).rejects.toThrow();
  });

  it("refuses a copy's history that is too big to take in", async () => {
    writeFileSync(join(copy, "big.bin"), randomBytes(300_000));
    git(copy, "add", "big.bin");
    git(copy, "commit", "-qm", "big");
    expect(await importCopy(copy, await crewRepo(scratch), { maxBytes: 50_000 })).toMatchObject({ ok: false, reason: expect.stringMatching(/packed/) });
  });

  it("reads HEAD as files: a branch, a packed ref, a detached commit; never outside .git", async () => {
    const head = git(copy, "rev-parse", "HEAD");
    expect(await copyHead(copy)).toBe(head);
    git(copy, "pack-refs", "--all");
    expect(existsSync(join(copy, ".git/refs/heads/main"))).toBe(false);
    expect(await copyHead(copy)).toBe(head);
    git(copy, "checkout", "-q", "--detach");
    expect(await copyHead(copy)).toBe(head);
    for (const bad of ["ref: refs/../../../etc/passwd", "ref: HEAD", "ref: refs/heads/x.lock", "nonsense"]) {
      writeFileSync(join(copy, ".git/HEAD"), `${bad}\n`);
      await expect(copyHead(copy), bad).rejects.toThrow();
    }
    writeFileSync(join(copy, ".git/HEAD"), "ref: refs/heads/main\n");
    mkdirSync(join(copy, ".git/refs/heads"), { recursive: true });
    symlinkSync("/etc/hosts", join(copy, ".git/refs/heads/main"));
    await expect(copyHead(copy)).rejects.toThrow(/symlink/);
  });

  it("finds new, changed, re-moded and removed files without git, and leaves .git and .claude out", async () => {
    writeFileSync(join(copy, "new.txt"), "n");
    writeFileSync(join(copy, "README.md"), "changed\n");
    chmodSync(join(copy, "hello.sh"), 0o644);
    mkdirSync(join(copy, ".claude"));
    writeFileSync(join(copy, ".claude/x"), "x");
    symlinkSync("/etc", join(copy, "link"));
    expect((await readAll()).dirty).toEqual(["README.md", "hello.sh", "link", "new.txt"]);
    rmSync(join(copy, "README.md"));
    expect((await readAll()).dirty).toContain("README.md");
  });

  it("names every git setting Crew didn't make, read from the file", async () => {
    expect(await copyConfigProblems(copy)).toEqual([]);
    for (const [text, says] of [
      [`[filter "x"]\n\tsmudge = sh\n`, '[filter "x"]'],
      [`[url "ext::sh -c touch% x"]\n\tinsteadOf = /tmp\n`, "[url"],
      ["[include]\n\tpath = /tmp/x\n", "[include]"],
      ['[includeIf "gitdir:/"]\n\tpath = /tmp/x\n', "[includeif"],
      ["[core]\n\tworktree = /\n", "core.worktree"],
      ["[core]\n\tfsmonitor = sh\n", "core.fsmonitor"],
      ["[core]\n\thooksPath = /tmp\n", "core.hookspath"],
      ["[protocol]\n\tallow = always\n", "[protocol]"],
      ['[remote "origin"]\n\tpushurl = https://github.com/x/photon-scan.git\n', 'remote "origin".pushurl'],
    ] as [string, string][]) {
      const before = execFileSync("cat", [join(copy, ".git/config")], { encoding: "utf8" });
      config(text);
      expect((await copyConfigProblems(copy)).join("; "), text).toContain(says);
      writeFileSync(join(copy, ".git/config"), before);
    }
    git(copy, "remote", "set-url", "origin", "https://github.com/example-org/photon-scan.git");
    expect(await copyConfigProblems(copy)).toEqual([expect.stringContaining("origin isn't crew-sandbox")]);
    // safety (part 1): an opened repo's copy passes only when the caller names that repo.
    expect(await copyConfigProblems(copy, { workRepo: "example-org/photon-scan" })).toEqual([]);
    expect(await copyConfigProblems(copy, { workRepo: "example-org/cashbook" })).toEqual([expect.stringContaining("origin isn't crew-sandbox or example-org/cashbook")]);
    expect(await copyConfigProblems(copy, { workRepo: null })).toEqual([expect.stringContaining("origin isn't crew-sandbox")]);
  });
});

/** Rewrites a commit's first parent in a commit-graph file, as an agent could (it's in .git). */
/**
 * The mount points Claude Code 2.1.329's Linux sandbox makes in a repo for its write-denied
 * paths that don't exist yet, as its sandbox-runtime does (read from the binary): each first
 * missing part as an empty file opened "wx" with mode 0444, or an empty folder (it falls back to
 * one, and uses one where other denied paths lie below). Its deny list for the working folder:
 * .git/{hooks,config,config.lock,config.worktree,config.worktree.lock,commondir,worktrees,
 * modules,info/exclude,glab-cli}, .gitmodules, .github. hooks, config and info/exclude exist in
 * a copy already. config.lock is left out here: git itself refuses to write config while it exists.
 */
function sandboxLeftovers(copy: string) {
  const file = (p: string) => writeFileSync(join(copy, p), "", { mode: 0o444, flag: "wx" });
  for (const p of [".git/commondir", ".git/config.worktree", ".git/config.worktree.lock", ".git/glab-cli", ".gitmodules"]) file(p);
  for (const p of [".git/worktrees", ".git/modules", ".github"]) mkdirSync(join(copy, p));
}

/**
 * A trial copy's .git as the tester captured it on Linux (e3, 20 Nov 07:49, Claude Code 2.1.329,
 * umask 002), after Paperclip's hello probe and before the run, beside what git clone makes:
 * config.worktree and objects/info/alternates as empty 0664 files; worktrees, glab-cli, branches
 * and remotes as empty folders; one empty .claude-sandbox-noreplace folder each in info,
 * objects/info and objects/info/commit-graphs. Made over whatever is there.
 */
function sandboxPins(copy: string) {
  const fresh = (p: string) => (rmSync(join(copy, ".git", p), { recursive: true, force: true }), join(copy, ".git", p));
  for (const p of ["config.worktree", "objects/info/alternates"]) {
    mkdirSync(join(copy, ".git", p, ".."), { recursive: true });
    writeFileSync(fresh(p), "", { flag: "wx" });
    chmodSync(join(copy, ".git", p), 0o664);
  }
  for (const p of ["worktrees", "glab-cli", "branches", "remotes"]) mkdirSync(fresh(p), { mode: 0o775 });
  for (const p of ["info", "objects/info", "objects/info/commit-graphs"]) mkdirSync(join(copy, ".git", p, ".claude-sandbox-noreplace"), { recursive: true, mode: 0o775 });
}

function forgeParent(file: string, commit: string, parent: string) {
  const buf = readFileSync(file);
  const chunks = buf[6]!;
  const at = (id: string) => {
    for (let i = 0; i < chunks; i++) {
      const o = 8 + i * 12;
      if (buf.toString("latin1", o, o + 4) === id) return Number(buf.readBigUInt64BE(o + 4));
    }
    throw new Error(`no ${id} chunk`);
  };
  const oidl = at("OIDL");
  const cdat = at("CDAT");
  const n = (cdat - oidl) / 20;
  const index = (sha: string) => {
    for (let i = 0; i < n; i++) if (buf.toString("hex", oidl + i * 20, oidl + i * 20 + 20) === sha) return i;
    throw new Error(`${sha} not in the graph`);
  };
  buf.writeUInt32BE(index(parent), cdat + index(commit) * 36 + 20);
  chmodSync(file, 0o644);
  writeFileSync(file, buf);
}

const pack = (count: number) => {
  const h = Buffer.alloc(12);
  h.write("PACK", 0, "latin1");
  h.writeUInt32BE(2, 4);
  h.writeUInt32BE(count, 8);
  return h;
};
const varint = (n: number) => {
  const out: number[] = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
};

/** A two-object pack: a 1-byte blob, then a delta on it that declares `result` bytes. */
function deltaBomb(result: number): Buffer {
  const blob = deflateSync(Buffer.from("a"));
  const base = createHash("sha1").update("blob 1\0a").digest();
  const delta = Buffer.concat([varint(1), varint(result), Buffer.from([0x01, 0x78])]);
  const body = Buffer.concat([pack(2), Buffer.from([0x31]), blob, Buffer.from([0x70 | delta.length]), base, deflateSync(delta)]);
  return Buffer.concat([body, createHash("sha1").update(body).digest()]);
}
