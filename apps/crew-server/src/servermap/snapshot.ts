// One run of a server's checks, read into a snapshot (plan "Real use" (b)): its services and
// containers, memory, disks, load, the commit in each deploy folder, and, with the probe, the
// weaknesses of how Weemuu gets in. Only lines of the checks list go out (checks.ts).
import { dockerInspect, FIXED, gitHead, gitRef, isContainerName, PROBE, type CheckResult } from "./checks.ts";
import { CHECK_USER } from "./server-script.ts";
import { parseCommit, parseDf, parseDockerInspect, parseDockerPs, parseGroups, parseHead, parseLoadavg, parseMeminfo, parseSshdT, parseSystemctl, parseUserName, type Container, type Load, type Memory, type Mount, type Unit, parseTimers } from "./parse.ts";

/** Each true is a weakness the card flags; null is unknown. */
export interface Flags {
  /** The key can run any command: no forced-command script answered. */
  keyAnyCommand: boolean | null;
  userSudo: boolean | null;
  rootLogin: boolean | null;
  passwordLogin: boolean | null;
  /** Weemuu logs in as a user that isn't its own weemuu. */
  sharedUser: boolean | null;
  /** The user is in the docker group, which is as good as root. */
  dockerGroup: boolean | null;
}
export type Access = "read_only" | "full";

export interface Deploy {
  dir: string;
  commit: string | null;
  ref: string | null;
  reason: string | null;
}

export interface Snapshot {
  at: string;
  /** At least the server answered. */
  ok: boolean;
  /** The forced-command script ran the checks; null if none ran. */
  forced: boolean | null;
  flags: Flags | null;
  checks: Record<string, { ok: boolean; reason: string | null }>;
  units: Unit[];
  /** Services a timer starts (systemctl list-timers); absent from an older snapshot or a server that refused it. */
  timers?: { timer: string; activates: string }[];
  /** Null when Docker isn't there or can't be read (checks.docker says which). */
  containers: (Container & { imageId: string | null })[] | null;
  memory: Memory | null;
  disk: Mount[];
  load: Load | null;
  deploys: Deploy[];
}

export const MAX_INSPECT = 30;
export const MAX_DEPLOY_DIRS = 20;

/** Read only, read-write or unknown: read only needs a forced key, no sudo and no docker group. */
export function accessOf(f: Flags): Access | null {
  if (f.keyAnyCommand === false && f.userSudo === false && f.dockerGroup === false) return "read_only";
  if (f.keyAnyCommand || f.userSudo || f.dockerGroup) return "full";
  return null;
}

/** The probe's four lines, read into flags. */
export async function probe(run: (line: string) => Promise<CheckResult>, checks: Snapshot["checks"] = {}): Promise<Flags> {
  const user = await run(PROBE.user);
  const groups = await run(PROBE.groups);
  const sudo = await run(PROBE.sudo);
  const sshd = await run(PROBE.sshd);
  for (const [k, r] of [["probe.user", user], ["probe.groups", groups], ["probe.sudo", sudo], ["probe.sshd", sshd]] as const) checks[k] = { ok: r.ok, reason: r.reason };
  const name = user.ok ? parseUserName(user.out) : null;
  const gs = groups.ok ? parseGroups(groups.out) : null;
  const settings = sshd.ok ? parseSshdT(sshd.out) : { passwordAuth: null, rootLogin: null };
  const answered = [user, groups, sudo, sshd].find((r) => r.code !== null);
  // sudo -n true: 0 is sudo without a password; a refusal (1) or no sudo at all (127) is none.
  const sudoNo = sudo.code === 1 || sudo.code === 127;
  return {
    keyAnyCommand: answered ? !answered.forced : null,
    userSudo: sudo.ok ? true : gs?.some((g) => g === "sudo" || g === "admin" || g === "wheel") ? true : sudoNo ? false : null,
    rootLogin: settings.rootLogin,
    passwordLogin: settings.passwordAuth,
    sharedUser: name === null ? null : name !== CHECK_USER,
    dockerGroup: gs === null ? null : gs.includes("docker"),
  };
}

/** Every check once: the fixed ones, an inspect per container (up to 30), and each deploy folder's commit. */
export async function takeSnapshot(run: (line: string) => Promise<CheckResult>, o: { deployDirs: string[]; probe: boolean; now: () => Date }): Promise<Snapshot> {
  const checks: Snapshot["checks"] = {};
  const flags = o.probe ? await probe(run, checks) : null;
  const one = async (id: string, line: string) => {
    const r = await run(line);
    checks[id] = { ok: r.ok, reason: r.reason };
    return r;
  };
  const sys = await one("systemctl", FIXED.systemctl);
  const dk = await one("docker", FIXED.docker);
  const mem = await one("meminfo", FIXED.meminfo);
  const df = await one("df", FIXED.df);
  const la = await one("loadavg", FIXED.loadavg);
  // Optional: an older checker script on the server refuses it, and the check is as before.
  const tm = await one("timers", FIXED.timers);
  let containers: Snapshot["containers"] = null;
  if (dk.ok) {
    containers = [];
    for (const [i, c] of parseDockerPs(dk.out).entries()) {
      let imageId: string | null = null;
      if (i < MAX_INSPECT && isContainerName(c.name)) {
        const r = await run(dockerInspect(c.name));
        imageId = r.ok ? (parseDockerInspect(r.out)?.imageId ?? null) : null;
      }
      containers.push({ ...c, imageId });
    }
  }
  const deploys: Deploy[] = [];
  for (const dir of [...new Set(o.deployDirs)].slice(0, MAX_DEPLOY_DIRS)) {
    const head = await one(`git:${dir}`, gitHead(dir));
    if (!head.ok) {
      deploys.push({ dir, commit: null, ref: null, reason: head.reason === "Not there on this server." ? "There's no git checkout in this folder." : head.reason });
      continue;
    }
    const h = parseHead(head.out);
    if (!h) deploys.push({ dir, commit: null, ref: null, reason: "Its .git/HEAD isn't one Weemuu can read." });
    else if ("commit" in h) deploys.push({ dir, commit: h.commit, ref: null, reason: null });
    else {
      const ref = await run(gitRef(dir, h.ref));
      const commit = ref.ok ? parseCommit(ref.out) : null;
      // A branch kept only in packed-refs has no file of its own: the branch is still known.
      deploys.push({ dir, commit, ref: h.ref, reason: commit ? null : "Its branch's commit isn't in a file Weemuu reads (packed refs)." });
    }
  }
  const results = [sys, dk, mem, df, la];
  const answered = results.find((r) => r.code !== null);
  return {
    at: o.now().toISOString(),
    ok: results.some((r) => r.ok),
    forced: answered ? answered.forced : null,
    flags,
    checks,
    units: sys.ok ? parseSystemctl(sys.out) : [],
    timers: tm.ok ? parseTimers(tm.out) : [],
    containers,
    memory: mem.ok ? parseMeminfo(mem.out) : null,
    disk: df.ok ? parseDf(df.out) : [],
    load: la.ok ? parseLoadavg(la.out) : null,
    deploys,
  };
}
