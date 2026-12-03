// withRepoFiles' unpack: git archive | tar, decided only once both have closed.
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { unpack, withRepoFiles } from "./repo-files.ts";

/** A child process whose close the test fires, in the order it chooses. */
function fakeChild() {
  const c = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => boolean };
  c.stdin = new PassThrough();
  c.stdout = new PassThrough();
  c.stderr = new PassThrough();
  c.kill = () => true;
  return c;
}

function fakes() {
  const kids: Record<string, ReturnType<typeof fakeChild>> = {};
  const run = ((cmd: string) => (kids[cmd] = fakeChild())) as unknown as Parameters<typeof unpack>[2];
  return { kids, run };
}

describe("unpack", () => {
  it("succeeds when tar closes before git does (the old check said 'Couldn't unpack the repo: exit 0')", async () => {
    const { kids, run } = fakes();
    const p = unpack("/repo", "/to", run);
    kids.tar!.emit("close", 0);
    kids.git!.emit("close", 0);
    await expect(p).resolves.toBeUndefined();
  });

  it("fails with git's reason when git fails, whatever order they close in", async () => {
    const { kids, run } = fakes();
    const p = unpack("/repo", "/to", run);
    kids.git!.stderr.write("fatal: not a git repository\n");
    kids.tar!.emit("close", 0);
    kids.git!.emit("close", 128);
    await expect(p).rejects.toThrow(/git archive failed: fatal: not a git repository/);
  });

  it("fails when tar fails", async () => {
    const { kids, run } = fakes();
    const p = unpack("/repo", "/to", run);
    kids.git!.emit("close", 0);
    kids.tar!.emit("close", 2);
    await expect(p).rejects.toThrow(/Couldn't unpack the repo: exit 2/);
  });

  it("reads a real repo's files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "weemuu-repo-files-"));
    const git = (...a: string[]) => execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" });
    git("init", "-q");
    writeFileSync(join(dir, "README.md"), "hello\n");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "one");
    const text = await withRepoFiles(dir, async (root) => readFileSync(join(root, "README.md"), "utf8"));
    expect(text).toBe("hello\n");
  });

  it("reads a repo with no commit yet as an empty tree, not a failure", async () => {
    const dir = mkdtempSync(join(tmpdir(), "weemuu-repo-empty-"));
    execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" });
    const names = await withRepoFiles(dir, async (root) => readdirSync(root));
    expect(names).toEqual([]);
  });
});
