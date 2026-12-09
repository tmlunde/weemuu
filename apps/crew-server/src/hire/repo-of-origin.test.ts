import { describe, expect, it } from "vitest";
import { repoOfOrigin } from "./copygit.ts";

describe("repoOfOrigin", () => {
  const conf = (url: string) => `[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://github.com/x/y.git\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n`;
  it("reads the origin's owner/name, whatever its form", () => {
    expect(repoOfOrigin(conf("https://github.com/example-org/earnestio-app.git"))).toBe("example-org/earnestio-app");
    expect(repoOfOrigin(conf("https://github.com/example-org/earnest.io"))).toBe("example-org/earnest.io");
    expect(repoOfOrigin(conf("git@github.com:example-org/api.git"))).toBe("example-org/api");
    expect(repoOfOrigin(conf("/tmp/fake/remotes/ada/weemuu.git"))).toBe("ada/weemuu");
  });
  it("is null with no origin or an odd one", () => {
    expect(repoOfOrigin("[core]\n\tbare = false\n")).toBeNull();
    expect(repoOfOrigin(conf("weird"))).toBeNull();
  });
});

describe("headOnly", () => {
  it("reads HEAD in a folder with worktrees, which a hand-in still refuses, with how to clear them", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const { headOnly, copyGitDir } = await import("./copygit.ts");
    const dir = mkdtempSync(join(tmpdir(), "head-only-"));
    mkdirSync(join(dir, ".git/refs/heads/ear-1"), { recursive: true });
    mkdirSync(join(dir, ".git/objects"), { recursive: true });
    mkdirSync(join(dir, ".git/worktrees/wt1"), { recursive: true });
    writeFileSync(join(dir, ".git/HEAD"), "ref: refs/heads/ear-1/fix-verify\n");
    writeFileSync(join(dir, ".git/refs/heads/ear-1/fix-verify"), `${"b".repeat(40)}\n`);
    expect(await headOnly(dir)).toBe("b".repeat(40));
    await expect(copyGitDir(dir)).rejects.toThrow(/has worktrees, .*git worktree remove --force <path>; then git worktree prune/);
  });
});
