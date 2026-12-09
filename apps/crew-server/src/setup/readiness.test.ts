// Can each role be hired here: what's missing, and the one root line that fixes it.
import { describe, expect, it } from "vitest";
import {
  BWRAP_APPARMOR_FIX,
  readiness,
  type ReadinessDeps,
} from "./readiness.ts";

const deps = (over: Partial<ReadinessDeps> = {}): ReadinessDeps => ({
  platform: "linux",
  has: () => true,
  run: () => 0,
  seccomp: { applyPath: "/s/apply" },
  sandbox: async () => ({ ok: true }),
  memory: () => ({ availableMb: 2000, totalMb: 3800 }),
  ...over,
});

describe("readiness", () => {
  it("says every role is ready when nothing is missing", async () => {
    const r = await readiness(deps());
    expect(r.memory).toEqual({ availableMb: 2000, totalMb: 3800 });
    expect(r.roles.map((x) => x.id)).toEqual(["designer", "tech_lead", "writer", "ops", "industrial_designer", "tester", "engineer"]);
    for (const role of r.roles)
      expect(role).toMatchObject({ ready: true, missing: [], fix: null });
  });

  it("names missing tools with one apt line", async () => {
    const r = await readiness(
      deps({ has: (c) => c !== "bwrap" && c !== "socat" }),
    );
    expect(r.roles[0]).toMatchObject({
      ready: false,
      missing: [
        { what: "bwrap", label: "bubblewrap" },
        { what: "socat", label: "socat" },
      ],
      fix: "sudo apt install -y bubblewrap socat",
    });
  });

  it("names AppArmor's userns block, seccomp, the sandbox clone and memory", async () => {
    const r = await readiness(
      deps({
        run: () => 1,
        seccomp: undefined,
        sandbox: async () => ({ ok: false, reason: "no clone" }),
        memory: () => ({ availableMb: 300, totalMb: 3800 }),
      }),
    );
    expect(r.roles[1]!.missing.map((m) => m.what)).toEqual([
      "userns",
      "seccomp",
      "sandbox",
      "memory",
    ]);
    // A profile for bwrap alone, not the server-wide sysctl.
    expect(r.roles[1]!.fix).toBe(BWRAP_APPARMOR_FIX);
    expect(r.roles[1]!.fix).toContain(
      "profile bwrap /usr/bin/bwrap flags=(unconfined)",
    );
    expect(r.roles[1]!.fix).toContain("userns,");
    expect(r.roles[1]!.fix).toMatch(
      /sudo apparmor_parser -r \/etc\/apparmor\.d\/bwrap$/,
    );
    expect(r.roles[1]!.fix).not.toContain("sysctl");
  });

  it("on a Mac needs only sandbox-exec, the clone and memory", async () => {
    const r = await readiness(
      deps({
        platform: "darwin",
        has: (c) => c === "/usr/bin/sandbox-exec",
        seccomp: undefined,
      }),
    );
    expect(r.roles[0]).toMatchObject({ ready: true, fix: null });
    expect(
      (
        await readiness(deps({ platform: "darwin", has: () => false }))
      ).roles[0]!.missing.map((m) => m.what),
    ).toEqual(["sandbox_exec"]);
  });
});

describe("available memory", () => {
  it("reads MemAvailable on Linux and counts reclaimable pages on a Mac", async () => {
    const { linuxAvailableMb, macAvailableMb } = await import("./readiness.ts");
    expect(
      linuxAvailableMb(
        "MemTotal:        3884000 kB\nMemFree:          150000 kB\nMemAvailable:    1536000 kB\n",
      ),
    ).toBe(1500);
    expect(linuxAvailableMb("MemTotal: 1 kB\n")).toBeNull();
    const vm =
      "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:                                     9829.\nPages active:                                 172231.\nPages inactive:                               169500.\nPages speculative:                              1486.\nPages purgeable:                                   4.\n";
    expect(macAvailableMb(vm)).toBe(
      Math.round(((9829 + 169500 + 1486 + 4) * 16384) / 2 ** 20),
    );
    expect(macAvailableMb("nonsense")).toBeNull();
  });
});

describe("prepare this server", () => {
  it("marks what Prepare fixes (the sandbox clone), and leaves root lines in fix", async () => {
    const { readiness: check } = await import("./readiness.ts");
    const r = await check(
      deps({
        has: (c) => c !== "socat",
        sandbox: async () => ({ ok: false, reason: "none" }),
      }),
    );
    expect(r.roles[0]!.missing).toEqual([
      { what: "socat", label: "socat", prepare: false },
      { what: "sandbox", label: "a practice repo", prepare: true },
    ]);
    expect(r.roles[0]!.fix).toBe("sudo apt install -y socat");
    for (const m of r.roles[0]!.missing)
      expect(m.label).not.toMatch(/README|pnpm/);
  });

  it("runs one at a time and says when it failed", async () => {
    const { createPrepare } = await import("./readiness.ts");
    let finish: (ok: boolean) => void = () => undefined;
    const p = createPrepare(() => new Promise<boolean>((r) => (finish = r)));
    expect(p.start()).toEqual({ prepare: { state: "running", error: null } });
    expect(p.start()).toBeNull();
    finish(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(p.state()).toEqual({ state: "failed", error: "prepare_failed" });
    p.start();
    finish(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(p.state()).toEqual({ state: "idle", error: null });
  });

  it("can be waited for, and a wait joins one already running instead of starting another", async () => {
    const { createPrepare } = await import("./readiness.ts");
    let runs = 0;
    let finish: (ok: boolean) => void = () => undefined;
    const p = createPrepare(() => (runs++, new Promise<boolean>((r) => (finish = r))));
    p.start();
    const waited = p.run();
    expect(runs).toBe(1);
    finish(true);
    expect(await waited).toBe(true);
    const again = p.run();
    expect(runs).toBe(2);
    finish(false);
    expect(await again).toBe(false);
    expect(p.state()).toEqual({ state: "failed", error: "prepare_failed" });
  });
});

describe("seccomp in readiness", () => {
  it("is missing when Prepare's copy isn't the pinned file, and Prepare can fix it unless .env names one", async () => {
    const { readiness: check } = await import("./readiness.ts");
    const pinned = { applyPath: "/data/apply-seccomp", sha256: "a".repeat(64) };
    expect(
      (await check(deps({ seccomp: pinned, hash: () => "a".repeat(64) })))
        .roles[0]!.ready,
    ).toBe(true);
    const changed = await check(
      deps({ seccomp: pinned, hash: () => "b".repeat(64) }),
    );
    expect(changed.roles[0]!.missing).toEqual([
      {
        what: "seccomp",
        label: "a safety filter for the commands Weemuus run",
        prepare: true,
      },
    ]);
    const fromEnv = await check(
      deps({ seccomp: undefined, seccompInEnv: true }),
    );
    expect(fromEnv.roles[0]!.missing).toEqual([
      {
        what: "seccomp",
        label: "a safety filter for the commands Weemuus run",
        prepare: false,
      },
    ]);
  });
});
