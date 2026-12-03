import { describe, expect, it } from "vitest";
import { parseSystemctl, parseTimers } from "./parse.ts";
import { issuesOf, lookText, newIssues } from "./issues.ts";
import type { Snapshot } from "./snapshot.ts";

const snap = (o: Partial<Snapshot> = {}) =>
  ({
    ok: true,
    units: parseSystemctl(
      [
        "ufw.service            loaded active   exited  Firewall",
        "certbot.service        loaded inactive dead    Certbot",
        "fleet-watchdog.service loaded failed   failed  Fleet watchdog",
        "cron.service           loaded inactive dead    Cron",
      ].join("\n"),
    ),
    timers: parseTimers("n/a n/a certbot.timer certbot.service"),
    containers: [],
    disk: [{ mount: "/", sizeBytes: 100, usedBytes: 97 }],
    memory: { totalBytes: 100, availableBytes: 60 },
    ...o,
  }) as unknown as Snapshot;

describe("what a check found (docs/plans/servers.md §3)", () => {
  it("names what isn't fine by design, and a full disk; never the system's own or a timer's service", () => {
    expect(issuesOf(snap()).map((i) => i.key)).toEqual(["stopped:fleet-watchdog", "disk"]);
  });
  it("nothing from a check that didn't work, and nothing on a quiet server (no run, no cost)", () => {
    expect(issuesOf(snap({ ok: false }))).toEqual([]);
    expect(issuesOf(snap({ units: [], disk: [{ mount: "/", sizeBytes: 10, usedBytes: 3 }] }))).toEqual([]);
  });
  it("hands each problem over once", () => {
    const now = issuesOf(snap());
    expect(newIssues(now, ["disk"]).map((i) => i.key)).toEqual(["stopped:fleet-watchdog"]);
    expect(newIssues(now, ["disk", "stopped:fleet-watchdog"])).toEqual([]);
  });
  it("asks for an answer per issue, and says a change waits for the owner's yes", () => {
    const t = lookText({ label: "earnest02", host: "203.0.113.110" }, issuesOf(snap()));
    expect(t).toContain("earnest02 (203.0.113.110) found 2 things");
    expect(t).toContain("- fleet-watchdog is stopped (failed).");
    expect(t).toContain("asks the owner in Needs you first, and nothing changes before their yes");
    expect(t).not.toContain("@-mention");
    expect(lookText({ label: "earnest02", host: null }, issuesOf(snap()), ["earnest.io API", "Forest"])).toContain("This server runs parts of earnest.io API, Forest. If a fix belongs in one of their repos, ask the owner to @-mention that project here");
  });
});
