// The Claude step with a fake `claude` CLI: the link is handed on only when it's Anthropic's,
// the code is written once to the sign-in's stdin, and nothing of the CLI's text leaks.
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClaudeSetupError, createClaudeSetup, loginUrl, teamStatus } from "./claude-setup.ts";

const GOOD = "https://claude.com/cai/oauth/authorize?code=true&client_id=x&state=s";

describe("loginUrl", () => {
  it("takes only https links to Anthropic's sign-in pages", () => {
    expect(loginUrl(`If the browser didn't open, visit: ${GOOD}\nPaste code here if prompted >`)).toBe(GOOD);
    expect(loginUrl("visit https://platform.claude.com/oauth/code/callback?x=1")).toBe("https://platform.claude.com/oauth/code/callback?x=1");
    expect(loginUrl("https://claude.ai/oauth/authorize?a=b")).toBe("https://claude.ai/oauth/authorize?a=b");
    for (const bad of [
      "http://claude.com/cai/oauth/authorize",
      "https://evil.example/cai/oauth/authorize",
      "https://claude.com.evil.example/cai/oauth/authorize",
      "https://user@claude.com/cai/oauth/authorize",
      "https://claude.com:8443/cai/oauth/authorize",
      "https://claude.com/settings",
      "no link here",
    ]) {
      expect(loginUrl(bad), bad).toBeNull();
    }
  });
});

describe("teamStatus (the agent user's Claude Code)", () => {
  const base = { user: "weemuu-agent", claude: "/home/weemuu-agent/.local/bin/claude", installLine: "the line" };
  const signedIn = async () => ({ installed: true, signedIn: true, ranOut: false, plan: "max" });
  it("not installed: test -x fails while sudo reaches the user; no auth status or version asked", async () => {
    const asked: string[] = [];
    const test = async (_u: string, flag: string, path: string) => (asked.push(`${flag} ${path}`), flag === "-e" ? 0 : 1);
    const s = await teamStatus({ ...base, test, check: async () => (asked.push("check"), signedIn()), version: async () => (asked.push("version"), "2.1.334") });
    expect(s).toEqual({ installed: false, version: null, signedIn: false, ranOut: false, installLine: "the line" });
    expect(asked).toEqual(["-x /home/weemuu-agent/.local/bin/claude", "-e /"]);
  });
  it("installed: its version and sign-in, no install line", async () => {
    const s = await teamStatus({ ...base, test: async () => 0, check: signedIn, version: async () => "2.1.334" });
    expect(s).toEqual({ installed: true, version: "2.1.334", signedIn: true, ranOut: false, installLine: null });
  });
  it("sudo can't reach the user at all: not called not installed (the self-check says why)", async () => {
    const s = await teamStatus({ ...base, test: async () => 1, check: async () => ({ installed: true, signedIn: false }), version: async () => { throw new Error("sudo"); } });
    expect(s).toMatchObject({ installed: true, version: null, signedIn: false, installLine: null });
  });
});

