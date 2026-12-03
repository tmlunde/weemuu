// The read-only server checks (plan "Real use" (b), the owner's allowlist minus pm2). Weemuu
// itself runs them, over the server's pinned key and host key; no agent runs them, agents only
// see the results. This is the whole list: each check is one exact command line. The only values
// from outside are container names (from docker ps) and deploy folders (from the repo or the
// owner), each held to a strict pattern and single-quoted.
//
// The same lines are what the forced-command script on the server takes (server-script.ts): with
// it, the server itself runs nothing else, and its first output line is a marker, so Weemuu knows
// the key can't run anything else. Without it (the owner's override), the key could run anything,
// and the card says so.
//
// Every call: BatchMode, the pinned known_hosts only, no pty, 20 s, 256 KB of output.
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Secret } from "../secret.ts";
import { keyFileText, sshArgs, type ServerAddress } from "../connections/servers.ts";
import { withPrivateTemp } from "../connections/temp.ts";

export const CHECK_TIMEOUT_MS = 20_000;
export const CHECK_MAX_BYTES = 256 * 1024;
/** The script's first line when it ran the check (server-script.ts). */
export const MARKER = "weemuu-check 1";

/** The fixed checks: id → the exact command line. */
export const FIXED = {
  systemctl: "systemctl list-units --type=service --all --no-pager --plain --no-legend",
  docker: "docker ps --all --no-trunc --format '{{json .}}'",
  meminfo: "cat /proc/meminfo",
  df: "df -P -B1",
  loadavg: "cat /proc/loadavg",
  /** Which services a timer starts: those stop between runs by design (docs/plans/servers.md §2). */
  timers: "systemctl list-timers --all --no-pager --plain --no-legend",
} as const;
export type FixedCheck = keyof typeof FIXED;

/**
 * The probe: who Weemuu is on the server, and what that user and sshd allow, so the card can
 * flag each weakness. Run on Test and on Check now, not on a schedule: sudo -n logs a line in
 * the server's auth log each time. sshd -T needs root on most servers; without it, "unknown".
 */
export const PROBE = {
  user: "id -un",
  groups: "id -Gn",
  sudo: "sudo -n true",
  sshd: "/usr/sbin/sshd -T",
} as const;

const CONTAINER = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const DIR = /^\/[A-Za-z0-9._/-]{1,200}$/;
const BRANCH_REF = /^refs\/heads\/[A-Za-z0-9._/-]{1,200}$/;
const noDots = (p: string) => !p.split("/").some((x) => x === ".." || x === ".") && !p.includes("//");

export const isContainerName = (s: string) => CONTAINER.test(s);
/** A deploy folder Weemuu may read .git/HEAD in: absolute, plain characters, no . or .. parts. */
export function parseDeployDir(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const d = raw.trim().replace(/\/+$/, "");
  return DIR.test(d) && noDots(d) ? d : null;
}

/** The checks with one value: each builds its exact line, or refuses. */
export const dockerInspect = (name: string): string => {
  if (!CONTAINER.test(name)) throw new Error("not a container name");
  return `docker inspect --format '{{.Config.Image}} {{.Image}}' -- '${name}'`;
};
export const gitHead = (dir: string): string => {
  if (parseDeployDir(dir) !== dir) throw new Error("not a deploy folder");
  return `cat -- '${dir}/.git/HEAD'`;
};
export const gitRef = (dir: string, ref: string): string => {
  if (parseDeployDir(dir) !== dir || !BRANCH_REF.test(ref) || !noDots(ref)) throw new Error("not a deploy folder's branch");
  return `cat -- '${dir}/.git/${ref}'`;
};

/**
 * The survey (plan "Terminal feel", M4): what Weemuu reads, on the owner's "Map my servers", to
 * tie each running thing to its folder and repo, and each web address to what serves it. Reads
 * only, like the rest: no line writes, starts or stops anything.
 */
export const SURVEY = {
  gitDirs: "find /srv /opt /var/www /home -maxdepth 4 -name .git -type d -prune",
  nginxSites: "ls -1 -- /etc/nginx/sites-enabled",
  caddy: "cat /etc/caddy/Caddyfile",
} as const;

const UNIT = /^[A-Za-z0-9][A-Za-z0-9@_.:-]{0,120}\.service$/;
const SITE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
export const isUnitName = (s: string) => UNIT.test(s);
export const isSiteName = (s: string) => SITE.test(s);

