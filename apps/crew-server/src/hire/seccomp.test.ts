// The pinned apply-seccomp: the right file for the architecture, installed with npm as this
// user without install scripts, and refused when its hash isn't the pin.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installSeccomp, pinnedSha256, SANDBOX_RUNTIME, seccompFromInstance, seccompInstalled, seccompInstallPaths } from "./seccomp.ts";

describe("the pin", () => {
  it("is exact, and has a hash for both Linux architectures", () => {
    expect(SANDBOX_RUNTIME.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(SANDBOX_RUNTIME.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/);
    for (const a of ["x64", "arm64"]) expect(pinnedSha256(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(pinnedSha256("ia32")).toBeNull();
    expect(seccompFromInstance("/d/apply-seccomp", "x64")).toEqual({ applyPath: "/d/apply-seccomp", sha256: pinnedSha256("x64") });
    expect(seccompFromInstance(null, "x64")).toBeUndefined();
    expect(seccompFromInstance("/d/apply-seccomp", "ia32")).toBeUndefined();
  });
});

describe("installSeccomp", () => {
  let dir: string;
  let npmLog: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "crew-seccomp-"));
    npmLog = join(dir, "npm-args");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** A fake npm that logs its arguments and writes `content` where apply-seccomp goes. */
  function fakeNpm(content: string, exit = 0) {
    const f = join(dir, "npm");
    const target = seccompInstallPaths(join(dir, "data"), "x64").applyPath;
    writeFileSync(f, `#!/bin/sh\necho "$@" > ${npmLog}\nmkdir -p "${join(target, "..")}"\nprintf '%s' '${content}' > "${target}"\nexit ${exit}\n`);
    chmodSync(f, 0o755);
    return f;
  }

  it("runs npm with the exact version, no install scripts, into the data folder", async () => {
    const content = "pinned";
    const sha = createHash("sha256").update(content).digest("hex");
    const original = SANDBOX_RUNTIME.applySha256.x64;
    SANDBOX_RUNTIME.applySha256.x64 = sha;
    try {
      const path = await installSeccomp({ dataDir: join(dir, "data"), npm: fakeNpm(content), arch: "x64" });
      expect(path).toBe(seccompInstallPaths(join(dir, "data"), "x64").applyPath);
      const args = readFileSync(npmLog, "utf8").trim();
      expect(args).toContain(`--prefix ${join(dir, "data", "sandbox-runtime")}`);
      expect(args).toContain("--ignore-scripts");
      expect(args).toContain(`@anthropic-ai/sandbox-runtime@${SANDBOX_RUNTIME.version}`);
    } finally {
      SANDBOX_RUNTIME.applySha256.x64 = original!;
    }
  });

  it("refuses a file that isn't the pinned one, and a failed npm", async () => {
    await expect(installSeccomp({ dataDir: join(dir, "data"), npm: fakeNpm("something else"), arch: "x64" })).rejects.toThrow(/isn't the pinned file/);
    await expect(installSeccomp({ dataDir: join(dir, "data"), npm: fakeNpm("x", 1), arch: "x64" })).rejects.toThrow(/npm install failed/);
    await expect(installSeccomp({ dataDir: join(dir, "data"), arch: "ia32" })).rejects.toThrow(/no pinned/);
  });
});

describe("seccompInstalled", () => {
  it("is true only for the file with its pinned sha256, so a second Prepare doesn't install again", () => {
    const dir = mkdtempSync(join(tmpdir(), "seccomp-"));
    try {
      const path = join(dir, "apply-seccomp");
      writeFileSync(path, "binary");
      const sha256 = createHash("sha256").update("binary").digest("hex");
      expect(seccompInstalled({ applyPath: path, sha256 })).toBe(true);
      expect(seccompInstalled({ applyPath: path, sha256: "0".repeat(64) })).toBe(false);
      expect(seccompInstalled({ applyPath: join(dir, "gone"), sha256 })).toBe(false);
      expect(seccompInstalled(undefined)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
