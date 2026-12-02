import { describe, expect, it } from "vitest";
import { draftBody, draftError, fallbackText, hireBody, inspiredText, isDrafted, isSampled, localDefaults, roleWay, type Profile } from "./hire-meet-view.ts";

const isa: Profile = { name: "Isa", role: "designer", way: "explorer", personality: "You are Isa.", cares: "Clear before pretty.", inspiredBy: "Otto Neurath" };

describe("Meet's view", () => {
  it("checks crew-server's answers", () => {
    expect(isDrafted({ profile: isa, fallback: null })).toBe(true);
    expect(isDrafted({ profile: { ...isa, way: "boss" }, fallback: null })).toBe(false);
    expect(isDrafted({ profile: isa, fallback: "nope" })).toBe(false);
    expect(isSampled({ question: "Q?", reply: null, fallback: "failed" })).toBe(true);
    expect(isSampled({ question: "Q?", reply: 3, fallback: null })).toBe(false);
  });

  it("asks for a draft from a role or a sentence; run: false for the defaults only", () => {
    expect(draftBody({ kind: "role", role: "tester", name: "Kooti", way: "skeptic" })).toEqual({ role: "tester", name: "Kooti", way: "skeptic" });
    expect(draftBody({ kind: "role", role: "tester", name: "Kooti", way: null }, false)).toEqual({ role: "tester", name: "Kooti", run: false });
    expect(draftBody({ kind: "describe", sentence: "A designer" })).toEqual({ describe: "A designer" });
  });

  it("the role's own lines before the worker model's, as the local defaults", () => {
    const c = { id: "ops", label: "Ops", name: "Vakki", way: "finisher" as const, personality: "You are {name}, the team's Ops.\nYou know what runs where.\nYou work like Claude Code: free.\nKeys never reach you." };
    expect(localDefaults(c, "Vakki", null)).toEqual({ name: "Vakki", role: "ops", way: "finisher", personality: "You are Vakki, the team's Ops.\nYou know what runs where.", cares: "", inspiredBy: null });
  });

  it("says what happened in plain words", () => {
    expect(fallbackText(null)).toBeNull();
    expect(fallbackText("failed")).toBe("Weemuu couldn't draft just now. The role's defaults are ready.");
    expect(fallbackText("failed", { change: true })).toBe("Weemuu couldn't change it just now. Nothing changed.");
    expect(fallbackText("signed_out")).toBe("Claude isn't connected. The role's defaults are ready.");
    expect(draftError(429, { message: "Wait a moment." })).toBe("Wait a moment.");
    expect(draftError(500, { message: "internal detail" })).toBe("Weemuu couldn't draft just now. The role's defaults are ready.");
    expect(roleWay("Designer", "explorer")).toBe("Designer · Explorer");
    expect(inspiredText(isa)).toBe("Inspired by Otto Neurath, but Isa is their own person.");
    expect(inspiredText({ ...isa, inspiredBy: null })).toBeNull();
  });

  it("hires the drafted profile: cares go in as values", () => {
    expect(hireBody(isa, { colour: "#3B6E80", ears: "tuft" })).toEqual({ role: "designer", name: "Isa", personality: "You are Isa.", way: "explorer", values: "Clear before pretty.", face: { colour: "#3B6E80", ears: "tuft" } });
    expect(hireBody(isa, null)).not.toHaveProperty("face");
  });
});
