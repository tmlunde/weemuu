import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultSandboxDir, githubRepoOfUrl, isInside, remoteProblem } from "@workforce/shared/sandbox";
import { checkSandbox, isAllowedOrigin, isSandboxOrigin, makeOwnCopy, ownCopyPath, SANDBOX_REPO, sandboxPath, workDirChecker } from "./sandbox.ts";

const URL = "https://github.com/tmlunde/crew-sandbox.git";

describe("which remotes are crew-sandbox", () => {
  it("accepts the sandbox over https and ssh, with or without .git", () => {
    expect(SANDBOX_REPO).toBe("tmlunde/crew-sandbox");
    for (const url of [
      "https://github.com/tmlunde/crew-sandbox",
      URL,
      "https://github.com/TMLunde/Crew-Sandbox.git",
      "git@github.com:tmlunde/crew-sandbox.git",
      "ssh://git@github.com/tmlunde/crew-sandbox.git",
    ]) {
      expect(isSandboxOrigin(url), url).toBe(true);
    }
  });

  it("refuses every other repo, including look-alikes and real ones", () => {
    for (const url of [
      "https://github.com/example-org/photon-scan.git",
      "https://github.com/tmlunde/crew-sandbox-old.git",
      "https://github.com/someone/crew-sandbox.git",
      "https://evil.example/tmlunde/crew-sandbox.git",
      "https://github.com.evil.example/tmlunde/crew-sandbox.git",
      "https://github.com/tmlunde/crew-sandbox/../photon-map.git",
      "/Users/me/crew-sandbox",
      "",
    ]) {
      expect(isSandboxOrigin(url), url).toBe(false);
    }
  });

  it("needs only origin, and every fetch and push URL of it on the sandbox", () => {
    expect(remoteProblem({ remotes: ["origin"], fetchUrls: [URL], pushUrls: [URL] })).toBeNull();
    expect(remoteProblem({ remotes: ["origin", "up"], fetchUrls: [URL], pushUrls: [URL] })).toContain("other remotes (up)");
    expect(remoteProblem({ remotes: [], fetchUrls: [], pushUrls: [] })).toBe("it has no origin remote");
    expect(remoteProblem({ remotes: ["origin"], fetchUrls: [URL, "https://github.com/example-org/print-shop.git"], pushUrls: [URL] })).toContain("print-shop");
    expect(remoteProblem({ remotes: ["origin"], fetchUrls: [URL], pushUrls: ["git@github.com:example-org/photon-scan.git"] })).toContain("photon-scan");
  });
});

// safety (plan "Duuni works like Claude Code", part 1): where a Weemuu may work is crew-sandbox, or
// a repo the owner opened for work, named by the caller after it read that yes; nothing else.
describe("which remotes a Weemuu may work on", () => {
  const OPEN = "example-org/cashbook";
  it("passes crew-sandbox and an opened repo, over https and ssh, any case", () => {
    for (const url of [URL, "https://github.com/example-org/cashbook.git", "git@github.com:Example-Org/CashBook.git", "https://github.com/example-org/cashbook"]) {
      expect(isAllowedOrigin(url, ["tmlunde/crew-sandbox", OPEN]), url).toBe(true);
    }
    expect(githubRepoOfUrl("git@github.com:Example-Org/CashBook.git")).toBe("example-org/cashbook");
  });

  it("refuses any other origin, look-alikes, and an opened repo once it isn't named any more", () => {
    for (const url of [
      "https://github.com/example-org/cashbook-old.git",
      "https://github.com/someone/cashbook.git",
      "https://evil.example/example-org/cashbook.git",
      "https://github.com.evil.example/example-org/cashbook.git",
      "https://github.com/example-org/cashbook/../weemuu.git",
      "https://github.com/example-org/weemuu.git",
      "/Users/me/cashbook",
      "",
    ]) {
      expect(isAllowedOrigin(url, ["tmlunde/crew-sandbox", OPEN]), url).toBe(false);
    }
    // The yes taken back: the caller names crew-sandbox only, and the repo is refused.
    expect(isAllowedOrigin("https://github.com/example-org/cashbook.git", ["tmlunde/crew-sandbox"])).toBe(false);
    expect(isAllowedOrigin("https://github.com/example-org/cashbook.git", [])).toBe(false);
  });

  it("a work clone's remotes must all be its own repo: not crew-sandbox, not another", () => {
    const CC = "https://github.com/example-org/cashbook.git";
    expect(remoteProblem({ remotes: ["origin"], fetchUrls: [CC], pushUrls: [CC] }, OPEN)).toBeNull();
    expect(remoteProblem({ remotes: ["origin"], fetchUrls: [URL], pushUrls: [URL] }, OPEN)).toContain("not example-org/cashbook");
    expect(remoteProblem({ remotes: ["origin"], fetchUrls: [CC], pushUrls: ["git@github.com:example-org/other.git"] }, OPEN)).toContain("other");
    expect(remoteProblem({ remotes: ["origin", "up"], fetchUrls: [CC], pushUrls: [CC] }, OPEN)).toContain("other remotes (up)");
    // Without a repo, it is crew-sandbox as before.
    expect(remoteProblem({ remotes: ["origin"], fetchUrls: [CC], pushUrls: [CC] })).toContain("not tmlunde/crew-sandbox");
  });
});

