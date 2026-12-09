// An unsandboxed run's own OS user and clean env: the env holds no vault, database or GitHub secret in either mode, sudo keeps only its
// names, the start-up self-check refuses a user that can read Weemuu's keys, and an added MCP
// server of a sandboxed run is boxed.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEFTOVERS_SCRIPT, runMarker, agentClaude, agentEnv, agentUserFromEnv, asAgentUser, boxServer, checkAgentUser, teamInstallLine, type SudoTest } from "./agent-user.ts";
import { CLAUDE_PIN } from "./claude-cli.ts";

/** Everything a Weemuu server's own env may hold that a run must never get. */
const SECRETS = {
  DATABASE_URL: "postgres://weemuu:pw@localhost/crew",
  CREW_DATABASE_URL: "postgres://weemuu:pw@localhost/crew",
  CREW_VAULT_KEY: "vault-key",
  CREW_SECRETS_KEY: "vault-key",
  GITHUB_TOKEN: "ghp_x",
  GH_TOKEN: "ghp_x",
  GITHUB_APP_PRIVATE_KEY: "-----BEGIN-----",
  CREW_GITHUB_APP_KEY: "-----BEGIN-----",
  ANTHROPIC_API_KEY: "sk-ant",
  WEEMUU_RUN_TOKEN: "pk",
  CREW_BOARD_TOKEN: "board",
  CREW_OWNER_PASSWORD_HASH: "scrypt$x",
  TELEGRAM_BOT_TOKEN: "tg",
  SSH_AUTH_SOCK: "/tmp/ssh-agent.sock",
  AWS_SECRET_ACCESS_KEY: "aws",
};
const SERVER_ENV = { PATH: "/home/weemuu/.local/share/crew/node/bin:/usr/bin:/bin", HOME: "/home/weemuu", USER: "weemuu", LOGNAME: "weemuu", LANG: "C.UTF-8", TZ: "Europe/Oslo", CLAUDE_CODE_OAUTH_TOKEN: "oauth", ...SECRETS };
const leaks = (env: Record<string, string>) => {
  const values = Object.values(env).join("\n");
  return [...Object.keys(SECRETS).filter((k) => k in env), ...Object.values(SECRETS).filter((v) => values.includes(v))];
};

describe("agentEnv", () => {
  it("as the agent user: its own HOME, a fixed PATH, the locale and CREW_URL, and no secret of Weemuu's", () => {
    const env = agentEnv({ env: SERVER_ENV, crewUrl: "http://127.0.0.1:3290", user: { name: "weemuu-agent", home: "/home/weemuu-agent" }, nodeDir: "/opt/node/bin" });
    expect(env).toEqual({ HOME: "/home/weemuu-agent", USER: "weemuu-agent", LOGNAME: "weemuu-agent", PATH: "/opt/node/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin", LANG: "C.UTF-8", TZ: "Europe/Oslo", CREW_URL: "http://127.0.0.1:3290" });
    expect(leaks(env)).toEqual([]);
    // Not even Weemuu's own Claude sign-in: the agent user signs in for itself.
    expect(env).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");
  });

  it("as the current user (dev): the current HOME, PATH and Claude sign-in, still no secret of Weemuu's", () => {
    const env = agentEnv({ env: SERVER_ENV, crewUrl: "http://127.0.0.1:4590", user: null });
    expect(env.HOME).toBe("/home/weemuu");
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe("oauth");
    expect(env.CREW_URL).toBe("http://127.0.0.1:4590");
    expect(leaks(env)).toEqual([]);
  });

  it("adds the profile's env, which can't take CREW_URL away", () => {
    const env = agentEnv({ env: SERVER_ENV, crewUrl: "http://x", user: null, profile: { FOO: "1", CREW_URL: "http://evil" } });
    expect(env).toMatchObject({ FOO: "1", CREW_URL: "http://x" });
  });
});

describe("asAgentUser", () => {
  it("is sudo -n -u <user>, keeping only the clean env's names, then claude and its args", () => {
    const run = asAgentUser({ name: "weemuu-agent", home: "/home/weemuu-agent" }, "/usr/local/bin/claude", ["-p", "--model", "m"], { HOME: "/home/weemuu-agent", CREW_URL: "http://x" });
    expect(run).toEqual({ command: "sudo", args: ["-n", "-u", "weemuu-agent", "--preserve-env=HOME,CREW_URL", "--", "/usr/local/bin/claude", "-p", "--model", "m"] });
  });
});

describe("agentUserFromEnv", () => {
  it("is null when unset, the user and its home when set, and refuses root or a name sudo could misread", () => {
    expect(agentUserFromEnv({})).toBeNull();
    expect(agentUserFromEnv({ CREW_AGENT_USER: "weemuu-agent" })).toEqual({ name: "weemuu-agent", home: "/home/weemuu-agent" });
    expect(agentUserFromEnv({ CREW_AGENT_USER: "weemuu-agent", CREW_AGENT_HOME: "/srv/agent" })).toEqual({ name: "weemuu-agent", home: "/srv/agent" });
    for (const bad of ["root", "-u root", "a b", "Weemuu", "x;rm"]) expect(() => agentUserFromEnv({ CREW_AGENT_USER: bad })).toThrow();
  });
});

