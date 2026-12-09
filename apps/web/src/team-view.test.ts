import { describe, expect, it } from "vitest";
import { activityLine, cardRole, countsLine, doingText, driLine, monthText, isTeamView, needsYou, summaryLine, teamError, waitingFirst, type Member, type Person, type TeamView } from "./team-view.ts";

const m = (over: Partial<Member> = {}): Member => ({ id: "a1", name: "Ada", role: "Engineer", status: "asleep", doing: null, paused: false, ...over });
const view = (members: Member[], waiting = 0): TeamView => ({ members, working: members.filter((x) => x.status === "working").length, waiting });

describe("summaryLine", () => {
  it("says how many are working, waiting and asleep", () => {
    expect(summaryLine(view([m({ status: "working" }), m({ status: "waiting" }), m({ name: "Kooti" }), m({ name: "Ordo" }), m({ name: "Vakki" })], 1))).toBe(
      "1 is working and 1 is waiting for you. Kooti, Ordo and Vakki are resting.",
    );
    expect(summaryLine(view([m({ status: "working" }), m({ status: "working" })]))).toBe("2 are working.");
    expect(summaryLine(view([m()]))).toBe("Ada is resting.");
  });

  it("has words for an empty team", () => {
    expect(summaryLine(view([]))).toBe("No one on the team yet. The agents you hire show up here.");
  });
});

describe("needsYou", () => {
  it("counts the things waiting for the owner, or nothing", () => {
    expect(needsYou(view([], 0))).toBeNull();
    expect(needsYou(view([], 1))).toBe("1 thing needs you");
    expect(needsYou(view([], 3))).toBe("3 things need you");
  });
});

describe("doingText", () => {
  it("says what it is on, that it's paused, or that there is nothing to do", () => {
    expect(doingText(m({ doing: "Add a hello script" }))).toBe("Add a hello script");
    expect(doingText(m())).toBe("Nothing on the go");
    expect(doingText(m({ paused: true }))).toBe("Paused");
    expect(doingText(m({ paused: true, doing: "Add a hello script" }))).toBe("Paused · Add a hello script");
  });
});

describe("teamError", () => {
  it("has a message and a next step for each failure", () => {
    expect(teamError(401)).toEqual({ text: "Sign in to see your team.", signIn: true });
    expect(teamError(503).text).toContain("until setup is finished");
    expect(teamError(0).text).toContain("crew-server");
    expect(teamError(500).text).toContain("500");
  });
});

describe("isTeamView", () => {
  it("accepts the server's shape only", () => {
    expect(isTeamView(view([m()]))).toBe(true);
    expect(isTeamView({ members: [] })).toBe(false);
    expect(isTeamView(null)).toBe(false);
  });
});

describe("countsLine and waitingFirst", () => {
  it("says the team in one line, and puts whoever waits for you first", () => {
    const team = [m({ id: "k", name: "Kooti" }), m({ id: "d", name: "Duuni", status: "working" }), m({ id: "f", name: "Feeni", status: "waiting" }), m({ id: "p", name: "Pia", paused: true })];
    expect(countsLine(view(team))).toBe("1 working · 1 waiting for you · 1 resting · 1 paused");
    expect(waitingFirst(team).map((x) => x.name)).toEqual(["Feeni", "Duuni", "Kooti", "Pia"]);
    expect(countsLine(view([]))).toBe("No one on the team yet. The agents you hire show up here.");
  });
});

describe("a working Weemuu's activity line", () => {
  const m: Member = { id: "a1", name: "Duuni", role: "Engineer", status: "working", doing: "Fix the upload", paused: false, activity: { label: "Running the full checks", since: "2026-11-26T10:00:00.000Z" } };
  it("shows the label with its timer while working, and nothing paused or idle", () => {
    expect(activityLine(m, Date.parse("2026-11-26T10:02:22.000Z"))).toBe("Running the full checks · 2 min 22 s");
    expect(activityLine({ ...m, paused: true }, 0)).toBeNull();
    expect(activityLine({ ...m, status: "asleep" }, 0)).toBeNull();
    expect(activityLine({ ...m, activity: null }, 0)).toBeNull();
  });
});

describe("monthText", () => {
  it("says a Weemuu's month from its own runs (lean GET /api/team), with no cap", () => {
    expect(monthText(m())).toBeNull();
    expect(monthText(m({ month: { usd: 9.8, runs: 4, hours: 1 } }))).toBe("$9.80 this month");
    expect(monthText(m({ month: { usd: 0, runs: 0, hours: 0 } }))).toBe("No work this month yet");
  });
});

describe("doingText while working", () => {
  it("never says Nothing on the go for a Weemuu that works", () => {
    expect(doingText(m({ status: "working" }))).toBe("On a run that isn't on a task");
  });
});

describe("cardRole", () => {
  it("adds the model in words, as the design's Model column", () => {
    expect(cardRole(m({ role: "Tech Lead", model: { id: "claude-opus-5-5", name: "Opus" } }))).toBe("Tech Lead · Opus");
    expect(cardRole(m({ role: "Tech Lead" }))).toBe("Tech Lead");
  });
});

describe("driLine (step 13)", () => {
  it("says the stage it is DRI for, on which task; nothing when paused or on no task's stage", () => {
    expect(driLine({ dri: "Build on PHO-11", paused: false })).toBe("DRI for Build on PHO-11");
    expect(driLine({ dri: "Build on PHO-11", paused: true })).toBeNull();
    expect(driLine({ dri: null, paused: false })).toBeNull();
    expect(driLine({ paused: false })).toBeNull();
  });
});

