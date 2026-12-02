// Setup's last step: can each role be hired on this machine? Hired agents run in Claude
// Code's OS sandbox and fail closed without it (hire/runconfig.ts), and each needs the
// crew-sandbox clone (hire/sandbox.ts) and some free memory. Each missing piece is named,
// with the one root line that fixes it where there is one.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { freemem, totalmem } from "node:os";
import { HIRE_ROLES } from "../roles.ts";
import { sha256File, type Seccomp } from "../hire/seccomp.ts";

export type Missing =
  | "bwrap"
  | "socat"
  | "userns"
  | "seccomp"
  | "sandbox"
  | "memory"
  | "sandbox_exec"
  | "platform";

export interface ReadinessDeps {
  platform: NodeJS.Platform;
  has: (cmd: string) => boolean;
  run: (cmd: string, args: string[]) => number;
  seccomp: Seccomp | string | undefined;
  /** True when .env sets CREW_SECCOMP_APPLY: then Prepare leaves seccomp alone. */
  seccompInEnv?: boolean;
  hash?: (path: string) => string | null;
  /** The crew-sandbox clone (checkSandbox). */
  sandbox: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  memory?: () => { availableMb: number; totalMb: number };
}

/** About what one more agent run takes, with the rest of Weemuu already running. */
export const MIN_AVAILABLE_MB = 600;

const LABELS: Record<Missing, string> = {
  bwrap: "bubblewrap",
  socat: "socat",
  userns: "user namespaces (blocked by AppArmor)",
  seccomp: "a safety filter for the commands Weemuus run",
  sandbox: "a practice repo",
  memory: `${MIN_AVAILABLE_MB} MB of free memory`,
  sandbox_exec: "macOS's sandbox-exec",
  platform: "macOS or Linux",
};

/** What the Prepare button fixes as this user, with no root. */
const PREPARE = new Set<Missing>(["sandbox"]);

export type PrepareJob = {
  state: "idle" | "running" | "failed";
  error: null | "prepare_failed";
};

/**
 * "Prepare this server": does what needs no root, as this user, one run at a time: cloning
 * crew-sandbox (scripts/sandbox.ts, as `pnpm sandbox` does) and, on Linux, installing the
 * pinned apply-seccomp (hire/seccomp.ts) unless .env names one.
 */
export function createPrepare(run: () => Promise<boolean>) {
  let job: PrepareJob = { state: "idle", error: null };
  let running: Promise<boolean> | null = null;
  const begin = (): Promise<boolean> => {
    job = { state: "running", error: null };
    running = run()
      .catch(() => false)
      .then((ok) => {
        job = ok ? { state: "idle", error: null } : { state: "failed", error: "prepare_failed" };
        running = null;
        return ok;
      });
    return running;
  };
  return {
    state: () => job,
    start(): { prepare: PrepareJob } | null {
      if (job.state === "running") return null;
      void begin();
      return { prepare: job };
    },
    /** Prepares and waits for it: one already running is waited for, not started twice. */
    run(): Promise<boolean> {
      return running ?? begin();
    },
  };
}

/**
 * Ubuntu 24.04's way to let one program make user namespaces: an AppArmor profile for
 * /usr/bin/bwrap with `userns,`, instead of switching the restriction off for the whole
 * server (kernel.apparmor_restrict_unprivileged_userns=0), which the README keeps only as
 * a fallback.
 */
export const BWRAP_APPARMOR_FIX =
  "printf 'abi <abi/4.0>,\\ninclude <tunables/global>\\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\\n  userns,\\n  include if exists <local/bwrap>\\n}\\n' | sudo tee /etc/apparmor.d/bwrap >/dev/null && sudo apparmor_parser -r /etc/apparmor.d/bwrap";
const USERNS_FIX = BWRAP_APPARMOR_FIX;

const MB = 2 ** 20;

/** Linux: MemAvailable from /proc/meminfo, in MB. */
export function linuxAvailableMb(meminfo: string): number | null {
  const m = /^MemAvailable:\s+(\d+) kB$/m.exec(meminfo);
  return m ? Math.round(Number(m[1]) / 1024) : null;
}

/** macOS: free, inactive, speculative and purgeable pages from vm_stat, in MB. Node's freemem() counts only free pages there. */
export function macAvailableMb(vmStat: string): number | null {
  const page = /page size of (\d+) bytes/.exec(vmStat);
  if (!page) return null;
  let pages = 0;
  for (const name of ["free", "inactive", "speculative", "purgeable"]) {
    const m = new RegExp(`^Pages ${name}:\\s+(\\d+)\\.`, "m").exec(vmStat);
    if (m) pages += Number(m[1]);
  }
  return Math.round((pages * Number(page[1])) / MB);
}

export function availableMemory(platform: NodeJS.Platform = process.platform): {
  availableMb: number;
  totalMb: number;
} {
  let available: number | null = null;
  try {
    if (platform === "linux")
      available = linuxAvailableMb(readFileSync("/proc/meminfo", "utf8"));
    else if (platform === "darwin")
      available = macAvailableMb(
        execFileSync("vm_stat", { encoding: "utf8", timeout: 5000 }),
      );
  } catch {
    available = null;
  }
  return {
    availableMb: available ?? Math.round(freemem() / MB),
    totalMb: Math.round(totalmem() / MB),
  };
}

export async function readiness(deps: ReadinessDeps) {
  const memory = (deps.memory ?? (() => availableMemory(deps.platform)))();
  const missing: Missing[] = [];
  if (deps.platform === "darwin") {
    if (!deps.has("/usr/bin/sandbox-exec")) missing.push("sandbox_exec");
  } else if (deps.platform === "linux") {
    for (const c of ["bwrap", "socat"] as const)
      if (!deps.has(c)) missing.push(c);
    // bubblewrap is there but can't make its namespaces: Ubuntu 24.04's AppArmor default.
    if (
      !missing.includes("bwrap") &&
      deps.run("bwrap", ["--ro-bind", "/", "/", "true"]) !== 0
    )
      missing.push("userns");
    const s = deps.seccomp;
    const pinnedOk = (x: Seccomp) =>
      !x.sha256 || (deps.hash ?? sha256File)(x.applyPath) === x.sha256;
    if (!s || typeof s === "string" || !deps.has(s.applyPath) || !pinnedOk(s))
      missing.push("seccomp");
  } else missing.push("platform");
  if (!(await deps.sandbox()).ok) missing.push("sandbox");
  if (memory.availableMb < MIN_AVAILABLE_MB) missing.push("memory");

  const fixes: string[] = [];
  const apt = (["bwrap", "socat"] as const)
    .filter((m) => missing.includes(m))
    .map((m) => (m === "bwrap" ? "bubblewrap" : "socat"));
  if (apt.length) fixes.push(`sudo apt install -y ${apt.join(" ")}`);
  if (missing.includes("userns")) fixes.push(USERNS_FIX);
  const fix = fixes.length ? fixes.join(" && ") : null;

  // Every role runs the same way today; the list leaves room for roles that differ.
  return {
    memory,
    roles: HIRE_ROLES.map((r) => ({
      id: r.id,
      ready: missing.length === 0,
      missing: missing.map((what) => ({
        what,
        label: LABELS[what],
        prepare:
          PREPARE.has(what) || (what === "seccomp" && !deps.seccompInEnv),
      })),
      fix,
    })),
  };
}