/** A unit's folder and what it starts. */
export const unitShow = (unit: string): string => {
  if (!UNIT.test(unit)) throw new Error("not a unit name");
  return `systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- '${unit}'`;
};
/** A container's labels: Compose writes the folder it was started from there. */
export const dockerLabels = (name: string): string => {
  if (!CONTAINER.test(name)) throw new Error("not a container name");
  return `docker inspect --format '{{json .Config.Labels}}' -- '${name}'`;
};
/** A folder's git remote. */
export const gitConfig = (dir: string): string => {
  if (parseDeployDir(dir) !== dir) throw new Error("not a folder");
  return `cat -- '${dir}/.git/config'`;
};
/** One enabled nginx site. */
export const nginxSite = (name: string): string => {
  if (!SITE.test(name)) throw new Error("not a site name");
  return `cat -- '/etc/nginx/sites-enabled/${name}'`;
};
/** A Caddyfile next to a Compose project (Caddy in a container). */
export const folderCaddy = (dir: string): string => {
  if (parseDeployDir(dir) !== dir) throw new Error("not a folder");
  return `cat -- '${dir}/Caddyfile'`;
};

/** Every line Weemuu may send: the fixed ones, and the patterns of those with a value. */
export function isAllowed(line: string): boolean {
  if ((Object.values(FIXED) as string[]).includes(line) || (Object.values(PROBE) as string[]).includes(line) || (Object.values(SURVEY) as string[]).includes(line)) return true;
  let s = /^systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- '([^']*)'$/.exec(line);
  if (s) return UNIT.test(s[1]!);
  s = /^docker inspect --format '\{\{json \.Config\.Labels\}\}' -- '([^']*)'$/.exec(line);
  if (s) return CONTAINER.test(s[1]!);
  s = /^cat -- '([^']*)\/\.git\/config'$/.exec(line);
  if (s) return parseDeployDir(s[1]) === s[1];
  s = /^cat -- '\/etc\/nginx\/sites-enabled\/([^']*)'$/.exec(line);
  if (s) return SITE.test(s[1]!);
  s = /^cat -- '([^']*)\/Caddyfile'$/.exec(line);
  if (s) return parseDeployDir(s[1]) === s[1];
  let m = /^docker inspect --format '\{\{\.Config\.Image\}\} \{\{\.Image\}\}' -- '([^']*)'$/.exec(line);
  if (m) return CONTAINER.test(m[1]!);
  m = /^cat -- '([^']*)\/\.git\/HEAD'$/.exec(line);
  if (m) return parseDeployDir(m[1]) === m[1];
  m = /^cat -- '([^']*)\/\.git\/(refs\/heads\/[^']*)'$/.exec(line);
  if (m) return parseDeployDir(m[1]) === m[1] && BRANCH_REF.test(m[2]!) && noDots(m[2]!);
  return false;
}

/** `env` replaces the default clean env (PATH and LANG only) whole; `cwd` defaults to the current folder. */
export type Exec = (cmd: string, args: string[], o: { timeoutMs: number; maxBytes: number; env?: Record<string, string>; cwd?: string }) => Promise<{ code: number | null; stdout: string; stderr: string; tooBig: boolean; timedOut: boolean }>;

/** Runs one program with stdout capped: past maxBytes it is killed and says so. */
export const execCommand: Exec = (cmd, args, o) =>
  new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env: o.env ?? { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C" }, ...(o.cwd ? { cwd: o.cwd } : {}) });
    const out: Buffer[] = [];
    let bytes = 0;
    let tooBig = false;
    let timedOut = false;
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => {
      bytes += d.length;
      if (bytes > o.maxBytes) {
        tooBig = true;
        child.kill("SIGKILL");
        return;
      }
      out.push(d);
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 4096) stderr += String(d);
    });
    const timer = setTimeout(() => ((timedOut = true), child.kill("SIGKILL")), o.timeoutMs);
    const done = (code: number | null) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr, tooBig, timedOut });
    };
    child.on("error", () => done(null));
    child.on("close", (code) => done(code));
  });

/** A command that ran and exited non-zero, in plain words. */
const whyFailed = (stderr: string) => (/command not found|not found|No such file/i.test(stderr) ? "Not there on this server." : /permission denied/i.test(stderr) ? "Weemuu's user may not read it." : "It didn't work on this server.");

export interface CheckResult {
  ok: boolean;
  /** Output without the script's marker. */
  out: string;
  /** The forced-command script ran it (its marker came first). */
  forced: boolean;
  /** Why it failed, in plain words. */
  reason: string | null;
  /** The command's exit code on the server; null when ssh itself failed. */
  code: number | null;
}

/**
 * A session for one server's checks: the key and pinned known_hosts in a 0700 temp folder for
 * the length of the run, removed after. Only lines on the list go out.
 */
