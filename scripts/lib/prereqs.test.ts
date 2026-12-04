import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PREREQS_USAGE, TOOLS, checkTools, formatReport, parsePrereqsArgs, postgresProblem, runProbe, type Probe, type ProbeExec } from "./prereqs.ts";

/** A probe that "finds" exactly the given commands, each answering with its version line. */
const machine =
  (found: Record<string, string>): Probe =>
  (cmd) =>
    found[cmd];

const everything = Object.fromEntries(TOOLS.map((t) => [t.cmd, `${t.cmd} version 99.0.0`]));
const without = (...cmds: string[]) => Object.fromEntries(Object.entries(everything).filter(([c]) => !cmds.includes(c)));

describe("checkTools", () => {
  it("reports nothing when every tool is there", () => {
    expect(checkTools(machine(everything))).toEqual({ missing: [], warnings: [] });
  });

  it("stops on a missing required tool and only warns on an optional one", () => {
    const { missing, warnings } = checkTools(machine(without("git", "gh")));
    expect(missing.map((p) => p.tool.cmd)).toEqual(["git"]);
    expect(warnings.map((p) => p.tool.cmd)).toEqual(["gh"]);
  });

  it("treats gitleaks and the Claude CLI as optional for bootstrap", () => {
    // On macOS; Linux also lists the sandbox's bwrap and socat (tested below).
    const { missing, warnings } = checkTools(machine({ git: "git version 2.50.0", pnpm: "12.17.0" }), TOOLS, "darwin");
    expect(missing).toEqual([]);
    expect(warnings.map((p) => p.tool.cmd).sort()).toEqual(["claude", "gh", "gitleaks"]);
  });

  it("gives every tool a reason and install steps for macOS and Ubuntu", () => {
    for (const t of TOOLS) {
      expect(t.why).not.toBe("");
      expect(t.install.macos).not.toBe("");
      expect(t.install.ubuntu).not.toBe("");
    }
  });
});

