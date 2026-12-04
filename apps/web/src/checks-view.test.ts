import { describe, expect, it } from "vitest";
import { checksBody, checksError, checksLine, checksSaid, isCheckBy } from "./checks-view.ts";

describe("how a codebase is checked (part 3)", () => {
  it("says how Weemuu knows it may merge", () => {
    expect(checksLine({ checkBy: "github", checkCmd: null })).toBe("Checked by CI on GitHub");
    expect(checksLine({ checkBy: "machine", checkCmd: "pnpm test" })).toBe("Checked on this machine: pnpm test");
    expect(checksLine({ checkBy: "none", checkCmd: null })).toBe("No checks: Weemuu merges 10 minutes after the push");
    expect(checksSaid("weemuu", { checkBy: "machine", checkCmd: "pnpm test" })).toBe("Weemuu checks weemuu with pnpm test before it merges.");
  });

  it("machine needs one short line; the others send no command", () => {
    expect(checksBody("github", "pnpm test")).toEqual({ body: { checkBy: "github", checkCmd: null } });
    expect(checksBody("machine", "  pnpm test ")).toEqual({ body: { checkBy: "machine", checkCmd: "pnpm test" } });
    expect(checksBody("machine", " ")).toEqual({ error: "Give the command Weemuu runs, for example pnpm test." });
    expect(checksBody("machine", "a\nb")).toEqual({ error: "The command is one line of at most 500 characters." });
    expect(isCheckBy("ci")).toBe(false);
    expect(checksError(403, null)).toBe("Only the owner sets how a codebase is checked.");
  });
});
