import { describe, expect, it } from "vitest";
import { blocks, stepLine, trailFrom, type TrailItem } from "./run-trail-view.ts";

const step = (id: string, tool: string, arg: string, result: string | null = "1 line", ok: boolean | null = true): TrailItem => ({ t: "step", id, tool, arg, result, ok });

describe("a run's trail", () => {
  it("writes a call as Tool(argument)", () => {
    expect(stepLine({ t: "step", id: "a", tool: "Bash", arg: "git log -S PG_POOL_SIZE", result: null, ok: null })).toBe("Bash(git log -S PG_POOL_SIZE)");
  });

  it("folds runs of reads and shell commands, keeps other calls and words as they are", () => {
    const items = [step("1", "Read", "a"), step("2", "Grep", "b"), { t: "say", text: "Now the server." } as TrailItem, step("3", "ssh", "photon02, uptime"), step("4", "Bash", "x"), step("5", "Bash", "y"), step("6", "Bash", "z")];
    expect(blocks(items, false).map((b) => (b.kind === "group" ? b.label : b.kind === "say" ? `say:${b.text}` : stepLine(b.step)))).toEqual(["Read 2 files", "say:Now the server.", "ssh(photon02, uptime)", "Ran 3 shell commands"]);
  });

  it("while live keeps the newest run open, the current call marked", () => {
    const items = [step("1", "Read", "a"), step("2", "Read", "b"), step("3", "Bash", "x", null, null)];
    const b = blocks(items, true);
    expect(b.map((x) => x.kind)).toEqual(["group", "step"]);
    expect(b[1]).toMatchObject({ kind: "step", current: true });
    const two = blocks([step("1", "Bash", "x"), step("2", "Bash", "y", null, null)], true);
    expect(two.map((x) => x.kind)).toEqual(["step", "step"]);
  });

  it("keeps only items of the right shape", () => {
    expect(trailFrom([step("1", "Read", "a"), { t: "step", id: 1 }, "x", { t: "say", text: "hi" }])).toHaveLength(2);
    expect(trailFrom(null)).toEqual([]);
  });
});
