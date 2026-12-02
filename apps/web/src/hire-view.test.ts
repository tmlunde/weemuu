import { describe, expect, it } from "vitest";
import {
  checkHire,
  doneText,
  hireError,
  hireUnsure,
  isHiringView,
  UNSURE,
  loadHireError,
  MAX_NAME,
  MAX_PERSONALITY,
  modelText,
  personalityFor,
  stageText,
} from "./hire-view.ts";

const VIEW = {
  next: {
    id: "designer",
    label: "Designer",
    name: "Sol",
    personality: "You are {name}, the team's Designer.",
  },
  sandbox: { ok: true, repo: "tmlunde/crew-sandbox" },
  model: "claude-opus-5-5",
  hires: [],
};

describe("hiring view", () => {
  it("accepts only crew-server's shape", () => {
    expect(isHiringView(VIEW)).toBe(true);
    expect(isHiringView({ ...VIEW, next: null })).toBe(true);
    expect(
      isHiringView({
        ...VIEW,
        sandbox: { ok: false, reason: "Run `pnpm sandbox`." },
      }),
    ).toBe(true);
    expect(
      isHiringView({
        ...VIEW,
        hires: [
          {
            id: "h1",
            role: "designer",
            agentId: "a1",
            name: "Sol",
            personality: "x",
            model: "m",
            stage: "hired",
            createdAt: "",
          },
        ],
      }),
    ).toBe(true);
    expect(isHiringView({ ...VIEW, hires: [{ id: "h1" }] })).toBe(false);
    expect(isHiringView({ ...VIEW, next: { id: "designer" } })).toBe(false);
    expect(isHiringView(null)).toBe(false);
  });

  it("fills the name into the personality, and 'them' when there's none yet", () => {
    expect(personalityFor("You are {name}. {name} is calm.", " Sol ")).toBe(
      "You are Sol. Sol is calm.",
    );
    expect(personalityFor("You are {name}.", "  ")).toBe("You are them.");
  });

  it("says the model in words", () => {
    expect(modelText("claude-opus-5-5")).toBe("Claude Opus 5.5");
    expect(modelText("something-else")).toBe("something-else");
  });

  it("says each stage plainly", () => {
    expect(stageText("hired")).toBe("Hired · paused until the trial");
    expect(stageText("trial")).toBe("On trial");
    expect(stageText("live")).toBe("Working with you");
    expect(stageText("let_go")).toBe("Let go");
  });

  it("says what happened after a hire, and what doesn't exist yet", () => {
    expect(doneText({ name: "Sol", role: "designer" })).toBe(
      "Sol is hired and asleep: paused, working only in a practice repo until their trial. Run the trial below when you're ready. You can chat with Sol meanwhile; nothing Sol proposes starts without your yes.",
    );
  });
});

describe("before sending", () => {
  it("needs a name and a personality, within the limits", () => {
    expect(checkHire(" Sol ", " You are Sol. ")).toEqual({
      ok: true,
      name: "Sol",
      personality: "You are Sol.",
    });
    expect(checkHire("", "x")).toEqual({
      ok: false,
      field: "name",
      message: `Give them a name of 1 to ${MAX_NAME} characters.`,
    });
    expect(checkHire("x".repeat(MAX_NAME + 1), "x")).toMatchObject({
      ok: false,
      field: "name",
    });
    expect(checkHire("Sol", "  ")).toEqual({
      ok: false,
      field: "personality",
      message: `Write their personality in 1 to ${MAX_PERSONALITY} characters.`,
    });
    expect(checkHire("Sol", "x".repeat(MAX_PERSONALITY + 1))).toMatchObject({
      ok: false,
      field: "personality",
    });
  });
});

describe("errors", () => {
  it("shows crew-server's own words for a refused hire", () => {
    expect(
      hireError(409, {
        error: "name_taken",
        message:
          "Someone in the company is already called Sol. Pick another name.",
      }),
    ).toBe("Someone in the company is already called Sol. Pick another name.");
    expect(
      hireError(502, {
        error: "paperclip_failed",
        message:
          "Paperclip didn't make Sol, so no one was hired. Try again in a moment.",
      }),
    ).toContain("no one was hired");
  });

  it("has its own words for the rest", () => {
    expect(hireError(401, { error: "signed_out" })).toBe(
      "You're signed out. Sign in and try again.",
    );
    expect(hireError(403, { error: "origin_not_allowed" })).toContain(
      "usual address",
    );
    expect(hireError(503, { error: "hires_off" })).toContain(
      "until setup is finished",
    );
    expect(hireError(400, null)).toBe("Something went wrong. Try again.");
    // A message from anything but a known refusal isn't shown as it is.
    expect(hireError(400, { message: "<b>boom</b>" })).toBe(
      "Something went wrong. Try again.",
    );
  });

  it("never says no one was hired when it can't know: a 201 it couldn't read, an unknown 5xx, no answer", () => {
    expect(UNSURE).toBe("The hire may not have gone through. Reload to check.");
    for (const [status, body] of [
      [201, { hire: { id: 1 } }],
      [500, null],
      [500, { message: "<b>boom</b>" }],
      [504, { error: "gateway_timeout" }],
      [0, null],
    ] as const) {
      expect(hireUnsure(status, body), `${status}`).toBe(true);
      expect(hireError(status, body)).toBe(UNSURE);
    }
    // Known refusals are sure: crew-server says no one was hired and removed any agent.
    expect(hireUnsure(502, { error: "paperclip_failed", message: "x" })).toBe(
      false,
    );
    expect(hireUnsure(409, { error: "name_taken", message: "x" })).toBe(false);
    expect(hireUnsure(401, { error: "signed_out" })).toBe(false);
  });

  it("says why the page couldn't load", () => {
    expect(loadHireError(401)).toEqual({
      text: "You're signed out.",
      signIn: true,
    });
    expect(loadHireError(503).text).toContain("Hiring is off");
    expect(loadHireError(0).text).toContain("running on the server");
    expect(loadHireError(500).text).toBe("Something went wrong. Try again.");
  });
});

