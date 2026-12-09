import { describe, expect, it } from "vitest";
import type { RecordProcess } from "./pipeline-view.ts";
import { ageText, archivedVersions, countLine, isNew, markWords, partState, sayPrefix, screensOf, screenStatus, statusLine, versionWords, type TaskScreen } from "./task-page-view.ts";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const pic = (v: number) => ({ ref: "EAR-1.1-B1", v, file: "phone.png", show: "image" as const, at: ago(2), note: null });
const screen = (o: Partial<TaskScreen["part"]>, built: number | null): TaskScreen => ({
  part: { ref: "EAR-1.1", title: "Where will you stand?", step: "build", state: "doing", agent: "Kiko", ...o },
  design: { ref: "EAR-1-B1", v: 3, file: "screen-1.html", show: "screen", title: null },
  built: built ? { ref: "EAR-1.1-B1", versions: Array.from({ length: built }, (_, i) => pic(i + 1)) } : null,
});
const process = (o: Partial<RecordProcess> = {}): RecordProcess => ({ step: "build", path: "full", stepAt: ago(180), inLine: false, parent: null, parts: [], waitsFor: null, cameFrom: null, ...o });

describe("the task page's words", () => {
  it("says a screen's status from its part and its builds", () => {
    expect(screenStatus(screen({ state: "done" }, 3))).toEqual({ text: "✓ In · v3", tone: "ok" });
    expect(screenStatus(screen({}, null))).toEqual({ text: "Not built yet · Kiko on it", tone: "quiet" });
    expect(screenStatus(screen({ step: "verify" }, 2)).text).toBe("Being checked · v2");
    expect(screenStatus(screen({}, 1)).text).toBe("Being built · v1");
    expect(screenStatus(screen({ state: "review" }, 1)).tone).toBe("you");
  });

  it("counts the screens in one line", () => {
    expect(countLine([screen({ state: "done" }, 3), screen({ state: "done" }, 1), screen({ step: "verify" }, 2), screen({}, null), screen({}, null)])).toBe("5 screens · 2 in · 1 being checked · 2 not built yet");
    expect(countLine([screen({}, 1)])).toBe("1 screen · 1 being built");
  });

  it("puts the step, the parts in and who is on it in one line", () => {
    const parts: RecordProcess["parts"] = [
      { name: "EAR-1.1", title: "Repo", step: "build", done: true, agent: null, you: true },
      { name: "EAR-1.2", title: "Stand", step: "build", done: false, agent: "Kiko" },
      { name: "EAR-1.3", title: "Wake", step: "verify", done: false, agent: "Nuvi" },
      { name: "EAR-1.4", title: "Rarity", step: "build", done: false, agent: "Kiko" },
    ];
    expect(statusLine(process({ parts }), { state: "doing", agent: null, running: false, now: NOW })).toBe("Build · 1 of 4 parts in · Kiko and Nuvi are on it · 3 h in it");
    expect(statusLine(process(), { state: "doing", agent: "Kiko", running: true, now: NOW })).toBe("Build · Kiko is working · 3 h in it");
    expect(statusLine(process(), { state: "done", agent: null, running: false, now: NOW })).toBe("Shipped");
    expect(statusLine(process({ step: "brief" }), { state: "dropped", agent: null, running: false, now: NOW })).toBe("Dropped at Brief");
  });

  it("says a part's line: yours, in, or who has it", () => {
    expect(partState({ name: "EAR-1.1", title: "Repo", step: "build", done: false, agent: null, you: true })).toEqual({ text: "Waits on you", you: true });
    expect(partState({ name: "EAR-1.1", title: "Repo", step: "build", done: true, agent: null, you: true }).text).toBe("✓ You");
    expect(partState({ name: "EAR-1.2", title: "Stand", step: "verify", done: false, agent: "Kooti" }).text).toBe("Kooti · Verify");
  });

  it("marks the design being built, its older versions archived, and the rest", () => {
    expect(markWords({ mark: "building", picked: 3, version: 3 })).toBe("Being built");
    expect(markWords({ mark: "building", picked: 2, version: 3 })).toBe("Being built (v2)");
    expect(markWords({ mark: "archived", picked: null, version: 1 })).toBe("Archived");
    expect(markWords({ mark: "option", picked: null, version: 1 })).toBe("To pick from");
    expect(archivedVersions({ picked: 3, version: 3 })).toBe("v1, v2");
    expect(archivedVersions({ picked: null, version: 3 })).toBe("");
  });

  it("versions, new, age and the words Say what to change puts in the box", () => {
    expect(versionWords(2, 3)).toBe("v3 of 3 · newest");
    expect(versionWords(0, 3)).toBe("v1 of 3");
    expect(isNew(ago(30), NOW)).toBe(true);
    expect(isNew(ago(90), NOW)).toBe(false);
    expect(ageText(ago(12), NOW)).toBe("12 min");
    expect(ageText(ago(0), NOW)).toBe("now");
    expect(sayPrefix(screen({}, 2), 2)).toBe("On Where will you stand? v2: ");
  });

  it("reads the server's answer, and refuses a file name that leaves the board", () => {
    const ok = { screens: [screen({}, 2)], boards: [{ ref: "EAR-1-B1", label: "EAR-1 · design", title: "Fresh", kind: "prototype", version: 3, mark: "building", picked: 3, part: null }] };
    expect(screensOf(ok)?.screens).toHaveLength(1);
    expect(screensOf(ok)?.boards[0]?.mark).toBe("building");
    const bad = { screens: [{ ...screen({}, null), design: { ref: "EAR-1-B1", v: 1, file: "../../etc/passwd", show: "image" } }], boards: [] };
    expect(screensOf(bad)?.screens).toHaveLength(0);
    expect(screensOf(null)).toBeNull();
  });
});
