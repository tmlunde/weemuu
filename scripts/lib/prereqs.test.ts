import { describe, expect, it } from "vitest";
import { TOOLS, checkTools, formatReport, postgresProblem, type Probe } from "./prereqs.ts";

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
