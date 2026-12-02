// Seccomp for Claude Code's sandbox on Linux: the apply-seccomp binary that blocks Unix
// sockets inside a sandboxed run. Without it Claude Code only warns ("seccomp not available
// - unix socket access not restricted"), so Crew fails closed and hires no one.
//
// What Claude Code takes (read from the 2.1.328 binary, 19 Nov 2026): sandbox.seccomp is
// {applyPath?, argv0?}. There is no bpfPath any more; the filter is built into apply-seccomp.
// @anthropic-ai/sandbox-runtime 0.0.75–0.0.81 ship only vendor/seccomp/{x64,arm64}/apply-seccomp.
//
// Two sources, .env first:
// - CREW_SECCOMP_APPLY: a full path the owner chose. Used as given.
// - "Prepare this server": the pinned package installed into Crew's data folder with
//   --ignore-scripts. Its file must hash to the pinned sha256 before every start.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";

export const SANDBOX_RUNTIME = {
  name: "@anthropic-ai/sandbox-runtime",
  version: "0.0.81",
  /** The registry's integrity for the 0.0.81 tarball; npm checks it on install. */
  integrity: "sha512-bjHDu87gjIR7+Oxy9jPiK3v8CvSELCzfpXa3fjqfSKdvlZET2iF51xcXILWPayTpowB3xtZeQVf2JR916nVW/w==",
  /** sha256 of vendor/seccomp/<arch>/apply-seccomp in that tarball. */
  applySha256: {
    x64: "7effeb0f2d94f7b8bbb8d25a9b21fe77416e5f5c7e408cefea5a07f7560ca24a",
    arm64: "4fee55ac7f22dd023ba1674ff1c3fa1b502ef8121800a78ae1bc9c515091ab17",
  } as Record<string, string>,
} as const;

/** The binary, and the sha256 it must have when Crew installed it (none when .env names it). */
export interface Seccomp {
  applyPath: string;
  sha256?: string;
}

/**
 * CREW_SECCOMP_APPLY from .env: a full path (a relative one would resolve inside Crew's repo,
 * which agents can't read). CREW_SECCOMP_BPF is no longer used: Claude Code takes no bpf
 * file. Undefined when not set; a string says what's wrong.
 */
export function seccompFromEnv(env: Record<string, string | undefined>): Seccomp | string | undefined {
  const applyPath = env.CREW_SECCOMP_APPLY?.trim();
  if (!applyPath) return env.CREW_SECCOMP_BPF?.trim() ? "Set CREW_SECCOMP_APPLY to apply-seccomp's full path (CREW_SECCOMP_BPF isn't used any more)" : undefined;
  if (!isAbsolute(applyPath)) return "CREW_SECCOMP_APPLY must be a full path (a relative one would be in a folder agents can't read)";
  return { applyPath };
}

/** The pinned file's hash for this machine's architecture, or null when there's no build for it. */
export function pinnedSha256(arch: string = process.arch): string | null {
  return SANDBOX_RUNTIME.applySha256[arch] ?? null;
}

/** The copy Prepare installed (instance.seccompApply), checked against the pin. */
export function seccompFromInstance(applyPath: string | null, arch: string = process.arch): Seccomp | undefined {
  const sha256 = pinnedSha256(arch);
  if (!applyPath || !sha256) return undefined;
  return { applyPath, sha256 };
}

export function sha256File(path: string): string | null {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return null;
  }
}

/** True when the apply-seccomp Weemuu uses is on disk with its pinned sha256: Prepare needn't install it again. */
export function seccompInstalled(s: Seccomp | undefined): boolean {
  return s !== undefined && sha256File(s.applyPath) === s.sha256;
}

/** Where Prepare puts the package, and the binary inside it. */
export function seccompInstallPaths(dataDir: string, arch: string = process.arch) {
  const prefix = join(dataDir, "sandbox-runtime");
  return { prefix, applyPath: join(prefix, "node_modules", "@anthropic-ai", "sandbox-runtime", "vendor", "seccomp", arch, "apply-seccomp") };
}

/** npm next to this Node (the install's own), else npm on PATH. */
export function npmCommand(execPath = process.execPath): string {
  const local = join(dirname(execPath), "npm");
  return existsSync(local) ? local : "npm";
}

/**
 * Installs the pinned package into <dataDir>/sandbox-runtime as this user: exact version,
 * no install scripts, no audit. Then checks apply-seccomp hashes to the pin. Resolves with
 * its path, or rejects saying why.
 */
export async function installSeccomp(o: { dataDir: string; npm?: string; arch?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv }): Promise<string> {
  const arch = o.arch ?? process.arch;
  const expected = pinnedSha256(arch);
  if (!expected) throw new Error(`no pinned apply-seccomp for ${arch}`);
  const { prefix, applyPath } = seccompInstallPaths(o.dataDir, arch);
  await mkdir(prefix, { recursive: true });
  const code = await new Promise<number | null>((resolve) => {
    const child = spawn(
      o.npm ?? npmCommand(),
      ["install", "--prefix", prefix, "--ignore-scripts", "--no-save", "--no-package-lock", "--no-audit", "--no-fund", "--save-exact", `${SANDBOX_RUNTIME.name}@${SANDBOX_RUNTIME.version}`],
      { env: o.env ?? process.env, stdio: "ignore" },
    );
    const timer = setTimeout(() => child.kill(), o.timeoutMs ?? 5 * 60_000);
    child.on("error", () => (clearTimeout(timer), resolve(null)));
    child.on("exit", (c) => (clearTimeout(timer), resolve(c)));
  });
  if (code !== 0) throw new Error("npm install failed");
  const got = sha256File(applyPath);
  if (got !== expected) throw new Error(got ? "apply-seccomp isn't the pinned file" : "apply-seccomp wasn't installed");
  return applyPath;
}
