import { describe, expect, it } from "vitest";
import { formatVerdict, judge, OWN_UNITS, postgresFacts, sumMemoryCurrent, type Facts } from "./server-checks.ts";

const GiB = 1024 ** 3;
const good: Facts = {
  platform: "linux",
  arch: "x64",
  user: "deploy",
  memAvailable: 3 * GiB,
  ownMemory: 0,
  memTotal: 3.7 * GiB,
  diskFree: 40 * GiB,
  ports: [{ port: 3290, free: true }],
  postgres: { reachable: true, version: 160004, canCreateDb: true, databases: [{ name: "crew", owner: null }] },
  systemdUser: true,
  linger: true,
  memoryController: true,
};

describe("judge", () => {
  it("passes a server that has everything", () => {
    expect(judge(good)).toEqual({ admin: [], stop: [], notes: [] });
  });

  it("asks an admin for linger, a Postgres role and the memory controller, and never runs sudo itself", () => {
    const v = judge({ ...good, linger: false, memoryController: false, postgres: { reachable: false, error: 'role "deploy" does not exist' } });
    expect(v.admin).toEqual(expect.arrayContaining(["sudo loginctl enable-linger deploy", "sudo -u postgres createuser --createdb deploy", "sudo systemctl daemon-reload"]));
    expect(v.admin.join("\n")).toContain("Delegate=cpu cpuset io memory pids");
    expect(formatVerdict(v)).toMatch(/^Fix these first:[\s\S]*Ask an admin to run:\n {2}sudo /m);
  });

  it("asks for CREATEDB only while a database is still to be made", () => {
    const pg = { reachable: true as const, version: 160004, canCreateDb: false };
    expect(judge({ ...good, postgres: { ...pg, databases: [{ name: "crew", owner: null }] } }).admin).toEqual([`sudo -u postgres psql -c 'ALTER ROLE "deploy" CREATEDB'`]);
    expect(judge({ ...good, postgres: { ...pg, databases: [{ name: "crew", owner: "deploy" }] } }).admin).toEqual([]);
  });

  it("never uses another user's database of the same name", () => {
    const v = judge({ ...good, postgres: { reachable: true, version: 160004, canCreateDb: true, databases: [{ name: "crew", owner: "vista" }] } });
    expect(v.stop.join(" ")).toMatch(/crew already exists and belongs to vista.*--db-name/);
  });

  it("stops on low memory, low disk, a busy port, old Postgres or cgroup v1, and warns when tight", () => {
    const v = judge({ ...good, memAvailable: 0.8 * GiB, diskFree: 2 * GiB, ports: [{ port: 3290, free: false }], memoryController: "cgroup-v1", postgres: { reachable: true, version: 150008, canCreateDb: true, databases: [] } });
    expect(v.stop).toHaveLength(5);
    expect(v.stop.join(" ")).toMatch(/0\.8 GB of memory.*2\.0 GB of disk.*Port 3290.*Postgres 16.*cgroup v1/);
    expect(judge({ ...good, memAvailable: 1.2 * GiB }).notes.join(" ")).toMatch(/tight/);
    expect(judge({ ...good, diskFree: 4 * GiB }).notes.join(" ")).toMatch(/4\.0 GB of disk is free/);
  });

  it("on an update, counts what the running Weemuu uses as free: the update replaces it", () => {
    // 0.6 GB free with Weemuu running, which uses 0.7 GB: 1.3 GB for the new one.
    const v = judge({ ...good, memAvailable: 0.6 * GiB, ownMemory: 0.7 * GiB });
    expect(v.stop).toEqual([]);
    expect(v.notes.join(" ")).toMatch(/1\.3 GB of memory is free, counting the 0\.7 GB the running Weemuu uses/);
    // Too little even then: still stops, and says what it counted.
    expect(judge({ ...good, memAvailable: 0.3 * GiB, ownMemory: 0.5 * GiB }).stop.join(" ")).toMatch(/Only 0\.8 GB of memory is free, counting the 0\.5 GB/);
  });

  it("reads systemd's MemoryCurrent for Weemuu's own services", () => {
    expect(sumMemoryCurrent("524288000\n412000000\n")).toBe(524288000 + 412000000);
    // Not running: "[not set]", or systemd's "infinity" number.
    expect(sumMemoryCurrent("[not set]\n18446744073709551615\n")).toBe(0);
    expect(sumMemoryCurrent("")).toBe(0);
    expect(sumMemoryCurrent(null)).toBe(0);
    expect(OWN_UNITS).toEqual(["crew-server.service"]);
  });

  it("asks for an ssh login when systemd's user mode doesn't answer", () => {
    expect(judge({ ...good, systemdUser: false }).stop.join(" ")).toMatch(/Log in over ssh/);
  });

  it("on macOS, a test run: no systemd checks", () => {
    expect(judge({ ...good, platform: "darwin", linger: false, systemdUser: false, memoryController: false, memAvailable: null })).toEqual({ admin: [], stop: [], notes: ["macOS: a test run. The systemd steps are skipped."] });
  });
});

describe("postgresFacts", () => {
  it("reads the version, CREATEDB and the owners of Crew's databases", async () => {
    const answers: Record<string, unknown[]> = {
      "SHOW server_version_num": [{ server_version_num: "160004" }],
      rolcreatedb: [{ can: true }],
      pg_database: [{ name: "crew", owner: "deploy" }],
    };
    const f = await postgresFacts("postgres:///postgres", ["crew", "crew_other"], async () => ({
      query: async (sql: string) => ({ rows: (Object.entries(answers).find(([k]) => sql.includes(k))?.[1] ?? []) as Record<string, unknown>[] }),
      end: async () => undefined,
    }));
    expect(f).toEqual({ reachable: true, version: 160004, canCreateDb: true, databases: [{ name: "crew", owner: "deploy" }, { name: "crew_other", owner: null }] });
  });
  it("says why it can't connect", async () => {
    const f = await postgresFacts("postgres:///postgres", [], async () => {
      throw new Error("connect ENOENT /var/run/postgresql/.s.PGSQL.5432");
    });
    expect(f).toEqual({ reachable: false, error: "connect ENOENT /var/run/postgresql/.s.PGSQL.5432" });
  });
});
