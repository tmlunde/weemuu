// A chat's files: a plain copy of the clone's default branch (no .git), 0750, made again only
// when the branch moves; the commit it holds is noted beside it, not in it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { createReadFiles, readFilesPath } from "./read-files.ts";

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@crew.invalid", ...args], { encoding: "utf8" }).trim();

describe("a chat's read files", () => {
  let root = "";
  let clone = "";
  beforeEach(() => {
    root = shortTempDir("crew-rf-");
    const src = join(root, "src");
    execFileSync("git", ["init", "-q", "-b", "main", src]);
    writeFileSync(join(src, "index.html"), "<title>Oldbox</title>");
    git(src, "add", ".");
    git(src, "commit", "-qm", "one");
    clone = join(root, "clone");
    execFileSync("git", ["clone", "-q", "--no-checkout", src, clone]);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("holds the default branch's files, no .git, 0750; again only when the branch moves", async () => {
    const data = join(root, "data");
    let unpacks = 0;
    const rf = createReadFiles({ dataDir: data, unpack: async (dir, to) => {
        unpacks++;
        execFileSync("sh", ["-c", `git -C "${dir}" archive HEAD | tar -x -C "${to}"`]);
      },
    });
    const dir = (await rf.forChat("Example-Org/Oldbox", clone))!;
    expect(dir).toBe(readFilesPath(data, "example-org/oldbox"));
    expect(readFileSync(join(dir, "index.html"), "utf8")).toBe("<title>Oldbox</title>");
    expect(existsSync(join(dir, ".git"))).toBe(false);
    expect(statSync(dir).mode & 0o777).toBe(0o750);
    expect(statSync(join(data, "work", "files", "example-org")).mode & 0o777).toBe(0o750);
    expect(readFileSync(`${dir}.head`, "utf8").trim()).toBe(git(clone, "rev-parse", "HEAD"));
    await rf.forChat("example-org/oldbox", clone);
    expect(unpacks).toBe(1);
    // The branch moves: made again.
    const src = join(root, "src");
    writeFileSync(join(src, "index.html"), "<title>Oldbox 2</title>");
    git(src, "commit", "-qam", "two");
    git(clone, "fetch", "-q", "origin");
    git(clone, "update-ref", "refs/heads/main", "refs/remotes/origin/main");
    await rf.forChat("example-org/oldbox", clone);
    expect(unpacks).toBe(2);
    expect(readFileSync(join(dir, "index.html"), "utf8")).toBe("<title>Oldbox 2</title>");
  });
});
