// GitHub for Connections, with a stubbed fetch and a fake git: nothing here calls GitHub.
// The token goes only in an Authorization header (API) or git's environment (clone).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { clonePath, cloneRepo, createGitHub, gitAuthConfig, gitAuthEnv, GitHubError, parseRepo, type Fetch } from "./github.ts";

const TOKEN = "tok-test-not-real";
type Call = { url: string; method: string; headers: Record<string, string>; body: string | undefined };

function stub(answer: (c: Call) => { status: number; json?: unknown }) {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    const c = { url, method: init.method ?? "GET", headers: init.headers, body: init.body };
    calls.push(c);
    const a = answer(c);
    return { status: a.status, json: async () => a.json ?? null };
  };
  return { f, calls };
}

const code = async (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof GitHubError ? e.code : String(e)));

describe("repo names", () => {
  it("takes owner/name as GitHub allows them, nothing else", () => {
    expect(parseRepo("octo-org/hello.world_1")).toEqual({ owner: "octo-org", name: "hello.world_1", fullName: "octo-org/hello.world_1" });
    for (const bad of ["octo", "a/b/c", "-x/y", "x/..", "x/.", "x/y.git", "x y/z", "x/" + "a".repeat(101), 42, null]) expect(parseRepo(bad), String(bad)).toBeNull();
    expect(clonePath("/r", "Octo/Hello")).toBe("/r/github/octo/hello");
  });
});