export async function withServer<T>(o: { key: Secret; address: ServerAddress; knownHosts: string; exec?: Exec }, f: (run: (line: string) => Promise<CheckResult>) => Promise<T>): Promise<T> {
  if (!o.knownHosts.trim()) throw new Error("Weemuu checks a server only with its host key pinned. Press Test first.");
  const exec = o.exec ?? execCommand;
  return withPrivateTemp("weemuu-ssh-", async (dir) => {
    const keyPath = join(dir, "key");
    const khPath = join(dir, "known_hosts");
    await writeFile(keyPath, keyFileText(o.key.reveal()), { mode: 0o600 });
    await writeFile(khPath, `${o.knownHosts.trim()}\n`, { mode: 0o600 });
    const run = async (line: string): Promise<CheckResult> => {
      if (!isAllowed(line)) throw new Error("not on the checks list");
      // -T: no pty. The line is one argument; ssh sends it as the command (or the script's SSH_ORIGINAL_COMMAND).
      const r = await exec("ssh", ["-T", ...sshArgs(o.address, keyPath, khPath, true), line], { timeoutMs: CHECK_TIMEOUT_MS, maxBytes: CHECK_MAX_BYTES });
      const lines = r.stdout.split("\n");
      const forced = lines[0] === MARKER;
      const out = forced ? lines.slice(1).join("\n") : r.stdout;
      if (r.timedOut) return { ok: false, out: "", forced, reason: "It took over 20 seconds.", code: null };
      if (r.tooBig) return { ok: false, out: "", forced, reason: "It printed over 256 KB.", code: null };
      if (r.code === 255 || r.code === null) {
        if (/host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(r.stderr)) return { ok: false, out: "", forced, reason: "The server's host key isn't the pinned one.", code: null };
        if (/permission denied/i.test(r.stderr)) return { ok: false, out: "", forced, reason: "The server didn't take Weemuu's key.", code: null };
        return { ok: false, out: "", forced, reason: "Weemuu couldn't reach the server.", code: null };
      }
      if (r.code === 64 && /weemuu-check: not on the list/.test(r.stderr)) return { ok: false, out: "", forced: true, reason: "The script on the server is older than this Weemuu. Run the setup block again.", code: 64 };
      if (r.code !== 0) return { ok: false, out, forced, reason: whyFailed(r.stderr), code: r.code };
      return { ok: true, out, forced, reason: null, code: 0 };
    };
    return f(run);
  });
}

/**
 * Why a line failed here, naming what is missing (a Mac has no systemctl or /proc). The name comes
 * from the line, which is on the list, never from the program's own output.
 */
function localWhy(line: string, code: number, stderr: string): string {
  const prog = line.split(" ")[0]!;
  if (code === 127) return `${prog.replace(/^.*\//, "")} isn't on this server.`;
  const file = /^cat (?:-- )?'?([^' ]+)'?$/.exec(line)?.[1];
  if (file && /No such file/i.test(stderr)) return `${file} isn't on this server.`;
  return whyFailed(stderr);
}

/**
 * "This server": the same checks on the machine Weemuu runs on, as Weemuu's own OS
 * user, without ssh, a key or a host key. Only lines on the list run, each as `/bin/sh -c <line>`
 * (the lines are written for a shell, as ssh hands them to one), with the same clean env, 20 s
 * and 256 KB. Never forced: no script stands between Weemuu and this machine.
 */
export async function withLocal<T>(o: { exec?: Exec }, f: (run: (line: string) => Promise<CheckResult>) => Promise<T>): Promise<T> {
  const exec = o.exec ?? execCommand;
  const run = async (line: string): Promise<CheckResult> => {
    if (!isAllowed(line)) throw new Error("not on the checks list");
    const r = await exec("/bin/sh", ["-c", line], { timeoutMs: CHECK_TIMEOUT_MS, maxBytes: CHECK_MAX_BYTES });
    if (r.timedOut) return { ok: false, out: "", forced: false, reason: "It took over 20 seconds.", code: null };
    if (r.tooBig) return { ok: false, out: "", forced: false, reason: "It printed over 256 KB.", code: null };
    if (r.code === null) return { ok: false, out: "", forced: false, reason: "Weemuu couldn't run it on this server.", code: null };
    if (r.code !== 0) return { ok: false, out: r.stdout, forced: false, reason: localWhy(line, r.code, r.stderr), code: r.code };
    return { ok: true, out: r.stdout, forced: false, reason: null, code: 0 };
  };
  return f(run);
}
