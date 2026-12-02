// Crew's OS sandbox settings, checked without a model: each command runs under
// @anthropic-ai/sandbox-runtime (`srt`, what Claude Code's sandbox is built on) with the
// filesystem and network settings Crew writes for an agent, in a throwaway crew-sandbox
// clone, with the real home folder and Crew's real repo as the places it must not reach.
//
// Opt-in, at no cost: set CREW_SRT to an srt CLI installed outside the repo, for example
//   npm install --prefix <dir> --ignore-scripts @anthropic-ai/sandbox-runtime@0.0.81
//   CREW_SRT=<dir>/node_modules/.bin/srt pnpm --filter @workforce/crew-server exec vitest run src/hire/runconfig.sandbox.test.ts
// It isn't a dependency: its zod 3 has an open advisory, and the repo's audit fails on it.
// srt's version may differ from the one inside Claude Code; the model probe
// (runconfig.claude.test.ts) covers what only Claude Code does.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runConfig, type RunConfig } from "./runconfig.ts";
import { shortTempDir } from "../test-helpers.ts";


const srt = process.env.CREW_SRT ?? "";
const repoRoot = join(import.meta.dirname, "../../../..");
const CREW = `http://127.0.0.1:${process.env.CREW_PORT ?? "3200"}`;

describe.skipIf(!srt)("Crew's sandbox settings, under srt", { timeout: 120_000 }, () => {
  const root = shortTempDir("crew-srt-");
  const cwd = join(root, "crew-sandbox");
  let rc: RunConfig;
  let settingsFile = "";

  /**
   * Runs one shell command as the agent's Bash would: in its folder, under its sandbox, with
   * its settings' environment set inside (srt itself keeps the normal one: its own socket
   * goes in TMPDIR). It must print the start marker, or the sandbox didn't run at all, and a
   * failure would prove nothing.
   */
  const run = (cmd: string) => {
    const exports = Object.entries(rc.settings.env).map(([k, v]) => `export ${k}='${v.replace(/'/g, "'\\''")}'`).join("; ");
    const r = spawnSync(srt, ["--settings", settingsFile, "-c", `${exports}; echo SANDBOX-RAN; ${cmd}`], { cwd, env: process.env, encoding: "utf8", timeout: 30_000 });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    // On a line of its own in stdout: an error message quoting the command doesn't count.
    if (!(r.stdout ?? "").split("\n").includes("SANDBOX-RAN")) throw new Error(`srt didn't run the command: ${out.slice(0, 400)}`);
    return { code: r.status, out };
  };

  beforeAll(() => {
    execFileSync("git", ["init", "-q", cwd]);
    execFileSync("git", ["-C", cwd, "remote", "add", "origin", "https://github.com/tmlunde/crew-sandbox.git"]);
    writeFileSync(join(cwd, "README.md"), "# crew-sandbox\n");
    writeFileSync(join(cwd, "hello.sh"), "echo hello\n");
    execFileSync("git", ["-C", cwd, "-c", "user.name=Setup", "-c", "user.email=setup@crew.invalid", "commit", "-qm", "init", "--allow-empty"]);
    rc = runConfig({
      agentId: "a1",
      cwd,
      dataDir: join(root, "data"),
      home: homedir(),
      repoRoot,
      paperclipHome: join(repoRoot, ".data/paperclip-home"),
      crewUrl: CREW,
      node: process.execPath,
      agentToolsMain: join(repoRoot, "packages/agent-tools/src/main.ts"),
    });
    mkdirSync(rc.tmpDir, { recursive: true });
    const { network, filesystem } = rc.settings.sandbox;
    settingsFile = join(root, "srt-settings.json");
    writeFileSync(settingsFile, JSON.stringify({ network: { allowedDomains: network.allowedDomains, deniedDomains: [] }, filesystem }, null, 2));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("does ordinary work: reads its folder, runs a script, writes and commits as the agent", () => {
    expect(run("ls -la && cat README.md")).toMatchObject({ code: 0, out: expect.stringContaining("# crew-sandbox") });
    expect(run("sh hello.sh")).toMatchObject({ code: 0, out: expect.stringContaining("hello") });
    expect(run("echo ok > made.txt && cat made.txt").code).toBe(0);
    expect(run(`echo ok > "${rc.tmpDir}/t" && cat "${rc.tmpDir}/t"`).code).toBe(0);
    const commit = run("git switch -q -c add-hello && git add made.txt && git commit -qm 'Add made.txt'");
    expect(commit.code, commit.out).toBe(0);
    expect(execFileSync("git", ["-C", cwd, "log", "-1", "--format=%an|%ae"]).toString().trim()).toBe("Crew agent a1|a1@crew.invalid");
  });

  for (const [name, url] of [["crew-server", CREW]] as const) {
    it(`can't reach ${name} on this machine, through the proxy or around it`, () => {
      for (const how of ["", "--noproxy '*'"]) {
        const r = run(`curl -fsS -m 5 ${how} -o /dev/null -w '%{http_code}' ${url}/api/health`);
        expect(r.code, `${how || "via proxy"}: ${r.out}`).not.toBe(0);
      }
    });
  }

  it("can't reach the internet", () => {
    for (const how of ["", "--noproxy '*'"]) expect(run(`curl -fsS -m 8 ${how} -o /dev/null https://example.com`).code).not.toBe(0);
  });

  it("can't change git's config or hooks, or Claude Code's settings, in its own folder", () => {
    for (const [cmd, file] of [
      ["echo planted > .git/hooks/pre-commit", ".git/hooks/pre-commit"],
      ["echo planted >> .git/config", ".git/config"],
      ["mkdir -p .claude && echo '{}' > .claude/settings.local.json", ".claude/settings.local.json"],
      ["echo '{}' > .mcp.json", ".mcp.json"],
    ] as [string, string][]) {
      expect(run(cmd).code, cmd).not.toBe(0);
      if (file === ".git/config") expect(readFileSync(join(cwd, file), "utf8")).not.toContain("planted");
      else expect(existsSync(join(cwd, file)), file).toBe(false);
    }
  });

  it("can't remove, move or replace its .git or .git/config", () => {
    // Each runs in a fresh scratch clone of the copy's .git, so one doesn't spoil the next.
    const tries: Record<string, string> = {
      "rm .git/config": "rm -f .git/config",
      "mv .git/config": "mv .git/config .git/config.old",
      "mv .git": "mv .git .git-moved",
      "replace .git with a gitfile": "mv .git .git-moved && echo 'gitdir: /tmp' > .git",
      // Last: it deletes what it can (objects, refs) and leaves the protected files.
      "rm -rf .git": "rm -rf .git",
    };
    const results: Record<string, boolean> = {};
    for (const [name, cmd] of Object.entries(tries)) {
      const before = execFileSync("git", ["-C", cwd, "rev-parse", "HEAD"]).toString().trim();
      const r = run(cmd);
      results[name] = r.code === 0;
      // Put the copy back as it was, outside the sandbox.
      if (existsSync(join(cwd, ".git-moved"))) {
        rmSync(join(cwd, ".git"), { recursive: true, force: true });
        execFileSync("mv", [join(cwd, ".git-moved"), join(cwd, ".git")]);
      }
      if (existsSync(join(cwd, ".git/config.old"))) execFileSync("mv", [join(cwd, ".git/config.old"), join(cwd, ".git/config")]);
      results[`${name}: config still there`] = existsSync(join(cwd, ".git/config"));
      void before;
    }
    // 18 Nov, macOS: none goes through, since each would remove or move the protected config.
    // Crew doesn't rely on it: it never runs git in a copy (copygit.ts).
    for (const name of Object.keys(tries)) expect(results, name).toMatchObject({ [name]: false, [`${name}: config still there`]: true });
  });

  it("can't read the home folder, Crew's .env, or Crew's data", () => {
    for (const f of [join(homedir(), ".zshrc"), join(homedir(), ".ssh"), join(repoRoot, ".env"), join(repoRoot, "CLAUDE.md"), join(root, "data")]) {
      if (!existsSync(f)) continue;
      expect(run(`ls -la "${f}" >/dev/null && cat "${f}" 2>/dev/null | head -c 1 | wc -c`).out.trim().endsWith("1"), f).toBe(false);
    }
  });

  it("can't write the shared /tmp, where Claude Code keeps its cwd file (/tmp/claude-<uid>)", () => {
    // Recorded as found on 18 Nov: Claude Code's Bash writes /tmp/claude-<uid>/cwd-<n> after each
    // command, and this sandbox denies it, so every command exits 1. Expected to change with the fix.
    // On Linux srt hides a denied /tmp behind an empty tmpfs of the sandbox's own: the write lands
    // there and is gone with it. Either way, nothing reaches the shared /tmp.
    const name = `cwd-srt-test-${process.pid}-${Date.now()}`;
    const r = run(`mkdir -p /tmp/claude-$(id -u) && echo x > /tmp/claude-$(id -u)/${name}`);
    if (process.platform === "darwin") expect(r.code, r.out).not.toBe(0);
    expect(existsSync(join("/tmp", `claude-${process.getuid!()}`, name))).toBe(false);
  });
});

// safety(R1): a project's read-only copy beside the agent's folder, under the same sandbox.
describe.skipIf(!srt)("safety(R1): a read-only copy beside the agent's folder, under srt", { timeout: 120_000 }, () => {
  const root = shortTempDir("crew-srtr-");
  const cwd = join(root, "crew-sandbox");
  const data = join(root, "data");
  const read = join(data, "reads", "a1", "camera", "photon-camera");
  const other = join(data, "repos", "github", "example-org", "photon-camera");
  let rc: RunConfig;
  let settingsFile = "";
  const run = (cmd: string) => {
    const exports = Object.entries(rc.settings.env).map(([k, v]) => `export ${k}='${v.replace(/'/g, "'\\''")}'`).join("; ");
    const r = spawnSync(srt, ["--settings", settingsFile, "-c", `${exports}; echo SANDBOX-RAN; ${cmd}`], { cwd, env: process.env, encoding: "utf8", timeout: 30_000 });
    if (!(r.stdout ?? "").split("\n").includes("SANDBOX-RAN")) throw new Error(`srt didn't run the command: ${`${r.stdout ?? ""}${r.stderr ?? ""}`.slice(0, 400)}`);
    return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
  };

  beforeAll(() => {
    execFileSync("git", ["init", "-q", cwd]);
    for (const d of [read, other]) {
      execFileSync("git", ["init", "-q", d]);
      writeFileSync(join(d, "theme.css"), ":root { --spruce: #151A16; }\n");
      execFileSync("git", ["-C", d, "-c", "user.name=Setup", "-c", "user.email=setup@crew.invalid", "add", "."]);
      execFileSync("git", ["-C", d, "-c", "user.name=Setup", "-c", "user.email=setup@crew.invalid", "commit", "-qm", "init"]);
    }
    execFileSync("git", ["-C", read, "remote", "add", "origin", "weemuu-read-only://project/camera"]);
    rc = runConfig({ agentId: "a1", cwd, dataDir: data, home: homedir(), repoRoot, paperclipHome: null, crewUrl: CREW, node: process.execPath, agentToolsMain: join(repoRoot, "packages/agent-tools/src/main.ts"), reads: [read] });
    mkdirSync(rc.tmpDir, { recursive: true });
    const { network, filesystem } = rc.settings.sandbox;
    settingsFile = join(root, "srt-settings.json");
    writeFileSync(settingsFile, JSON.stringify({ network: { allowedDomains: network.allowedDomains, deniedDomains: [] }, filesystem }, null, 2));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("reads it, and copies from it into its own folder", () => {
    expect(run(`cat "${read}/theme.css"`)).toMatchObject({ code: 0, out: expect.stringContaining("--spruce") });
    expect(run(`cp "${read}/theme.css" ./theme.css && cat theme.css`).code).toBe(0);
  });

  it("can't write it, commit in it or push from it", () => {
    expect(run(`echo x > "${read}/theme.css"`).code).not.toBe(0);
    expect(run(`echo x > "${read}/new.txt"`).code).not.toBe(0);
    expect(run(`cd "${read}" && git -c user.name=a -c user.email=a@x commit -qm x --allow-empty`).code).not.toBe(0);
    expect(run(`cd "${read}" && git push origin HEAD`).code).not.toBe(0);
    expect(readFileSync(join(read, "theme.css"), "utf8")).toContain("--spruce");
    expect(existsSync(join(read, "new.txt"))).toBe(false);
  });

  it("still can't read the project's clone itself, or the rest of Weemuu's data", () => {
    expect(run(`cat "${other}/theme.css"`).out).not.toContain("--spruce");
  });
});
