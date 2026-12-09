import { describe, expect, it } from "vitest";
import { stopOf } from "./work.ts";

const at = "2026-12-08T10:00:00.000Z";
const run = (status: string, reason: string | null) => ({ status, endedAt: at, reason });

describe("why a task's latest run stopped (Work's Stopped)", () => {
  it("the watchdog: stuck, with its minutes, or looping, with its count", () => {
    expect(stopOf(run("stopped", "stopped: watchdog: stuck, no progress for 45 minutes"))).toEqual({ code: "stuck", words: "no progress for 45 min", at });
    expect(stopOf(run("stopped", "stopped: watchdog: stuck, no progress for 1 minute"))).toMatchObject({ words: "no progress for 1 min" });
    expect(stopOf(run("stopped", "stopped: watchdog: looping, the same step 6 times in a row (Ran: ls)"))).toEqual({ code: "looping", words: "the same step 6 times", at });
  });

  it("a restart, a failure, a sign-out, the time limit", () => {
    expect(stopOf(run("lost", "Weemuu restarted while it ran"))).toEqual({ code: "lost", words: "the server restarted", at });
    expect(stopOf(run("failed", "no result (exit 3)"))).toEqual({ code: "failed", words: "its run failed", at });
    expect(stopOf(run("failed", "Claude is signed out"))).toEqual({ code: "signed_out", words: "Claude is signed out", at });
    expect(stopOf(run("stopped", "stopped: it ran past its time limit"))).toEqual({ code: "time_limit", words: "it ran past its time limit", at });
  });

  it("nothing when it ran to its end, runs still, or the owner stopped or paused it; the exit reason itself never shows", () => {
    expect(stopOf(null)).toBeNull();
    expect(stopOf(run("done", "done"))).toBeNull();
    expect(stopOf({ status: "running", endedAt: null, reason: null })).toBeNull();
    expect(stopOf(run("stopped", "paused"))).toBeNull();
    expect(stopOf(run("stopped", "stopped: the owner paused Ada"))).toBeNull();
    expect(stopOf(run("stopped", "stopped: the owner stopped this Weemuu"))).toBeNull();
    expect(JSON.stringify(stopOf(run("failed", "didn't start: Claude Code isn't installed for weemuu-agent")))).not.toContain("weemuu-agent");
  });
});