describe("postgresProblem", () => {
  it("accepts Postgres 16 and later", () => {
    expect(postgresProblem(160014)).toBeUndefined();
    expect(postgresProblem(170002)).toBeUndefined();
  });

  it("rejects older servers", () => {
    expect(postgresProblem(150008)).toMatch(/16 or later.*found 15/);
  });

  it("explains a connection failure", () => {
    expect(postgresProblem(new Error("connect ECONNREFUSED 127.0.0.1:5432"))).toMatch(/Can't reach Postgres.*ECONNREFUSED/);
  });
});

describe("formatReport", () => {
  it("lists what to install for this platform", () => {
    const text = formatReport(checkTools(machine(without("git"))), "darwin");
    expect(text).toContain("git");
    expect(text).toContain("brew install git");
    expect(text).not.toContain("apt");
  });

  it("checks the sandbox tools for hiring on Linux only", () => {
    const none: Probe = () => undefined;
    const names = (r: ReturnType<typeof checkTools>) => r.warnings.map((w) => w.tool.cmd);
    expect(names(checkTools(none, TOOLS, "linux"))).toEqual(expect.arrayContaining(["bwrap", "socat"]));
    expect(names(checkTools(none, TOOLS, "darwin"))).not.toContain("bwrap");
    expect(formatReport(checkTools(none, TOOLS, "linux"), "linux")).toContain("sudo apt install bubblewrap");
  });
});

describe("checkTools on a server install", () => {
  it("skips gitleaks and gh, and makes the sandbox tools 'needed for hiring later'", () => {
    const none: Probe = () => undefined;
    const r = checkTools(none, TOOLS, "linux", "server");
    expect(r.missing.map((p) => p.tool.cmd)).toEqual(["git", "pnpm"]);
    const why = Object.fromEntries(r.warnings.map((p) => [p.tool.cmd, p.tool.why]));
    expect(Object.keys(why).sort()).toEqual(["bwrap", "claude", "socat"]);
    expect(why.bwrap).toMatch(/hiring later/);
    expect(why.claude).toMatch(/chat/);
  });
});

describe("userPath", () => {
  it("adds ~/.local/bin, where Claude's installer puts claude, once", async () => {
    const { userPath } = await import("./prereqs.ts");
    expect(userPath("/usr/bin:/bin", "/home/deploy")).toBe("/home/deploy/.local/bin:/usr/bin:/bin");
    expect(userPath("/home/deploy/.local/bin:/usr/bin", "/home/deploy")).toBe("/home/deploy/.local/bin:/usr/bin");
    expect(userPath("", "/home/deploy")).toBe("/home/deploy/.local/bin");
  });
});

describe("parsePrereqsArgs", () => {
  it("defaults to local mode with no help or ports", () => {
    expect(parsePrereqsArgs([])).toEqual({ help: false, server: false, ports: [] });
  });

  it("parses --help and matches the header usage comment in scripts/prereqs.ts", () => {
    expect(parsePrereqsArgs(["--help"])).toEqual({ help: true, server: false, ports: [] });
    const header = readFileSync(join(import.meta.dirname, "..", "prereqs.ts"), "utf8")
      .split(/\r?\n/)
      .slice(0, 5)
      .map((line) => line.replace(/^\/\/ ?/, ""))
      .join("\n");
    expect(PREREQS_USAGE).toBe(header);
  });

  it("parses --server", () => {
    expect(parsePrereqsArgs(["--server"])).toEqual({ help: false, server: true, ports: [] });
  });

  it("parses a valid single port including range boundaries", () => {
    expect(parsePrereqsArgs(["--ports", "3290"])).toEqual({ help: false, server: false, ports: [3290] });
    expect(parsePrereqsArgs(["--ports", "1024"])).toEqual({ help: false, server: false, ports: [1024] });
    expect(parsePrereqsArgs(["--ports", "65535"])).toEqual({ help: false, server: false, ports: [65535] });
  });

  it("parses multiple comma-separated ports", () => {
    expect(parsePrereqsArgs(["--ports", "3290,3291,8080"])).toEqual({ help: false, server: false, ports: [3290, 3291, 8080] });
  });

  it("parses combinations of supported arguments regardless of order", () => {
    expect(parsePrereqsArgs(["--server", "--ports", "3290,3291"])).toEqual({ help: false, server: true, ports: [3290, 3291] });
    expect(parsePrereqsArgs(["--ports", "3290", "--server"])).toEqual({ help: false, server: true, ports: [3290] });
    expect(parsePrereqsArgs(["--server", "--help"])).toEqual({ help: true, server: true, ports: [] });
    expect(parsePrereqsArgs(["--help", "--ports", "3290"])).toEqual({ help: true, server: false, ports: [3290] });
  });

  it("rejects --ports without a value or with an empty value", () => {
    expect(() => parsePrereqsArgs(["--ports"])).toThrow(/--ports requires/);
    expect(() => parsePrereqsArgs(["--ports", ""])).toThrow(/--ports requires/);
    expect(() => parsePrereqsArgs(["--server", "--ports"])).toThrow(/--ports requires/);
    expect(() => parsePrereqsArgs(["--server", "--ports", ""])).toThrow(/--ports requires/);
    expect(() => parsePrereqsArgs(["--ports", "--server"])).toThrow(/--ports requires/);
    expect(() => parsePrereqsArgs(["--ports", "--help"])).toThrow(/--ports requires/);
  });

  it("rejects unknown arguments", () => {
    expect(() => parsePrereqsArgs(["--unknown"])).toThrow(/Unknown argument: --unknown/);
    expect(() => parsePrereqsArgs(["-h"])).toThrow(/Unknown argument: -h/);
    expect(() => parsePrereqsArgs(["foo"])).toThrow(/Unknown argument: foo/);
    expect(() => parsePrereqsArgs(["--help", "--unknown"])).toThrow(/Unknown argument: --unknown/);
  });

  it("rejects invalid port values and out-of-range ports", () => {
    for (const bad of ["abc", "3290.5", "3290,", ",3290", ",", "3290,abc", "0x1000", " "]) {
      expect(() => parsePrereqsArgs(["--ports", bad]), bad).toThrow(/1024 to 65535/);
    }
    for (const outOfRange of ["0", "-1", "80", "1023", "65536", "3290,80"]) {
      expect(() => parsePrereqsArgs(["--ports", outOfRange]), outOfRange).toThrow(/1024 to 65535/);
    }
  });
});

describe("runProbe", () => {
  const enoent = Object.assign(new Error("spawnSync ENOENT"), { code: "ENOENT" });

  it("falls back to shell execution for .cmd shims on Windows when direct spawn returns ENOENT", () => {
    const calls: { cmd: string; args: readonly string[]; shell?: boolean | undefined; path?: string | undefined }[] = [];
    const exec: ProbeExec = (cmd, args, opts) => {
      calls.push({ cmd, args, shell: opts.shell, path: opts.env.PATH });
      if (!opts.shell) return { error: enoent, status: null, stdout: "", stderr: "" };
      return { status: 0, stdout: "12.17.0\n", stderr: "" };
    };
    const out = runProbe("pnpm", ["--version"], {
      exec,
      platform: "win32",
      env: { PATH: "C:\\nvm4w\\nodejs" },
      home: "C:\\Users\\dev",
      pathSep: ";",
    });
    expect(out).toBe("12.17.0");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ cmd: "pnpm", args: ["--version"], shell: undefined, path: "C:\\Users\\dev/.local/bin;C:\\nvm4w\\nodejs" });
    expect(calls[1]).toMatchObject({ cmd: "pnpm --version", args: [], shell: true });
  });

  it("does not use a shell on Linux/macOS or when direct execution succeeds on Windows", () => {
    const calls: boolean[] = [];
    const execMissing: ProbeExec = (_c, _a, opts) => {
      calls.push(Boolean(opts.shell));
      return { error: enoent, status: null, stdout: "", stderr: "" };
    };
    expect(runProbe("pnpm", ["--version"], { exec: execMissing, platform: "linux", pathSep: ":" })).toBeUndefined();
    expect(runProbe("pnpm", ["--version"], { exec: execMissing, platform: "darwin", pathSep: ":" })).toBeUndefined();
    expect(calls).toEqual([false, false]);

    const winCalls: boolean[] = [];
    const execOk: ProbeExec = (_c, _a, opts) => {
      winCalls.push(Boolean(opts.shell));
      return { status: 0, stdout: "git version 2.47.1\n", stderr: "" };
    };
    expect(runProbe("git", ["--version"], { exec: execOk, platform: "win32", pathSep: ";" })).toBe("git version 2.47.1");
    expect(winCalls).toEqual([false]);
  });

  it("never falls back to shell execution for tokens with shell metacharacters", () => {
    const calls: boolean[] = [];
    const exec: ProbeExec = (_c, _a, opts) => {
      calls.push(Boolean(opts.shell));
      return { error: enoent, status: null, stdout: "", stderr: "" };
    };
    expect(runProbe("pnpm & calc", ["--version"], { exec, platform: "win32", pathSep: ";" })).toBeUndefined();
    expect(runProbe("pnpm", ["--version;calc"], { exec, platform: "win32", pathSep: ";" })).toBeUndefined();
    expect(calls).toEqual([false, false]);
  });
});

describe("scripts/prereqs.ts CLI", () => {
  const scriptPath = join(import.meta.dirname, "..", "prereqs.ts");
  const runCli = (...cliArgs: string[]) => spawnSync(process.execPath, [scriptPath, ...cliArgs], { encoding: "utf8" });

  it("prints usage and exits 0 on --help without running checks", () => {
    const r = runCli("--help");
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe(PREREQS_USAGE);
    expect(r.stderr).toBe("");
  });

  it("exits 1 with a clear message on unknown flags, missing --ports, empty --ports, and bad ports", () => {
    const unknown = runCli("--unknown");
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain("Unknown argument: --unknown");

    const missingPorts = runCli("--ports");
    expect(missingPorts.status).toBe(1);
    expect(missingPorts.stderr).toContain("--ports requires");

    const emptyPorts = runCli("--ports", "");
    expect(emptyPorts.status).toBe(1);
    expect(emptyPorts.stderr).toContain("--ports requires");

    const badServerPort = runCli("--server", "--ports", "80");
    expect(badServerPort.status).toBe(1);
    expect(badServerPort.stderr).toContain("1024 to 65535");
  });
});