describe("Team by way of thinking (H1)", async () => {
  const { wayColumns, mixLine, nowText, youInitial } = await import("./team-view.ts");
  type Way = "explorer" | "maker" | "finisher" | "skeptic";
  const m = (name: string, way: Way | null, more: Partial<Member> = {}): Member => ({ id: name, name, role: "r", status: "asleep", doing: null, paused: false, way, ...more });

  it("puts each Weemuu in its way's column, the owner as you, a gap where a way is empty", () => {
    const cols = wayColumns([m("Feeni", "explorer"), m("Duuni", "finisher"), m("Nobody", null)], "explorer");
    expect(cols.map((c) => [c.name, c.members.map((x) => x.name), c.you, c.empty])).toEqual([
      ["Explorer", ["Feeni"], true, false],
      ["Maker", [], false, true],
      ["Finisher", ["Duuni"], false, false],
      ["Skeptic", [], false, true],
    ]);
  });

  it("says the mix in one calm line", () => {
    expect(mixLine([m("Duuni", "finisher")], "explorer")).toBe("You explore and Duuni plans. Nobody builds or checks yet.");
    expect(mixLine([m("Feeni", "explorer"), m("Isa", "explorer")], "explorer")).toBe("Everyone brings options.");
    expect(mixLine([m("Feeni", "explorer"), m("Isa", "explorer"), m("Formi", "maker"), m("Duuni", "finisher"), m("Kooti", "skeptic")], "explorer")).toBe("Every way is covered. You, Feeni and the others explore.");
    expect(mixLine([], null)).toBe("");
    // The click-through team: four live, Oda hired but not live; two names at most.
    const live = [m("Duuni", "finisher"), m("Olli", "finisher"), m("Kooti", "skeptic"), m("Feeni", "explorer"), m("Oda", "finisher", { stage: "hired", paused: true })];
    expect(mixLine(live, null)).toBe("Feeni explores and Duuni plans, and the others help. Nobody builds yet.");
    expect(mixLine([m("A", "explorer"), m("B", "explorer"), m("C", "explorer"), m("D", "maker"), m("E", "finisher"), m("F", "skeptic")], null)).toBe("Every way is covered. A, B and the others explore.");
  });

  it("people stand in the columns with the Weemuus, you first, and count in the mix by name", async () => {
    const { notSetLine, personLine, isTeamPeople } = await import("./team-view.ts");
    const p = (name: string, way: Way | null, more: Partial<Person> = {}): Person => ({ id: name, name, role: "member", way, projects: [], everyProject: false, you: false, ...more });
    const folks = [p("Ada", "explorer", { role: "owner", everyProject: true, you: true }), p("Ada", "explorer", { projects: ["Scan"] }), p("Ben", null)];
    const cols = wayColumns([m("Duuni", "finisher")], folks);
    expect(cols.map((c) => [c.name, c.people.map((x) => x.name), c.members.map((x) => x.name), c.you, c.empty])).toEqual([
      ["Explorer", ["Ada", "Ada"], [], true, false],
      ["Maker", [], [], false, true],
      ["Finisher", [], ["Duuni"], false, false],
      ["Skeptic", [], [], false, true],
    ]);
    expect(mixLine([m("Duuni", "finisher")], folks)).toBe("You and Ada explore, and the others help. Nobody builds or checks yet.");
    // A member's view: she is You, the owner by name.
    const hers = [p("Ada", "finisher", { role: "owner", everyProject: true }), p("Meri", "skeptic", { you: true })];
    expect(mixLine([m("Feeni", "explorer")], hers)).toBe("Feeni explores and Ada plans, and the others help. Nobody builds yet.");
    expect(mixLine([], hers)).toBe("Ada plans and you check. Nobody explores or builds yet.");
    expect(notSetLine(folks)).toBe("Not set yet: Ben");
    expect(notSetLine([p("A", null, { you: true })])).toBe("");
    expect(personLine(folks[0]!)).toBe("Every project · Explorer");
    expect(personLine(folks[1]!)).toBe("Scan · Explorer");
    expect(personLine(p("C", null, { projects: ["A", "B", "C", "D"] }))).toBe("A, B and 2 more · Not set yet");
    expect(personLine(folks[2]!)).toBe("No project yet · Not set yet");
    expect(isTeamPeople({ me: { role: "member", way: null }, people: folks })).toBe(true);
    expect(isTeamPeople({ me: { role: "boss", way: null }, people: [] })).toBe(false);
    expect(isTeamPeople({ me: { role: "owner", way: null }, people: [{ ...folks[0], way: "boss" }] })).toBe(false);
  });

  it("says what each is on now, and the owner's initial", () => {
    expect(nowText(m("A", null, { status: "working", doing: "PHS-1 Sign-up" }))).toBe("Working: PHS-1 Sign-up");
    // The step says what it does on it.
    expect(nowText(m("A", null, { status: "working", doing: "EAR-1.2 usr.earnest.io backend", doingStep: "verify" }))).toBe("Testing: EAR-1.2 usr.earnest.io backend");
    expect(nowText(m("A", null, { status: "working", doing: "EAR-1.3 Painted map", doingStep: "build" }))).toBe("Building: EAR-1.3 Painted map");
    expect(nowText(m("A", null))).toBe("Resting");
    expect(nowText(m("A", null, { paused: true, stage: "hired" }))).toBe("Not live yet");
    expect(nowText(m("A", null, { paused: true }))).toBe("Paused");
    expect(nowText(m("A", null, { status: "waiting" }))).toBe("Waiting for you");
    expect(youInitial("ada")).toBe("A");
    expect(youInitial(null)).toBe("Y");
  });
});