describe("where the sandbox is", () => {
  it("defaults to the user's data folder, outside Crew's repo", () => {
    expect(defaultSandboxDir({}, "/home/ann")).toBe("/home/ann/.local/share/crew/crew-sandbox");
    expect(defaultSandboxDir({ XDG_DATA_HOME: "/data/ann" }, "/home/ann")).toBe("/data/ann/crew/crew-sandbox");
    expect(defaultSandboxDir({ XDG_DATA_HOME: "relative/ignored" }, "/home/ann")).toBe("/home/ann/.local/share/crew/crew-sandbox");
    expect(sandboxPath(undefined, "/srv/crew", {}, "/home/ann")).toBe("/home/ann/.local/share/crew/crew-sandbox");
    expect(sandboxPath("  ", "/srv/crew", {}, "/home/ann")).toBe("/home/ann/.local/share/crew/crew-sandbox");
  });

  it("takes a relative CREW_SANDBOX_DIR from the repo root", () => {
    expect(sandboxPath("../sandbox", "/srv/crew", {}, "/home/ann")).toBe("/srv/sandbox");
    expect(sandboxPath("/opt/crew-sandbox", "/srv/crew", {}, "/home/ann")).toBe("/opt/crew-sandbox");
  });

  it("knows inside from beside", () => {
    expect(isInside("/srv/crew/.data/x", "/srv/crew")).toBe(true);
    expect(isInside("/srv/crew", "/srv/crew")).toBe(true);
    expect(isInside("/srv/crew-sandbox", "/srv/crew")).toBe(false);
    expect(isInside("/srv", "/srv/crew")).toBe(false);
  });
});

