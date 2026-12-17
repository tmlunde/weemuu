// Runs with kits (plan "Workshop", step 2): the programs of the agent's kits come first on its
// PATH, read-only; the tools folder is never writable; the network stays off; installers stay
// denied. Without kits, nothing changes.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { programScript, runConfig, writeRunConfig, type RunConfigInput } from "./runconfig.ts";

const data = shortTempDir("kitrc");
const tools = join(data, "tools");
const base: RunConfigInput = {
  agentId: "agent-k1",
  tmpRoot: "/tmp",
  cwd: join(data, "sandboxes", "agent-k1"),
  dataDir: data,
  home: "/home/owner",
  repoRoot: "/home/owner/crew",
  crewUrl: "http://127.0.0.1:3200",
  node: "/usr/bin/node",
  agentToolsMain: "/home/owner/crew/tools.ts",
  platform: "linux",
};
const kits = {
  programs: { python: join(tools, "cad@1/venv/bin/python"), blender: join(tools, "blender@4/blender") },
  readDirs: [join(tools, "cad@1"), join(tools, "python@3"), join(tools, "blender@4")],
  toolsDir: tools,
};
afterAll(() => import("node:fs").then((fs) => fs.rmSync(data, { recursive: true, force: true })));

describe("a run with kits", () => {
  it("puts the kits' programs first on PATH, readable and never writable", () => {
    const rc = runConfig({ ...base, kits });
    const binDir = join(data, "agents", "agent-k1", "bin");
    expect(rc.bin).toEqual({ dir: binDir, links: kits.programs });
    expect(rc.settings.env.PATH.split(":")[0]).toBe(binDir);
    expect(rc.settings.sandbox.filesystem.allowRead).toEqual(expect.arrayContaining([binDir, ...kits.readDirs]));
    expect(rc.settings.sandbox.filesystem.allowWrite).toEqual([base.cwd, rc.tmpDir]);
    expect(rc.settings.sandbox.filesystem.denyWrite).toEqual(expect.arrayContaining([binDir, tools]));
    expect(rc.settings.permissions.allow).toEqual(expect.arrayContaining(["Bash(python:*)", "Bash(blender:*)"]));
  });

  it("keeps the network off and installers denied", () => {
    const rc = runConfig({ ...base, kits });
    expect(rc.settings.sandbox.network.allowedDomains).toEqual([]);
    expect(rc.settings.permissions.deny).toEqual(expect.arrayContaining(["Bash(pip install:*)", "Bash(pip3 install:*)", "Bash(curl:*)"]));
  });

  it("sends the programs' caches to the run's own temp folder, and leaves HOME alone", () => {
    const rc = runConfig({ ...base, kits });
    expect(rc.settings.env.XDG_CACHE_HOME).toBe(join(rc.tmpDir, "cache"));
    expect(rc.settings.env.MPLCONFIGDIR).toBe(join(rc.tmpDir, "mpl"));
    expect(rc.settings.env).not.toHaveProperty("HOME");
  });

  it("runs only the solidcraft kit's own engine: named when the run has it, never downloaded", () => {
    const without = runConfig({ ...base, kits });
    expect(without.settings.env.SOLIDCRAFT_NO_DOWNLOAD).toBe("1");
    expect(without.settings.env).not.toHaveProperty("SOLIDCRAFT_CLI");
    const cli = join(tools, "solidcraft@0.66.0-1/SolidCraft.app/Contents/MacOS/solidcraft-cli");
    const rc = runConfig({ ...base, kits: { ...kits, programs: { ...kits.programs, "solidcraft-cli": cli } } });
    expect(rc.settings.env.SOLIDCRAFT_CLI).toBe(join(data, "agents", "agent-k1", "bin", "solidcraft-cli"));
    expect(rc.settings.env.SOLIDCRAFT_NO_DOWNLOAD).toBe("1");
    expect(rc.settings.permissions.allow).toContain("Bash(solidcraft-cli:*)");
  });

  it("changes nothing for an agent without kits", () => {
    const plain = runConfig(base);
    expect(plain.bin).toBeNull();
    expect(plain.settings.env.PATH.startsWith("/usr/bin/node") || plain.settings.env.PATH.startsWith("/usr/bin")).toBe(true);
    expect(plain.settings.env).not.toHaveProperty("XDG_CACHE_HOME");
    expect(plain.settings.env).not.toHaveProperty("SOLIDCRAFT_NO_DOWNLOAD");
    expect(plain.settings.permissions.allow.some((a) => a.startsWith("Bash(python"))).toBe(false);
    expect(runConfig({ ...base, kits: { programs: {}, readDirs: [], toolsDir: tools } }).bin).toBeNull();
  });

  it("refuses a program or folder outside Weemuu's tools folder, and odd names", () => {
    expect(() => runConfig({ ...base, kits: { ...kits, programs: { python: "/usr/bin/python3" } } })).toThrow(/tools folder/);
    expect(() => runConfig({ ...base, kits: { ...kits, readDirs: ["/home/owner"] } })).toThrow(/tools folder/);
    expect(() => runConfig({ ...base, kits: { ...kits, programs: { "../x": join(tools, "x") } } })).toThrow(/program name/);
  });

  it("writes each program as a small script that runs the real one, fresh at every start", async () => {
    const rc = runConfig({ ...base, kits });
    await writeRunConfig(rc);
    const py = join(rc.bin!.dir, "python");
    expect(readFileSync(py, "utf8")).toBe(programScript(kits.programs.python));
    expect(statSync(py).mode & 0o777).toBe(0o755);
    await writeRunConfig(runConfig(base));
    expect(existsSync(rc.bin!.dir)).toBe(false);
  });

  it("quotes a path with a quote in it", () => {
    expect(programScript("/t/it's/python")).toBe(`#!/bin/sh\nexec '/t/it'\\''s/python' "$@"\n`);
  });
});