describe("checkAgentUser (the start-up self-check)", () => {
  const user = { name: "weemuu-agent", home: "/home/weemuu-agent" };
  const secrets = ["/home/weemuu/.local/share/crew/secrets.key", "/home/weemuu/crew/app/.env"];
  /** A fake sudo test: `readable` and `exists` are what the agent user sees. */
  const fake = (o: { sudo?: boolean; readable?: string[]; exists?: string[] }): { test: SudoTest; calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      test: (u, flag, path) => {
        calls.push(`${u} ${flag} ${path}`);
        if (o.sudo === false) return 1;
        if (flag === "-e" && path === "/") return 0;
        return (flag === "-r" ? (o.readable ?? []) : (o.exists ?? [])).includes(path) ? 0 : 1;
      },
    };
  };

  it("passes when sudo reaches the user, it can't read the vault's key or .env, and it has no ssh key", () => {
    const f = fake({});
    expect(checkAgentUser(user, secrets, f.test)).toEqual({ ok: true });
    expect(f.calls).toContain("weemuu-agent -r /home/weemuu/.local/share/crew/secrets.key");
    expect(f.calls).toContain("weemuu-agent -e /home/weemuu-agent/.ssh/id_ed25519");
  });

  it("fails when the user can read the vault's key", () => {
    const r = checkAgentUser(user, secrets, fake({ readable: [secrets[0]!] }).test);
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.why).toContain("can read /home/weemuu/.local/share/crew/secrets.key");
  });

  it("fails when sudo can't reach the user (a test that can't run proves nothing)", () => {
    expect(checkAgentUser(user, secrets, fake({ sudo: false }).test)).toMatchObject({ ok: false });
  });

  it("fails when the user's home holds an ssh key: servers go only through the ssh tool", () => {
    const r = checkAgentUser(user, secrets, fake({ exists: ["/home/weemuu-agent/.ssh/id_rsa"] }).test);
    expect(!r.ok && r.why).toContain("ssh key");
  });
});

describe("the team's Claude Code install line", () => {
  it("is the official installer run as the agent user, pinned to CLAUDE_PIN, with no secret and no sign-in", () => {
    const u = { name: "weemuu-agent", home: "/home/weemuu-agent", claude: "/home/weemuu-agent/.local/bin/claude" };
    expect(teamInstallLine(u)).toBe(`sudo -u weemuu-agent -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s ${CLAUDE_PIN}'`);
    expect(teamInstallLine(u)).not.toMatch(/token|key|login|sudo -u root|NOPASSWD|sudoers/i);
  });
  it("checks the claude its sudoers line names, else where the installer puts it", () => {
    expect(agentClaude({ name: "a", home: "/home/a", claude: "/opt/claude" })).toBe("/opt/claude");
    expect(agentClaude({ name: "a", home: "/home/a" })).toBe("/home/a/.local/bin/claude");
  });
});

describe("boxServer (an added MCP server of a sandboxed run)", () => {
  const o = { hidden: ["/home/weemuu", "/srv/crew"], cwd: "/data/tasks/pho-1", tmp: "/data/runs/r1" };
  it("on Linux: bwrap over a read-only /, the home and Weemuu hidden, the work folder writable, an empty env", () => {
    const b = boxServer({ command: "npx", args: ["some-mcp"] }, { ...o, platform: "linux", has: () => true })!;
    expect(b.command).toBe("bwrap");
    const a = b.args.join(" ");
    expect(a).toContain("--ro-bind / /");
    expect(a).toContain("--tmpfs /home/weemuu --tmpfs /srv/crew");
    expect(a).toContain("--bind /data/tasks/pho-1 /data/tasks/pho-1");
    expect(a).toContain("-- /usr/bin/env -i ");
    expect(b.args.slice(-2)).toEqual(["npx", "some-mcp"]);
  });
  it("on macOS: sandbox-exec denying the home and Weemuu's folders", () => {
    const b = boxServer({ command: "npx", args: [] }, { ...o, platform: "darwin", has: () => true })!;
    expect(b.command).toBe("/usr/bin/sandbox-exec");
    expect(b.args[1]).toContain('(deny file-read* file-write* (subpath "/home/weemuu") (subpath "/srv/crew"))');
  });
  it("is null where no box can run, so the server is left out", () => {
    expect(boxServer({ command: "x", args: [] }, { ...o, platform: "linux", has: () => false })).toBeNull();
    expect(boxServer({ command: "x", args: [] }, { ...o, platform: "win32", has: () => true })).toBeNull();
  });
});

describe("what a run leaves running", () => {
  it("knows a run's marker from its folder only", () => {
    expect(runMarker("/home/deploy/.local/share/crew/runs/weemuu-run-9HOeMb")).toBe("weemuu-run-9HOeMb");
    expect(runMarker("/tmp/other")).toBeNull();
  });
  it("stops the processes with that run's marker, and only those (a stand-in for /proc: the server's is Linux's)", async () => {
    const mine = spawn("sleep", ["30"], { stdio: "ignore" });
    const other = spawn("sleep", ["30"], { stdio: "ignore" });
    const proc = mkdtempSync(join(tmpdir(), "proc-"));
    for (const [c, marker] of [[mine, "weemuu-run-aaaaaa"], [other, "weemuu-run-bbbbbb"]] as const) {
      mkdirSync(join(proc, String(c.pid)));
      writeFileSync(join(proc, String(c.pid), "environ"), `PATH=/usr/bin\0WEEMUU_RUN=${marker}\0`);
    }
    const gone = new Promise((r) => mine.on("exit", r));
    spawnSync("/bin/bash", ["-c", LEFTOVERS_SCRIPT, "bash", "weemuu-run-aaaaaa", proc]);
    await gone;
    expect(other.exitCode).toBeNull();
    other.kill();
    rmSync(proc, { recursive: true, force: true });
  });
});