describe("the API", () => {
  it("sends the token only in the Authorization header", async () => {
    const { f, calls } = stub(() => ({ status: 200, json: { login: "octo" } }));
    expect(await createGitHub({ fetch: f }).user(new Secret(TOKEN))).toEqual({ login: "octo", flags: { tokenKind: "fine_grained", broadScope: false } });
    expect(calls[0]!.url).toBe("https://api.github.com/user");
    expect(calls[0]!.url).not.toContain(TOKEN);
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("says expired on 401 and never passes GitHub's text on", async () => {
    for (const [status, want] of [[401, "expired"], [403, "rejected"], [404, "not_found"], [500, "unreachable"]] as const) {
      const { f } = stub(() => ({ status, json: { message: `echo ${TOKEN}` } }));
      const e = await createGitHub({ fetch: f }).user(new Secret(TOKEN)).catch((x: unknown) => x as Error);
      expect((e as GitHubError).code).toBe(want);
      expect(String((e as Error).message)).not.toContain(TOKEN);
    }
    const down: Fetch = async () => {
      throw new Error(`connect failed ${TOKEN}`);
    };
    expect(await code(createGitHub({ fetch: down }).user(new Secret(TOKEN)))).toBe("unreachable");
  });

  it("lists repos across pages and drops what it can't read", async () => {
    const page = (n: number) => Array.from({ length: n }, (_, i) => ({ full_name: `o/r${i}`, private: i % 2 === 0, default_branch: "main", description: null }));
    const { f, calls } = stub((c) => ({ status: 200, json: c.url.endsWith("&page=1") ? [...page(100)] : [{ full_name: "bad name", default_branch: "main" }, { full_name: "o/last", default_branch: "dev" }, { full_name: "o/sized", default_branch: "main", size: 3_400_000 }, { full_name: "o/odd", default_branch: "main", size: -1 }] }));
    const repos = await createGitHub({ fetch: f }).repos(new Secret(TOKEN));
    expect(repos).toHaveLength(103);
    expect(repos[100]).toEqual({ fullName: "o/last", private: false, defaultBranch: "dev", description: null });
    // GitHub's size in KB is kept when it is a whole number (Connect refuses over 1 GB).
    expect(repos[101]!.size).toBe(3_400_000);
    expect(repos[102]).not.toHaveProperty("size");
    expect(calls).toHaveLength(2);
  });
});

describe("the clone", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gh-clone-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const repo = { fullName: "Octo/Hello", private: true, defaultBranch: "main", description: null };
  const header = `Authorization: Basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`;

  /** A fake git that makes the clone it is asked for, and notes what it saw while running. */
  function fakeGit(o: { cloneCode?: number; delay?: () => Promise<void> } = {}) {
    const runs: { args: string[]; env: NodeJS.ProcessEnv; cwd: string | undefined; config: string | null; mode: number | null }[] = [];
    const git = async (args: string[], env: NodeJS.ProcessEnv, cwd: string | undefined) => {
      const cfg = env.GIT_CONFIG_GLOBAL;
      runs.push({ args, env, cwd, config: cfg && existsSync(cfg) ? readFileSync(cfg, "utf8") : null, mode: cfg && existsSync(cfg) ? statSync(cfg).mode & 0o777 : null });
      await o.delay?.();
      if (args[0] === "clone") {
        const target = args.at(-1)!;
        mkdirSync(join(target, ".git"), { recursive: true });
        writeFileSync(join(target, ".git", "config"), `[remote "origin"]\n\turl = https://github.com/Octo/Hello.git\n`);
        return o.cloneCode ?? 0;
      }
      return 0;
    };
    return { git, runs };
  }

  it("gives git the token in a 0600 config file for the call only, never in argv or the environment, and turns pushing off", async () => {
    const { git, runs } = fakeGit();
    const r = await cloneRepo({ token: new Secret(TOKEN), repo, reposDir: dir, git, env: { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "x.y", GIT_CONFIG_VALUE_0: "z" } });
    expect(r).toEqual({ dir: join(dir, "github", "octo", "hello"), reused: false });
    expect(runs[0]!.args.slice(0, 7)).toEqual(["clone", "--single-branch", "--branch", "main", "--no-tags", "--", "https://github.com/Octo/Hello.git"]);
    for (const run of runs) {
      expect(run.args.join(" ")).not.toContain(TOKEN);
      expect(JSON.stringify(run.env)).not.toContain(Buffer.from(`x-access-token:${TOKEN}`).toString("base64"));
      expect(run.env).toMatchObject({ GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" });
      expect(run.env).not.toHaveProperty("GIT_CONFIG_COUNT");
      expect(run.config).toContain(`extraheader = "${header}"`);
      expect(run.config).toContain('helper = ""');
      expect(run.mode).toBe(0o600);
    }
    expect(runs[1]!.args).toEqual(["config", "remote.origin.pushurl", "no-push://read-only"]);
    // The config file is gone, and the clone holds nothing of the token.
    expect(existsSync(runs[0]!.env.GIT_CONFIG_GLOBAL!)).toBe(false);
    expect(readFileSync(join(r.dir, ".git", "config"), "utf8")).not.toContain(TOKEN);
    expect(readdirSync(join(dir, "github", "octo"))).toEqual(["hello"]);

    // The same repo again reuses the clone; a folder of something else is refused.
    expect((await cloneRepo({ token: new Secret(TOKEN), repo, reposDir: dir, git, env: {} })).reused).toBe(true);
    writeFileSync(join(r.dir, ".git", "config"), "url = https://github.com/other/thing.git\n");
    expect(await code(cloneRepo({ token: new Secret(TOKEN), repo, reposDir: dir, git, env: {} }))).toBe("exists");
  });

  it("removes a clone that failed, and only its own", async () => {
    const { git } = fakeGit({ cloneCode: 128 });
    expect(await code(cloneRepo({ token: new Secret(TOKEN), repo, reposDir: dir, git, env: {} }))).toBe("clone_failed");
    expect(readdirSync(join(dir, "github", "octo"))).toEqual([]);
  });

  it("runs two clones of one repo one after the other: the second reuses the first", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { git, runs } = fakeGit({ delay: () => gate });
    const a = cloneRepo({ token: new Secret(TOKEN), repo, reposDir: dir, git, env: {} });
    const b = cloneRepo({ token: new Secret(TOKEN), repo, reposDir: dir, git, env: {} });
    await new Promise((r) => setTimeout(r, 20));
    expect(runs.filter((x) => x.args[0] === "clone")).toHaveLength(1);
    release();
    expect([await a, await b].map((x) => x.reused)).toEqual([false, true]);
    expect(existsSync(join(dir, "github", "octo", "hello", ".git", "config"))).toBe(true);
  });

  it("reads the header from the file with real git (no network)", () => {
    const cfg = join(dir, "gitconfig");
    writeFileSync(cfg, gitAuthConfig(new Secret(TOKEN)), { mode: 0o600 });
    const r = spawnSync("git", ["config", "--get-urlmatch", "http.extraheader", "https://github.com/octo/hello.git"], { env: gitAuthEnv(cfg, { PATH: process.env.PATH ?? "" }), encoding: "utf8", cwd: dir });
    expect(r.stdout.trim()).toBe(header);
  });
});