describe("the Claude step", () => {
  let dir: string;
  let signedIn: boolean;
  /** A fake CLI: `auth login` prints a link (or something else) and takes one code from stdin. */
  function fakeCli(link: string) {
    const f = join(dir, "claude");
    writeFileSync(
      f,
      `#!/usr/bin/env node
const fs = require("node:fs");
process.stdout.write("Opening browser to sign in…\\nIf the browser didn't open, visit: ${link}\\nPaste code here if prompted > ");
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  fs.writeFileSync(${JSON.stringify(join(dir, "got"))}, input);
  if (input === "good-code#state\\n") { fs.writeFileSync(${JSON.stringify(join(dir, "in"))}, ""); process.exit(0); }
  process.stderr.write("Couldn't log in: secret account detail kari@example.com\\n");
  process.exit(1);
});`,
    );
    chmodSync(f, 0o755);
    return f;
  }
  const setup = (link = GOOD, over = {}) =>
    createClaudeSetup({
      bin: fakeCli(link),
      check: async () => ({ installed: true, signedIn: signedIn || existsSync(join(dir, "in")), plan: null }),
      platform: "linux",
      user: "deploy",
      isRoot: false,
      urlTimeoutMs: 3000,
      version: async () => ({ version: "2.1.400", tooOld: false }),
      ...over,
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "crew-claude-"));
    signedIn = false;
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("signs in: the link to the page, the code to stdin once", async () => {
    const s = setup();
    expect(await s.status("203.0.113.24")).toMatchObject({ installed: true, signedIn: false, signIn: { mode: "relay", terminalLine: "ssh -t deploy@203.0.113.24 claude" }, replacesOwnSignIn: false });
    expect(await s.login("h")).toEqual({ url: GOOD });
    expect(await s.code(" good-code#state ")).toEqual({ signedIn: true });
    // Used up: another code needs a new sign-in.
    await expect(s.code("good-code#state")).rejects.toMatchObject({ code: "no_login" });
  });

  it("runs the team's sign-in through its command (sudo as the agent user), with only the env it was given", async () => {
    const seen: string[][] = [];
    const cli = fakeCli(GOOD);
    const s = setup(GOOD, {
      bin: "claude-not-used",
      env: { PATH: process.env.PATH, HOME: dir },
      // A fake sudo: what it would run, then the CLI itself.
      command: (args: string[]) => (seen.push(["sudo", "-n", "-u", "weemuu-agent", "--", "/home/weemuu-agent/.local/bin/claude", ...args]), { command: cli, args }),
      terminalLine: (host: string) => `ssh -t deploy@${host} sudo -u weemuu-agent -H claude`,
    });
    expect(await s.login("h")).toEqual({ url: GOOD });
    expect(seen).toEqual([["sudo", "-n", "-u", "weemuu-agent", "--", "/home/weemuu-agent/.local/bin/claude", "auth", "login"]]);
    expect(await s.code("good-code#state")).toEqual({ signedIn: true });
    rmSync(join(dir, "in"));
    const off = setup("https://evil.example/cai/oauth/authorize", { command: (args: string[]) => ({ command: fakeCli("https://evil.example/cai/oauth/authorize"), args }), terminalLine: (host: string) => `ssh -t deploy@${host} sudo -u weemuu-agent -H claude` });
    expect(((await off.login("203.0.113.24").catch((e: unknown) => e)) as { terminalLine: string }).terminalLine).toBe("ssh -t deploy@203.0.113.24 sudo -u weemuu-agent -H claude");
  });

  it("says code_rejected, and passes on nothing the CLI said", async () => {
    const s = setup();
    await s.login("h");
    const err = (await s.code("wrong-code#state").catch((e: unknown) => e)) as ClaudeSetupError;
    expect(err.code).toBe("code_rejected");
    expect(JSON.stringify(err)).not.toContain("kari@example.com");
    expect(err.message).toBe("code_rejected");
  });

  it("falls back to the terminal line when the link isn't Anthropic's", async () => {
    const s = setup("https://evil.example/cai/oauth/authorize");
    const err = (await s.login("203.0.113.24").catch((e: unknown) => e)) as ClaudeSetupError & { terminalLine: string };
    expect(err.code).toBe("login_unavailable");
    expect(err.terminalLine).toBe("ssh -t deploy@203.0.113.24 claude");
  });

  it("refuses a sign-in when already signed in, and warns on a Mac that it would replace the user's own", async () => {
    signedIn = true;
    await expect(setup().login("h")).rejects.toMatchObject({ code: "signed_in" });
    expect((await setup(GOOD, { platform: "darwin" }).status("h")).replacesOwnSignIn).toBe(true);
  });

  it("refuses codes that can't be codes, without touching the sign-in", async () => {
    const s = setup();
    await s.login("h");
    for (const bad of ["", "a b c d e f g h", "x;rm -rf /", 42, "x".repeat(600)]) await expect(s.code(bad)).rejects.toMatchObject({ code: "bad_input" });
    expect(await s.code("good-code#state")).toEqual({ signedIn: true });
  });

  it("installs as this user, once, and never as root", async () => {
    const marker = join(dir, "installed");
    const s = createClaudeSetup({ check: async () => ({ installed: existsSync(marker), signedIn: false, plan: null }), installCommand: `sleep 0.2; touch ${marker}`, isRoot: false, version: async () => ({ version: null, tooOld: false }) });
    expect(await s.install()).toEqual({ install: { state: "running", error: null } });
    await expect(s.install()).rejects.toMatchObject({ code: "installing" });
    for (let i = 0; i < 100 && (await s.status("h")).install.state === "running"; i++) await new Promise((r) => setTimeout(r, 20));
    expect((await s.status("h")).install).toEqual({ state: "idle", error: null });
    await expect(s.install()).rejects.toMatchObject({ code: "installed" });
    await expect(createClaudeSetup({ check: async () => ({ installed: false, signedIn: false, plan: null }), isRoot: true }).install()).rejects.toMatchObject({ code: "root" });
  });

  it("says when chats need a newer CLI, updates it as this user, and restarts if chats were off", async () => {
    let current = "2.1.179";
    let restarts = 0;
    const marker = join(dir, "updated");
    const cli = join(dir, "claude-update");
    writeFileSync(cli, `#!/bin/sh\n[ "$1" = update ] && sleep 0.2 && touch ${marker}\n`);
    chmodSync(cli, 0o755);
    const s = createClaudeSetup({
      bin: cli,
      check: async () => ({ installed: true, signedIn: true, plan: "max" }),
      version: async () => {
        if (existsSync(marker)) current = "2.1.400";
        return { version: current, tooOld: current === "2.1.179" };
      },
      onReady: () => (restarts++, true),
      isRoot: false,
    });
    expect(await s.status("h")).toMatchObject({ version: "2.1.179", minVersion: "2.1.327", tooOld: { version: "2.1.179", needs: "2.1.327" }, update: { state: "idle" } });
    expect(await s.update()).toEqual({ update: { state: "running", error: null } });
    await expect(s.update()).rejects.toMatchObject({ code: "updating" });
    for (let i = 0; i < 100 && (await s.status("h")).update.state === "running"; i++) await new Promise((r) => setTimeout(r, 20));
    expect(await s.status("h")).toMatchObject({ version: "2.1.400", tooOld: null, update: { state: "restarting", error: null } });
    expect(restarts).toBe(1);
  });

  it("says update_failed when the CLI is still too old", async () => {
    const s = createClaudeSetup({ bin: "/usr/bin/true", check: async () => ({ installed: true, signedIn: true, plan: null }), version: async () => ({ version: "2.1.179", tooOld: true }), isRoot: false });
    await s.update();
    for (let i = 0; i < 100 && (await s.status("h")).update.state === "running"; i++) await new Promise((r) => setTimeout(r, 20));
    expect((await s.status("h")).update).toEqual({ state: "failed", error: "update_failed" });
    await expect(createClaudeSetup({ check: async () => ({ installed: false, signedIn: false, plan: null }), isRoot: false }).update()).rejects.toMatchObject({ code: "not_installed" });
  });

  it("says install_failed when the installer fails", async () => {
    const s = createClaudeSetup({ check: async () => ({ installed: false, signedIn: false, plan: null }), installCommand: "exit 3", isRoot: false, version: async () => ({ version: null, tooOld: false }) });
    await s.install();
    await new Promise((r) => setTimeout(r, 200));
    expect((await s.status("h")).install).toEqual({ state: "failed", error: "install_failed" });
  });
});
