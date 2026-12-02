// A snapshot from a fake server that answers with the cleaned real outputs (fixtures/).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dockerInspect, FIXED, gitHead, gitRef, PROBE, type CheckResult } from "./checks.ts";
import { accessOf, takeSnapshot } from "./snapshot.ts";

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const SHA = "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d";
const ok = (out: string, forced = true): CheckResult => ({ ok: true, out, forced, reason: null, code: 0 });
const fail = (code: number, reason: string, forced = true): CheckResult => ({ ok: false, out: "", forced, reason, code });
const now = () => new Date("2026-11-22T15:00:00Z");

function server(over: Record<string, CheckResult> = {}, forced = true) {
  const asked: string[] = [];
  const answers: Record<string, CheckResult> = {
    [PROBE.user]: ok("weemuu\n", forced),
    [PROBE.groups]: ok("weemuu\n", forced),
    [PROBE.sudo]: fail(1, "It didn't work on this server.", forced),
    [PROBE.sshd]: fail(1, "It didn't work on this server.", forced),
    [FIXED.systemctl]: ok(fx("systemctl.txt"), forced),
    [FIXED.docker]: ok(fx("docker-ps.jsonl"), forced),
    [dockerInspect("shop-api-1")]: ok(fx("docker-inspect.txt"), forced),
    [FIXED.meminfo]: ok(fx("meminfo.txt"), forced),
    [FIXED.df]: ok(fx("df.txt"), forced),
    [FIXED.loadavg]: ok(fx("loadavg.txt"), forced),
    [gitHead("/srv/shop")]: ok("ref: refs/heads/main\n", forced),
    [gitRef("/srv/shop", "refs/heads/main")]: ok(`${SHA}\n`, forced),
    [gitHead("/srv/pinned")]: ok(`${SHA}\n`, forced),
    ...over,
  };
  const run = async (line: string) => (asked.push(line), answers[line] ?? fail(1, "Not there on this server.", forced));
  return { run, asked };
}

describe("a server's snapshot", () => {
  it("holds what runs there, the machine's numbers and each deploy folder's commit", async () => {
    const { run, asked } = server();
    const s = await takeSnapshot(run, { deployDirs: ["/srv/shop", "/srv/pinned", "/srv/none"], probe: true, now });
    expect(s).toMatchObject({ at: "2026-11-22T15:00:00.000Z", ok: true, forced: true, memory: { totalBytes: 3905940 * 1024 }, load: { one: 0.65 } });
    expect(s.units.filter((u) => u.group === "app").map((u) => u.unit)).toEqual(["app-api.service", "review-api.service", "planner.service"]);
    expect(s.containers!.map((c) => [c.name, c.imageId?.slice(0, 13) ?? null])).toEqual([["shop-api-1", "sha256:4f53cd"], ["shop-caddy-1", null], ["old-worker", null]]);
    expect(s.deploys).toEqual([
      { dir: "/srv/shop", commit: SHA, ref: "refs/heads/main", reason: null },
      { dir: "/srv/pinned", commit: SHA, ref: null, reason: null },
      { dir: "/srv/none", commit: null, ref: null, reason: "There's no git checkout in this folder." },
    ]);
    // The safe setup: a forced key, no sudo, no docker group; sshd's settings unknown without root.
    expect(s.flags).toEqual({ keyAnyCommand: false, userSudo: false, rootLogin: null, passwordLogin: null, sharedUser: false, dockerGroup: false });
    expect(accessOf(s.flags!)).toBe("read_only");
    // Only lines on the list went out (the fake answers no others), each once.
    expect(new Set(asked).size).toBe(asked.length);
  });

  it("flags each weakness of an override, and says read-write", async () => {
    const { run } = server(
      {
        [PROBE.user]: ok("deploy\n", false),
        [PROBE.groups]: ok("deploy sudo docker\n", false),
        [PROBE.sudo]: ok("", false),
        [PROBE.sshd]: ok("passwordauthentication yes\npermitrootlogin prohibit-password\n", false),
      },
      false,
    );
    const s = await takeSnapshot(run, { deployDirs: [], probe: true, now });
    expect(s.flags).toEqual({ keyAnyCommand: true, userSudo: true, rootLogin: true, passwordLogin: true, sharedUser: true, dockerGroup: true });
    expect(accessOf(s.flags!)).toBe("full");
    expect(s.forced).toBe(false);
  });

  it("says Docker can't be read, and runs no probe on a scheduled check", async () => {
    const { run, asked } = server({ [FIXED.docker]: fail(1, "Weemuu's user may not read it.") });
    const s = await takeSnapshot(run, { deployDirs: [], probe: false, now });
    expect(s.containers).toBeNull();
    expect(s.checks.docker).toEqual({ ok: false, reason: "Weemuu's user may not read it." });
    expect(s.flags).toBeNull();
    expect(asked.some((l) => Object.values(PROBE).includes(l as never))).toBe(false);
  });

  it("is not ok when the server didn't answer at all", async () => {
    const down: CheckResult = { ok: false, out: "", forced: false, reason: "Weemuu couldn't reach the server.", code: null };
    const s = await takeSnapshot(async () => down, { deployDirs: ["/srv/shop"], probe: true, now });
    expect(s).toMatchObject({ ok: false, forced: null, units: [], containers: null, memory: null });
    expect(s.flags).toEqual({ keyAnyCommand: null, userSudo: null, rootLogin: null, passwordLogin: null, sharedUser: null, dockerGroup: null });
    expect(accessOf(s.flags!)).toBeNull();
  });
});
