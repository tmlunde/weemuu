// Weemuu's work clone of an opened repo: made from GitHub (here a local repo standing in), with
// the real https origin only, no checkout; fetched before a new plan branch, its default branch
// following GitHub's; plan branches untouched. Without a token (the yes taken back) it isn't made.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { shortTempDir } from "../test-helpers.ts";
import { startStepCopy } from "./integrate.ts";
import { createWorkClones, openWorkFolders, workClonePath } from "./work-clone.ts";

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@crew.invalid", ...args], { encoding: "utf8" }).trim();

describe("Weemuu's work clone of an opened repo", () => {
  let root = "";
  let github = "";
  let open = true;
  const tokens: string[] = [];
  const make = () =>
    createWorkClones({
      dataDir: join(root, "data"),
      forbidden: [join(root, "weemuu")],
      token: async (repo) => (tokens.push(repo), open ? new Secret("ghs_test") : null),
      remoteUrl: () => github,
    });
  beforeEach(() => {
    root = shortTempDir("crew-work-");
    mkdirSync(join(root, "weemuu"));
    github = join(root, "github-cashbook");
    execFileSync("git", ["init", "-q", "-b", "main", github]);
    writeFileSync(join(github, "README.md"), "# cashbook\n");
    git(github, "add", ".");
    git(github, "commit", "-qm", "init");
    open = true;
    tokens.length = 0;
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("is made under <data>/work/github/<owner>/<name> with the real origin and no checkout", async () => {
    const wc = make();
    const r = await wc.ready("Example-Org/CashBook");
    const dir = workClonePath(join(root, "data"), "example-org/cashbook");
    expect(r).toEqual({ ok: true, dir: expect.stringMatching(/work\/github\/example-org\/cashbook$/) });
    expect(dir).toBe(join(root, "data", "work", "github", "example-org", "cashbook"));
    expect(git(dir, "remote", "get-url", "--all", "origin")).toBe("https://github.com/example-org/cashbook.git");
    expect(git(dir, "remote")).toBe("origin");
    expect(git(dir, "rev-parse", "main")).toBe(git(github, "rev-parse", "main"));
    expect(existsSync(join(dir, "README.md"))).toBe(false);
    expect(tokens).toEqual(["Example-Org/CashBook"]);
    // Nothing of the token is left in the clone's settings.
    expect(execFileSync("cat", [join(dir, ".git", "config")], { encoding: "utf8" })).not.toContain("ghs_test");
  });

  it("makes <data>/work/github and its owner folder 0750, and repairs a 0700 one: under the agent user's ACL, 0700 shuts it out", async () => {
    const owner = join(root, "data", "work", "github", "example-org");
    mkdirSync(owner, { recursive: true, mode: 0o700 });
    chmodSync(owner, 0o700);
    chmodSync(join(root, "data", "work", "github"), 0o700);
    expect((await make().ready("example-org/cashbook")).ok).toBe(true);
    expect(statSync(owner).mode & 0o777).toBe(0o750);
    expect(statSync(join(root, "data", "work", "github")).mode & 0o777).toBe(0o750);
    // Clones made before: opened at start-up, without a fetch.
    chmodSync(owner, 0o700);
    await openWorkFolders(join(root, "data"));
    expect(statSync(owner).mode & 0o777).toBe(0o750);
  });

  it("fetches before a new plan branch: main follows GitHub's, plan branches stay", async () => {
    const wc = make();
    const first = await wc.ready("example-org/cashbook");
    if (!first.ok) throw new Error(first.reason);
    const copy = join(root, "copy");
    mkdirSync(copy);
    await startStepCopy({ shared: first.dir, copyDir: copy, branch: "plan/0a1b2c3d", agentId: "duuni", workRepo: "example-org/cashbook" });
    const planTip = git(first.dir, "rev-parse", "plan/0a1b2c3d");
    writeFileSync(join(github, "CHANGELOG.md"), "1\n");
    git(github, "add", ".");
    git(github, "commit", "-qm", "on GitHub");
    // Not asked to fetch: as it was.
    await wc.ready("example-org/cashbook");
    expect(git(first.dir, "rev-parse", "main")).not.toBe(git(github, "rev-parse", "main"));
    await wc.ready("example-org/cashbook", { fetch: true });
    expect(git(first.dir, "rev-parse", "main")).toBe(git(github, "rev-parse", "main"));
    expect(git(first.dir, "rev-parse", "plan/0a1b2c3d")).toBe(planTip);
    // A new plan branch starts from GitHub's main now.
    await startStepCopy({ shared: first.dir, copyDir: copy, branch: "plan/0b0b0b0b", agentId: "duuni", workRepo: "example-org/cashbook" });
    expect(git(copy, "rev-parse", "HEAD")).toBe(git(github, "rev-parse", "main"));
    // After a merge, too.
    writeFileSync(join(github, "CHANGELOG.md"), "2\n");
    git(github, "commit", "-qam", "merged");
    await wc.fetchAfterMerge("example-org/cashbook");
    expect(git(first.dir, "rev-parse", "main")).toBe(git(github, "rev-parse", "main"));
  });

  it("isn't made without the work yes, and refuses a clone that was changed", async () => {
    open = false;
    const wc = make();
    expect(await wc.ready("example-org/cashbook")).toMatchObject({ ok: false, reason: expect.stringContaining("isn't open for work") });
    expect(existsSync(join(root, "data", "work", "github", "example-org", "cashbook"))).toBe(false);
    open = true;
    const r = await wc.ready("example-org/cashbook");
    if (!r.ok) throw new Error(r.reason);
    git(r.dir, "remote", "set-url", "origin", "https://github.com/tmlunde/crew-sandbox.git");
    expect(await wc.check("example-org/cashbook")).toMatchObject({ ok: false, reason: expect.stringContaining("not example-org/cashbook") });
    // Another repo's folder is never this one's.
    const other = join(root, "data", "work", "github", "example-org", "other");
    symlinkSync(r.dir, other);
    expect(await wc.ready("example-org/other")).toMatchObject({ ok: false, reason: expect.stringContaining("isn't a plain folder") });
    // A fetch after a merge never makes one.
    await wc.fetchAfterMerge("example-org/never");
    expect(existsSync(join(root, "data", "work", "github", "example-org", "never"))).toBe(false);
  });
});
