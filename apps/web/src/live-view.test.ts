import { describe, expect, it } from "vitest";
import { elapsedText, foldText, lineWords, liveFrom, liveShown, liveSteps, trailText, type LiveState } from "./live-view.ts";

const S: LiveState = { seq: 3, startedAt: "2026-11-26T10:00:00Z", phase: "writing", text: "It runs caddy", earlier: ["Let me check."], doing: null, steps: 1, stopped: null };

describe("a live reply", () => {
  it("reads the server's state, null when nothing is live, and refuses anything else", () => {
    expect(liveFrom({ live: S })).toEqual(S);
    expect(liveFrom({ live: null })).toBeNull();
    expect(liveFrom({ live: { ...S, phase: "dancing" } })).toBeUndefined();
    expect(liveFrom({})).toBeUndefined();
  });

  it("says how long, what it does, and what a finished reply leaves", () => {
    expect(elapsedText(8_400)).toBe("8 s");
    expect(elapsedText(72_000)).toBe("1 min 12 s");
    expect(elapsedText(12 * 60_000)).toBe("12 min");
    expect(lineWords("thinking", null, "Duuni")).toBe("Duuni is thinking");
    expect(lineWords("tool", "Reading api/src/upload.ts", "Duuni")).toBe("Duuni is reading api/src/upload.ts");
    expect(lineWords("tool", "API health check", "Duuni")).toBe("Duuni: API health check");
    expect(lineWords("tool", null, "Feeni")).toBe("Feeni is looking");
    expect(lineWords("writing", null, "Duuni")).toBe("Duuni is writing");
    expect(lineWords("stopped", null, "Duuni", "Cut off")).toBe("Cut off");
    expect(foldText(4)).toBe("Looked at 4 things");
    expect(foldText(1)).toBe("Looked at one thing");
    expect(foldText(0)).toBeNull();
    expect(trailText(4, 38_000)).toBe("Looked at 4 things · thought for 38 s");
    expect(trailText(0, 5_000)).toBe("Thought for 5 s");
  });
});

describe("each thing once while a reply is live", () => {
  it("leaves out the trail's last words when they are the reply being written in ink", () => {
    const step = { t: "step" as const, id: "s1", tool: "Read", arg: "a.ts", result: "12 lines", ok: true };
    expect(liveSteps([step, { t: "say", text: "I'm not on any of your servers." }], "I'm not on any of your servers.")).toEqual([step]);
    // Half written: the words so far start the trail's line.
    expect(liveSteps([step, { t: "say", text: "I'm not on any of your servers." }], "I'm not on")).toEqual([step]);
    // Words said before a step stay: they aren't the reply.
    expect(liveSteps([{ t: "say", text: "Let me check." }, step], "It runs caddy")).toEqual([{ t: "say", text: "Let me check." }, step]);
    expect(liveSteps([step, { t: "say", text: "Something else" }], "It runs caddy")).toHaveLength(2);
    expect(liveSteps([step], "")).toEqual([step]);
  });

  it("draws nothing live once the run has stopped: the thread's saved line says it", () => {
    expect(liveShown({ ...S, phase: "stopped", stopped: "No answer came this time. Send your message again." })).toBe(false);
    expect(liveShown({ ...S, phase: "stopped", stopped: null })).toBe(false);
    expect(liveShown(S)).toBe(true);
  });
});