describe("checking the sandbox folder", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "crew-sandbox-test-")));
  const crewRepo = join(root, "crew");
  mkdirSync(crewRepo);
  const opts = { forbidden: [crewRepo] };
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const g = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args]);
  const repo = (name: string, origin: string | null, parent = root) => {
    const dir = join(parent, name);
    mkdirSync(dir, { recursive: true });
    execFileSync("git", ["init", "-q", dir]);
    if (origin) g(dir, "remote", "add", "origin", origin);
    return dir;
  };

  it("passes a clone of crew-sandbox, and returns its real path", async () => {
    const dir = repo("good", "git@github.com:tmlunde/crew-sandbox.git");
    expect(await checkSandbox(dir, opts)).toEqual({ ok: true, dir });
    const link = join(root, "link");
    symlinkSync(dir, link);
    expect(await checkSandbox(link, opts)).toEqual({ ok: true, dir });
  });

  it("refuses with a reason the owner can act on", async () => {
    expect(await checkSandbox(undefined, opts)).toEqual({ ok: false, reason: "No sandbox folder. Run `pnpm sandbox` to clone tmlunde/crew-sandbox." });
    expect(await checkSandbox("relative/path", opts)).toMatchObject({ ok: false, reason: expect.stringContaining("full path") });
    expect(await checkSandbox(join(root, "missing"), opts)).toMatchObject({ ok: false, reason: expect.stringContaining("doesn't exist") });
    const file = join(root, "file");
    writeFileSync(file, "x");
    expect(await checkSandbox(file, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("isn't a folder") });
    const plain = join(root, "plain");
    mkdirSync(plain);
    expect(await checkSandbox(plain, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("isn't a git repo") });
    expect(await checkSandbox(repo("no-origin", null), opts)).toMatchObject({ ok: false, reason: expect.stringContaining("no origin") });
    expect(await checkSandbox(repo("real", "https://github.com/example-org/photon-scan.git"), opts)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("points at https://github.com/example-org/photon-scan.git, not tmlunde/crew-sandbox"),
    });
  });

  it("refuses a clone that pushes, fetches or rewrites to somewhere else, or has another remote", async () => {
    const push = repo("push", URL);
    g(push, "remote", "set-url", "--push", "origin", "git@github.com:example-org/photon-scan.git");
    expect(await checkSandbox(push, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("photon-scan") });

    const second = repo("second", URL);
    g(second, "remote", "set-url", "--add", "origin", "https://github.com/example-org/print-shop.git");
    expect(await checkSandbox(second, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("print-shop") });

    const other = repo("other", URL);
    g(other, "remote", "add", "up", "https://github.com/example-org/print-shop.git");
    expect(await checkSandbox(other, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("other remotes (up)") });

    const rewritten = repo("rewritten", URL);
    g(rewritten, "config", "url.https://github.com/example-org/photon-map.git.insteadOf", URL);
    expect(await checkSandbox(rewritten, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("photon-map") });

    const pushRewritten = repo("push-rewritten", URL);
    g(pushRewritten, "config", "url.git@github.com:example-org/photon-map.git.pushInsteadOf", URL);
    expect(await checkSandbox(pushRewritten, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("photon-map") });
  });

  it("refuses a sandbox inside Crew's repo, or one that holds it", async () => {
    const inside = repo(join(".data", "crew-sandbox"), URL, crewRepo);
    expect(await checkSandbox(inside, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("inside Weemuu's own folder") });
    const around = repo("around", URL);
    expect(await checkSandbox(around, { forbidden: [join(around, "crew")] })).toMatchObject({ ok: false, reason: expect.stringContaining("holds it") });
  });

  it("refuses a folder inside another repo, even if that repo is the sandbox", async () => {
    const dir = repo("outer", URL);
    const inner = join(dir, "sub");
    mkdirSync(inner);
    expect(await checkSandbox(inner, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("top folder") });
  });

  it("gives each agent its own copy, cloned from the shared sandbox, origin back on crew-sandbox", async () => {
    const shared = repo("shared", URL);
    writeFileSync(join(shared, "README.md"), "# crew-sandbox\n");
    g(shared, "add", "-A");
    execFileSync("git", ["-C", shared, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "init"]);
    const checked = await checkSandbox(shared, opts);
    if (!checked.ok) throw new Error(checked.reason);
    const dataDir = join(root, "data");
    const copy = await makeOwnCopy({ source: checked.dir, dataDir, agentId: "a1", name: "Sol", forbidden: opts.forbidden });
    expect(copy).toEqual({ ok: true, dir: join(dataDir, "sandboxes", "a1") });
    const dir = join(dataDir, "sandboxes", "a1");
    expect(execFileSync("git", ["-C", dir, "remote", "get-url", "origin"]).toString().trim()).toBe(URL);
    expect(execFileSync("git", ["-C", dir, "config", "user.name"]).toString().trim()).toBe("Sol");
    expect(execFileSync("git", ["-C", dir, "log", "--oneline"]).toString()).toContain("init");
    // Again: the copy is kept as it is.
    writeFileSync(join(dir, "work.txt"), "in progress");
    expect(await makeOwnCopy({ source: checked.dir, dataDir, agentId: "a1", name: "Sol", forbidden: opts.forbidden })).toEqual({ ok: true, dir });
    expect(execFileSync("git", ["-C", dir, "status", "--porcelain"]).toString()).toContain("work.txt");
    expect(() => ownCopyPath(dataDir, "../a2")).toThrow(/Not an agent id/);
  });

  it("before a start, an agent's folder must be ITS OWN copy: not the shared clone or another agent's", async () => {
    const shared = repo("shared2", URL);
    const dataDir = join(root, "data2");
    for (const id of ["a1", "a2"]) {
      mkdirSync(join(dataDir, "sandboxes"), { recursive: true });
      repo(join("data2", "sandboxes", id), URL);
    }
    const check = workDirChecker(dataDir, opts.forbidden);
    expect(await check("a1", join(dataDir, "sandboxes", "a1"))).toEqual({ ok: true, dir: join(dataDir, "sandboxes", "a1") });
    expect(await check("a1", join(dataDir, "sandboxes", "a2"))).toMatchObject({ ok: false, reason: expect.stringContaining("isn't this agent's own copy") });
    expect(await check("a1", shared)).toMatchObject({ ok: false, reason: expect.stringContaining("isn't this agent's own copy") });
    expect(await check("a3", join(dataDir, "sandboxes", "a3"))).toMatchObject({ ok: false, reason: expect.stringContaining("doesn't exist") });
  });

  // safety (part 1): a step in an opened repo passes with that repo named; once the yes is taken
  // back the gate names none, and the same copy is refused at the next start.
  it("passes an agent's copy of an opened repo only while the start names that repo", async () => {
    const CC = "https://github.com/example-org/cashbook.git";
    const dataDir = join(root, "data3");
    mkdirSync(join(dataDir, "sandboxes"), { recursive: true });
    const dir = repo(join("data3", "sandboxes", "a1"), CC);
    const check = workDirChecker(dataDir, opts.forbidden);
    expect(await check("a1", dir, undefined, { repo: "example-org/cashbook" })).toEqual({ ok: true, dir });
    expect(await check("a1", dir)).toMatchObject({ ok: false, reason: expect.stringContaining("origin isn't crew-sandbox") });
    expect(await check("a1", dir, undefined, { repo: "example-org/other" })).toMatchObject({ ok: false, reason: expect.stringContaining("crew-sandbox or example-org/other") });
    // crew-sandbox's copy still passes when a start names an opened repo.
    const sb = repo(join("data3", "sandboxes", "a2"), URL);
    expect(await check("a2", sb, undefined, { repo: "example-org/cashbook" })).toEqual({ ok: true, dir: sb });
  });

  it("checks Weemuu's work clone of an opened repo: its own origin only", async () => {
    const CC = "https://github.com/example-org/cashbook.git";
    const clone = repo("work-cc", CC);
    expect(await checkSandbox(clone, { ...opts, repo: "example-org/cashbook" })).toEqual({ ok: true, dir: clone });
    expect(await checkSandbox(clone, opts)).toMatchObject({ ok: false, reason: expect.stringContaining("not tmlunde/crew-sandbox") });
    const sb = repo("work-sb", URL);
    expect(await checkSandbox(sb, { ...opts, repo: "example-org/cashbook" })).toMatchObject({ ok: false, reason: expect.stringContaining("can't be Weemuu's clone of example-org/cashbook") });
    const pushes = repo("work-push", CC);
    g(pushes, "remote", "set-url", "--push", "origin", "https://github.com/example-org/elsewhere.git");
    expect(await checkSandbox(pushes, { ...opts, repo: "example-org/cashbook" })).toMatchObject({ ok: false, reason: expect.stringContaining("elsewhere") });
  });
});