describe("the role picker", () => {
  const r = (id: string) => ({ id, label: id, name: id.toUpperCase(), personality: "x" });
  it("offers every open role, the next first, and keeps a pick only while it is open", async () => {
    const { pickedRole, roleChoices } = await import("./hire-view.ts");
    const v = { next: r("writer"), choices: [r("writer"), r("tester")] };
    expect(roleChoices(v).map((c) => c.id)).toEqual(["writer", "tester"]);
    expect(roleChoices({ next: r("designer") }).map((c) => c.id)).toEqual(["designer"]);
    expect(roleChoices({ next: null })).toEqual([]);
    expect(pickedRole(v, "tester")?.id).toBe("tester");
    expect(pickedRole(v, "ops")?.id).toBe("writer");
    expect(pickedRole(v, null)?.id).toBe("writer");
  });
});

describe("Who's next? (H1)", async () => {
  const { shownHire, roleLine, hireFailedText, isHiringView } = await import("./hire-view.ts");
  const role = (id: string, label: string, name: string, way: "explorer" | "finisher" | "skeptic") => ({ id, label, name, way, personality: "x" });
  const v = {
    next: role("tester", "Tester", "Kooti", "skeptic"),
    choices: [role("designer", "Designer", "Designer 2", "explorer"), role("ops", "Ops", "Vakki", "finisher"), role("tester", "Tester", "Kooti", "skeptic")],
    suggestion: { role: "tester", way: "skeptic" as const, name: "Kooti", why: "Nobody tries to break it before you see it." },
  };
  const blurb = (r: string) => (r === "ops" ? "Keeps watch at night." : null);

  it("shows the suggestion until a role is tapped; a tapped role says Your …, with its own name, way and line", () => {
    expect(shownHire(v, null, blurb)).toMatchObject({ name: "Kooti", way: "skeptic", label: "Weemuu suggests", why: v.suggestion.why, suggested: true });
    expect(shownHire(v, "ops", blurb)).toMatchObject({ name: "Vakki", way: "finisher", label: "Your ops", why: "Keeps watch at night.", suggested: false });
    expect(shownHire(v, "designer", blurb)).toMatchObject({ name: "Designer 2", why: "" });
    expect(shownHire(v, "tester", blurb)?.suggested).toBe(true);
    expect(shownHire({ ...v, suggestion: null }, null, blurb)?.choice.id).toBe("designer");
    expect(shownHire({ next: null, choices: [], suggestion: null }, null, blurb)).toBeNull();
  });

  it("says role · way, and a failed hire calmly, in crew-server's words when it has them", () => {
    expect(roleLine("Tester", "skeptic")).toBe("Tester · Skeptic");
    expect(roleLine("Writer", null)).toBe("Writer");
    expect(hireFailedText(409, { error: "conflict" })).toBe("Weemuu couldn't save it right now. Nothing changed. Try again.");
    expect(hireFailedText(409, { error: "full", message: "The team is full." })).toBe("The team is full.");
    expect(hireFailedText(409, { error: "name_taken", message: "Kooti is already on the team." })).toBe("Kooti is already on the team.");
  });

  it("checks the suggestion's shape", () => {
    const base = { model: "m", hires: [], sandbox: { ok: true, repo: "r" }, next: null };
    expect(isHiringView({ ...base, suggestion: v.suggestion })).toBe(true);
    expect(isHiringView({ ...base, suggestion: null })).toBe(true);
    expect(isHiringView({ ...base, suggestion: { ...v.suggestion, way: "wizard" } })).toBe(false);
  });
});

describe("freeColour", async () => {
  const { freeColour } = await import("./hire-view.ts");
  it("is the first palette colour no live teammate has, case-blind; the first when all are taken", () => {
    const p = ["#2E4FA3", "#8E3A86", "#3B6E80"];
    expect(freeColour(["#2e4fa3", "#8E3A86"], p)).toBe("#3B6E80");
    expect(freeColour(p, p)).toBe("#2E4FA3");
    expect(freeColour([], [])).toBeNull();
  });
});

describe("the face as drawn (H3)", () => {
  it("is saved with the hire only when it is a real colour and ears", async () => {
    const { drawnFace } = await import("./hire-view.ts");
    expect(drawnFace({ dataset: { colour: "#3B6E80", ears: "tuft" } } as unknown as Element)).toEqual({ colour: "#3B6E80", ears: "tuft" });
    expect(drawnFace({ dataset: { colour: "teal", ears: "tuft" } } as unknown as Element)).toBeNull();
    expect(drawnFace({ dataset: { colour: "#3B6E80", ears: "horns" } } as unknown as Element)).toBeNull();
    expect(drawnFace(null)).toBeNull();
  });
});
