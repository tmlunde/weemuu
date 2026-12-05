import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cliScript } from "./cli.ts";

describe("the weemuu command", () => {
  it("runs setup-link with the app's node, and enable-https with the app folder", () => {
    const dir = mkdtempSync(join(tmpdir(), "weemuu-cli-"));
    const app = join(dir, "app");
    const bin = join(dir, "bin");
    // Stand-ins that print what they were run with.
    spawnSync("mkdir", ["-p", join(app, "scripts"), bin]);
    writeFileSync(join(bin, "node"), '#!/usr/bin/env bash\necho "node $PWD $*"\n');
    chmodSync(join(bin, "node"), 0o755);
    writeFileSync(join(app, "scripts", "enable-https.sh"), 'echo "enable-https $*"\n');
    const cli = join(dir, "weemuu");
    writeFileSync(cli, cliScript({ appDir: app, nodeBin: bin }), { mode: 0o755 });
    const run = (...args: string[]) => spawnSync(cli, args, { encoding: "utf8" });
    expect(run("setup-link", "--base-url", "https://t.example.com").stdout.trim()).toBe(`node ${app} scripts/setup-link.ts --base-url https://t.example.com`);
    expect(run("enable-https", "t.example.com").stdout.trim()).toBe(`enable-https --app-dir ${app} t.example.com`);
    const usage = "Usage: weemuu setup-link [--base-url URL]\n       weemuu enable-https DOMAIN [ALIAS...]   (once, as root)";
    for (const args of [[], ["help"], ["-h"], ["--help"]]) {
      const res = run(...args);
      expect(res.status).toBe(0);
      expect(res.stdout).toBe(`${usage}\n`);
      expect(res.stderr).toBe("");
    }
    const bad = run("nonsense");
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe("");
    expect(bad.stderr).toBe(`weemuu: unknown command 'nonsense'\n${usage}\n`);
  });

  it("refuses paths it can't quote safely", () => {
    expect(() => cliScript({ appDir: "/home/x'y/app", nodeBin: "/n" })).toThrow(/quotes/);
    expect(() => cliScript({ appDir: "app", nodeBin: "/n" })).toThrow(/full path/);
  });
});
