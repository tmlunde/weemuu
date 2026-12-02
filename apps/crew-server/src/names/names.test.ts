// Names: reading PHO-12 and keys from project names.
import { describe, expect, it } from "vitest";
import { keyCandidates, parseName } from "./names.ts";

describe("names", () => {
  it("reads PHO-12 and PHO-12.2, in any case, and nothing else", () => {
    expect(parseName("PHO-12")).toEqual({ key: "PHO", number: 12, step: null });
    expect(parseName(" pho-12.2 ")).toEqual({ key: "PHO", number: 12, step: 2 });
    expect(parseName("PHO-21.d1")).toEqual({ key: "PHO", number: 21, step: 1, design: true });
    expect(parseName("PHO-21.x1")).toBeNull();
    expect(parseName("PHO12")).toBeNull();
    expect(parseName("P-1")).toBeNull();
    expect(parseName("PHO-0x1")).toBeNull();
  });

  it("makes keys from a project's name", () => {
    expect(keyCandidates("Photon Scan").slice(0, 3)).toEqual(["PHO", "PS", "PHS"]);
    expect(keyCandidates("Photon")[0]).toBe("PHO");
    expect(keyCandidates("earnest.io")[0]).toBe("EAR");
    expect(keyCandidates("nova")[0]).toBe("NOV");
    expect(keyCandidates("Weemuu")).not.toContain("WEE");
    expect(keyCandidates("!!!")[0]).toBe("PRJ");
  });
});
