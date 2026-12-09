import { describe, expect, it } from "vitest";
import { activityOf, isLook, isTests, kindOf, lastTest, shortPath, whatOf, type TrailLike } from "./live-activity.ts";

const step = (tool: string, arg: string, o: { id?: string; result?: string | null; ok?: boolean | null } = {}): TrailLike => ({ t: "step", id: o.id ?? `s-${tool}-${arg}`, tool, arg, result: o.result ?? null, ok: o.ok ?? null });
const at = "2026-12-08T10:00:00.000Z";
const base = { phase: "tool" as const, doing: null, startedAt: at, stepAt: at, lastAt: at, test: null };

describe("what kind of work a run's step is", () => {
  it("reads, writes, tests, looks, runs a command or thinks", () => {
    expect(kindOf("Read", "/data/tasks/EAR-1/src/cache.ts")).toBe("read");
    expect(kindOf("Grep", "indexedDB, src")).toBe("read");
    expect(kindOf("Glob", "**/*.ts")).toBe("read");
    expect(kindOf("ssh", "photon02, uptime")).toBe("read");
    expect(kindOf("WebFetch", "https://example.com")).toBe("read");
    expect(kindOf("Edit", "/x/src/tiles.ts")).toBe("write");
    expect(kindOf("Write", "/x/src/new.ts")).toBe("write");
    expect(kindOf("Bash", "pnpm test")).toBe("tests");
    expect(kindOf("Bash", "pnpm vitest cache")).toBe("tests");
    expect(kindOf("Bash", "cd app && npx vitest run")).toBe("tests");
    expect(kindOf("Bash", "pnpm exec playwright test e2e/a.e2e.ts")).toBe("tests");
    expect(kindOf("Bash", "look --phone /forecast")).toBe("look");
    expect(kindOf("Bash", "git status")).toBe("run");
    expect(kindOf("submit_plan", "Add the cache")).toBe("think");
    expect(kindOf("hand_over", "Done")).toBe("think");
  });

  it("tells a test run and a look from other commands", () => {
    expect(isTests("pnpm test")).toBe(true);
    expect(isTests("pnpm vt apps/web")).toBe(true);
    expect(isTests("go test ./...")).toBe(true);
    expect(isTests("pnpm build")).toBe(false);
    expect(isTests("echo test")).toBe(false);
    expect(isLook("look --phone /forecast")).toBe(true);
    expect(isLook("pnpm build && ./bin/look /")).toBe(true);
    expect(isLook("lookup x")).toBe(false);
  });
});

describe("a step in the owner's words", () => {
  it("says the file by its last two parts, never the folder Weemuu keeps it in", () => {
    expect(shortPath("/home/weemuu/data/tasks/EAR-1/src/tiles.ts")).toBe("src/tiles.ts");
    expect(whatOf("Read", "/home/weemuu/data/tasks/EAR-1/src/cache.ts", null)).toBe("Reading src/cache.ts");
    expect(whatOf("Edit", "/home/weemuu/data/tasks/EAR-1/src/tiles.ts", null)).toBe("Editing src/tiles.ts");
    expect(whatOf("Write", "/x/notes.md", null)).toBe("Writing x/notes.md");
    expect(whatOf("Grep", "indexedDB, src", null)).toBe("Looking for indexedDB");
    expect(whatOf("ssh", "photon02, uptime", null)).toBe("Looking at photon02");
  });

  it("tests, screens, a command, and anything else as thinking", () => {
    expect(whatOf("Bash", "pnpm test", "running Run the tests")).toBe("Running the tests");
    expect(whatOf("Bash", "look --phone /forecast --pass api.example.com --size 1440x900", null)).toBe("Looking at screens: /forecast, phone");
    expect(whatOf("Bash", "look", null)).toBe("Looking at screens");
    expect(whatOf("Bash", "git status", "running Check the tree")).toBe("Running Check the tree");
    expect(whatOf("Bash", "git status", null)).toBe("Running git status");
    expect(whatOf("hand_over", "x", null)).toBe("Thinking");
  });

  it("redacts what it shows", () => {
    expect(whatOf("Bash", "curl -H 'Authorization: Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789' x", null)).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
  });
});

describe("the latest finished test run", () => {
  it("is the newest tests step with a result, passed or failed", () => {
    expect(lastTest([])).toBeNull();
    expect(lastTest([step("Bash", "pnpm test", { id: "a" })])).toBeNull();
    expect(lastTest([step("Bash", "pnpm test", { id: "a", result: "3 lines", ok: false })])).toEqual({ id: "a", outcome: "failed" });
    expect(lastTest([step("Bash", "pnpm test", { id: "a", result: "x", ok: false }), step("Edit", "/a.ts", { result: "done", ok: true }), step("Bash", "pnpm test", { id: "b", result: "x", ok: true })])).toEqual({ id: "b", outcome: "passed" });
    expect(lastTest([step("Bash", "git status", { result: "x", ok: false })])).toBeNull();
  });
});

describe("a live run's activity", () => {
  it("is thinking before any step, and after the run said something", () => {
    expect(activityOf({ ...base, phase: "thinking", trail: [] })).toMatchObject({ kind: "think", what: "Thinking", open: false });
    expect(activityOf({ ...base, trail: [step("Read", "/a/b.ts", { result: "1 line", ok: true }), { t: "say", text: "Now the cache" }] })).toMatchObject({ kind: "think", open: false });
  });

  it("is its latest step's kind, open while the call waits for its result", () => {
    expect(activityOf({ ...base, trail: [step("Bash", "pnpm test")] })).toMatchObject({ kind: "tests", what: "Running the tests", open: true });
    expect(activityOf({ ...base, trail: [step("Read", "/a/src/cache.ts", { result: "212 lines", ok: true })] })).toMatchObject({ kind: "read", what: "Reading src/cache.ts", open: false });
    expect(activityOf({ ...base, phase: "writing", trail: [step("Edit", "/a/src/x.ts", { result: "done", ok: true })] })).toMatchObject({ phase: "writing", kind: "write" });
  });

  it("keeps its clocks and the latest test run as given", () => {
    const a = activityOf({ ...base, stepAt: "2026-12-08T10:01:00.000Z", lastAt: "2026-12-08T10:02:00.000Z", test: { outcome: "failed", at: "2026-12-08T10:01:30.000Z" }, trail: [step("Bash", "pnpm test", { result: "x", ok: false })] });
    expect(a).toMatchObject({ startedAt: at, stepAt: "2026-12-08T10:01:00.000Z", lastAt: "2026-12-08T10:02:00.000Z", test: { outcome: "failed", at: "2026-12-08T10:01:30.000Z" } });
  });
});
