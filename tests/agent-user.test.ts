// scripts/agent-user.sh, the root step that makes the agent OS user an unsandboxed Weemuu runs as.
// Only --dry-run here: nothing makes a user, touches /etc or runs sudo.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { atLeast, CLAUDE_PIN, MIN_CLAUDE_VERSION, parseVersion } from "../apps/crew-server/src/runs/claude-cli.ts";

const SCRIPT = join(import.meta.dirname, "..", "scripts", "agent-user.sh");
const dry = (...args: string[]) => spawnSync("bash", [SCRIPT, "--dry-run", "--service-home", "/home/deploy", ...args], { encoding: "utf8", env: { PATH: "/usr/bin:/bin" } });

describe("agent-user.sh", () => {
  it("in a dry run: makes the user, makes Weemuu's keys 0600 for the service user, opens only the work folders, and writes one sudoers line", () => {
    const r = dry("--service-user", "deploy");
    expect(r.status, r.stderr).toBe(0);
    const out = r.stdout;
    expect(out).toContain("would run: useradd --system --create-home --home-dir /home/weemuu-agent");
    expect(out).toContain("would run: chmod -R go-rwx /home/deploy/.local/share/crew");
    expect(out).toContain("would run: chmod 600 /home/deploy/.local/share/crew/secrets.key");
    expect(out).toContain("would run: chmod 600 /home/deploy/crew/app/.env");
    expect(out).toContain("would run: chown deploy /home/deploy/crew/app/.env");
    expect(out).toContain("setfacl -R -m u:weemuu-agent:rwX,u:deploy:rwX -m d:u:weemuu-agent:rwX,d:u:deploy:rwX /home/deploy/.local/share/crew/tasks");
    // The home and data folders: pass through only, never list or read.
    expect(out).toContain("would run: setfacl -m u:weemuu-agent:--x /home/deploy\n");
    expect(out).not.toMatch(/u:weemuu-agent:r\S* \/home\/deploy\/\.local\/share\/crew\n/);
    // One line: claude, test, and the shell the ssh broker runs "This server"'s commands in, as the
    // agent user only, never ALL.
    const sudoers = out.split("\n").filter((l) => l.includes("NOPASSWD"));
    expect(sudoers).toEqual(["    deploy ALL=(weemuu-agent) NOPASSWD:SETENV: /home/weemuu-agent/.local/bin/claude, /usr/bin/test, /bin/bash"]);
    expect(sudoers[0]).not.toMatch(/\bALL\s*$|:\s*ALL\b|,\s*ALL\b|\(ALL/);
    expect(out).toContain("CREW_AGENT_USER=weemuu-agent");
  });

  it("lets the agent user read and run the kits Weemuu installs (<data>/kits), never write them", () => {
    const r = dry("--service-user", "deploy");
    expect(r.status, r.stderr).toBe(0);
    const kits = "/home/deploy/.local/share/crew/kits";
    expect(r.stdout).toContain(`would run: mkdir -p /home/deploy/.local/share/crew/tasks /home/deploy/.local/share/crew/runs /home/deploy/.local/share/crew/work ${kits}\n`);
    expect(r.stdout).toContain(`would run: chown deploy /home/deploy/.local/share/crew/tasks /home/deploy/.local/share/crew/runs /home/deploy/.local/share/crew/work ${kits}\n`);
    // r-X now and by default for what a later install adds; the service user keeps rwX by default.
    const line = r.stdout.split("\n").find((l) => l.includes("setfacl") && l.endsWith(` ${kits}`));
    expect(line).toBe(`  would run: setfacl -R -m u:weemuu-agent:rX -m d:u:weemuu-agent:rX,d:u:deploy:rwX /home/deploy/.local/share/crew/runs /home/deploy/.local/share/crew/work ${kits}`);
    expect(r.stdout).not.toMatch(new RegExp(`u:weemuu-agent:rw\\S* [^\\n]*${kits}`));
  });

  it("writes each agent user's sudoers line to its own file, so a second install on the same machine never replaces the first's", () => {
    const a = dry("--service-user", "deploy");
    const b = dry("--service-user", "teamsvc", "--agent-user", "weemuu-agent-nova", "--service-home", "/home/teamsvc");
    expect(a.status, a.stderr).toBe(0);
    expect(b.status, b.stderr).toBe(0);
    expect(a.stdout).toContain("would write /etc/sudoers.d/weemuu-agent ");
    expect(b.stdout).toContain("would write /etc/sudoers.d/weemuu-agent-nova ");
    expect(b.stdout).not.toContain("/etc/sudoers.d/weemuu-agent ");
  });

  it("refuses names a sudoers line could misread, root as the agent, and the service user as the agent", () => {
    for (const bad of [["--service-user", "x;rm"], ["--service-user", "deploy", "--agent-user", "root"], ["--service-user", "deploy", "--agent-user", "deploy"], ["--service-user", "deploy", "--agent-user", "A B"], ["--service-user", "deploy", "--claude", "relative/claude"], ["--service-user", "deploy", "--claude", "/x/claude, ALL"]]) {
      expect(dry(...bad).status, bad.join(" ")).toBe(2);
    }
  });

  it("needs root without --dry-run", () => {
    if (process.getuid?.() === 0) return;
    const r = spawnSync("bash", [SCRIPT, "--service-user", "deploy", "--service-home", "/home/deploy"], { encoding: "utf8" });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/run it as root/);
  });

  it("its help says what the sudoers line allows, the shell included", () => {
    const r = spawnSync("bash", [SCRIPT, "--help"], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("<service> ALL=(<agent>) NOPASSWD:SETENV: <claude>, /usr/bin/test, /bin/bash");
    expect(r.stdout).toMatch(/\/bin\/bash.*This server/s);
  });

  it("installs Claude Code for the agent user, pinned to CLAUDE_PIN, as that user, and never signs it in", () => {
    const r = dry("--service-user", "deploy");
    expect(r.status, r.stderr).toBe(0);
    const line = `sudo -u weemuu-agent -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s ${CLAUDE_PIN}'`;
    expect(r.stdout).toContain(`would install Claude Code ${CLAUDE_PIN} for weemuu-agent, unless /home/weemuu-agent/.local/bin/claude already says ${CLAUDE_PIN} or newer:\n    ${line}\n`);
    // The install comes after the sudoers line, as the agent user, never as root or the service user.
    expect(r.stdout.indexOf("would install Claude Code")).toBeGreaterThan(r.stdout.indexOf("would write /etc/sudoers.d/"));
    expect(r.stdout).not.toMatch(/sudo -u deploy|sudo -u root|sudo bash/);
    // No sign-in, token or secret: the team's sign-in stays the owner's step in Setup.
    expect(r.stdout).not.toMatch(/auth login|setup-token|CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY|token=|--api-key/i);
    expect(r.stdout).toContain('Setup → Claude, "Sign in for the team"');
  });

  it("pins the same Claude Code as runs/claude-cli.ts, at least MIN_CLAUDE_VERSION", () => {
    const pinned = /^CLAUDE_VERSION="([^"]+)"/m.exec(readFileSync(SCRIPT, "utf8"))?.[1];
    expect(pinned).toBe(CLAUDE_PIN);
    expect(atLeast(parseVersion(CLAUDE_PIN)!, MIN_CLAUDE_VERSION)).toBe(true);
  });

  it("--skip-claude leaves the install out and prints its line; --claude-version takes only a version", () => {
    const r = dry("--service-user", "deploy", "--skip-claude");
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).not.toContain("would install Claude Code");
    expect(r.stdout).toContain(`First, install Claude Code for weemuu-agent:\n       sudo -u weemuu-agent -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s ${CLAUDE_PIN}'`);
    expect(dry("--service-user", "deploy", "--claude-version", "2.1.400").stdout).toContain("bash -s 2.1.400'");
    for (const bad of ["latest", "2.1", "2.1.3; rm -rf /", "2.1.3'"]) expect(dry("--service-user", "deploy", "--claude-version", bad).status, bad).toBe(2);
  });

  it("parses, and passes shellcheck where it's installed", () => {
    expect(spawnSync("bash", ["-n", SCRIPT]).status).toBe(0);
    if (spawnSync("sh", ["-c", "command -v shellcheck"]).status !== 0) return;
    expect(spawnSync("shellcheck", [SCRIPT], { encoding: "utf8" }).stdout).toBe("");
  });
});
