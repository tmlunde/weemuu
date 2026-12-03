// Stopped by design is not something to fix (docs/plans/servers.md §2; the postgresql wrapper and certbot were false alarms).
import { describe, expect, it } from "vitest";
import { parseSystemctl, parseTimers } from "./parse.ts";
import { fineWhy, servicesOf } from "./service.ts";
import type { Snapshot } from "./snapshot.ts";

const SYSTEMCTL = [
  "ufw.service                 loaded active   exited  Uncomplicated firewall",
  "postgresql.service          loaded active   exited  PostgreSQL RDBMS",
  "postgresql@16-main.service  loaded active   running PostgreSQL Cluster 16-main",
  "certbot.service             loaded inactive dead    Certbot",
  "hc-net-scan.service         loaded inactive dead    Network scan",
  "fleet-watchdog.service      loaded failed   failed  Fleet watchdog",
  "forestage-api.service       loaded inactive dead    Forestage API",
].join("\n");
const TIMERS = [
  "Wed 2026-12-03 03:12:00 UTC 4h 12min Tue 2026-12-02 15:10:00 UTC 8h ago certbot.timer     certbot.service",
  "Tue 2026-12-02 23:15:00 UTC 3min     Tue 2026-12-02 23:00:00 UTC 11min  hc-net-scan.timer hc-net-scan.service",
  "n/a                         n/a      n/a                         n/a    broken.timer",
].join("\n");

describe("stopped by design", () => {
  it("reads each timer and the service it starts; a line without both is left out", () => {
    expect(parseTimers(TIMERS)).toEqual([
      { timer: "certbot.timer", activates: "certbot.service" },
      { timer: "hc-net-scan.timer", activates: "hc-net-scan.service" },
    ]);
  });
  it("a oneshot or wrapper that exited, and a timer's service, are fine with why; a crash and a plain stop are not", () => {
    const snap = { units: parseSystemctl(SYSTEMCTL), timers: parseTimers(TIMERS), containers: [] } as unknown as Snapshot;
    const by = Object.fromEntries(servicesOf(snap).map((s) => [s.name, s]));
    expect(by.ufw).toMatchObject({ state: "stopped", fine: "It ran once and finished, as it should." });
    expect(by.postgresql).toMatchObject({ fine: "It ran once and finished, as it should." });
    expect(by["postgresql@16-main"]).toMatchObject({ state: "running" });
    expect(by.certbot).toMatchObject({ state: "stopped", fine: "It runs from certbot.timer and stops between runs." });
    expect(by["hc-net-scan"]).toMatchObject({ fine: "It runs from hc-net-scan.timer and stops between runs." });
    expect(by["fleet-watchdog"]).toMatchObject({ state: "stopped", detail: "failed" });
    expect(by["fleet-watchdog"]!.fine).toBeUndefined();
    expect(by["forestage-api"]!.fine).toBeUndefined();
  });
  it("without the timers list (an older checker script), only the exited ones are fine", () => {
    expect(fineWhy("inactive", "dead", null)).toBeNull();
    expect(fineWhy("active", "exited", null)).toBe("It ran once and finished, as it should.");
    expect(fineWhy("failed", "failed", "x.timer")).toBeNull();
  });
});
