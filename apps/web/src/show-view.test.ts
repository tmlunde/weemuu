import { describe, expect, it } from "vitest";
import { bylineText, counterText, descriptionSections, descriptionStatus, exampleNote, gapQuestion, isDescriptionState, isProjectPeople, peopleWords, personRoleWord, presentKey, safeHref, showHref, slides, type Description, type DescriptionState } from "./show-view.ts";
import type { Project } from "./projects-view.ts";
import type { ProjectStatus } from "./status-line.ts";

const project = (over: Partial<Project> = {}): Project => ({
  id: "earth",
  name: "earnest.io",
  about: "Weather on a globe.",
  brandId: null,
  paperclipProjectId: null,
  team: [
    { id: "a1", name: "Duuni", role: "Tech Lead" },
    { id: "a2", name: "Feeni", role: null },
  ],
  views: [{ kind: "designs", keeper: null, counts: { real: 2, progress: 1, retired: 4 }, summary: "", differs: 0, waiting: 0, checkedAt: null, refreshing: false }],
  now: null,
  ...over,
});

const at = "2026-11-24T08:00:00Z";
const status: ProjectStatus = {
  doing: [],
  waiting: { count: 0, first: null },
  lastDone: { taskId: "t", title: "Tide legend", at },
  month: { runs: 52, limit: 120 },
  events: [
    { at, kind: "started", text: "x", taskId: "t" },
    { at, kind: "started", text: "x", taskId: "u" },
    { at, kind: "handed_in", text: "x", taskId: "t" },
    { at, kind: "plan_done", text: "x", taskId: null },
  ],
};

describe("Show's slides", () => {
  it("says what it is, who builds it, what it is made of and what happened, from Weemuu's own records", () => {
    const s = slides(project(), status);
    expect(s.map((x) => [x.kicker, x.big])).toEqual([
      ["What it is", "earnest.io"],
      ["Who builds it", "2 Weemuus"],
      ["How it fits together", "1 view"],
      ["The last 7 days", "4 things happened"],
    ]);
    expect(s[0]!.text).toBe("Weather on a globe.");
    expect(s[1]!.lines).toEqual(["Duuni, Tech Lead", "Feeni"]);
    expect(s[2]!.lines).toEqual(["Design library: 2 real ones, 1 in progress"]);
    expect(s[3]!.lines).toEqual(["2 tasks started", "1 task handed in", "1 plan done", "52 of 120 runs this month, across the team"]);
    expect(s[3]!.text).toBe("Last done: Tide legend.");
  });

  it("says plainly when there is nothing yet, and never makes numbers up", () => {
    const s = slides(project({ about: " ", team: [], views: [] }), null);
    expect(s.map((x) => x.big)).toEqual(["earnest.io", "No team yet", "Nothing drawn yet", "A quiet week"]);
    expect(s[0]!.text).toBe("");
    expect(s[0]!.gap).toBe("about");
    expect(s.flatMap((x) => x.lines)).toEqual([]);
  });
});

describe("Show's page: the gap as a question, and Present", () => {
  it("asks once, as the Tech Lead, when the project's description is missing; nothing to ask otherwise", () => {
    const p = project({ about: null });
    expect(gapQuestion(p, slides(p, null))).toEqual({
      asker: { id: "a1", name: "Duuni", role: "Tech Lead" },
      title: "One thing before the review",
      text: "What is earnest.io, in a sentence or two? Slide 1 needs it.",
      placeholder: "For example: listens to fish farms and turns the sound into signals a farmer can act on",
      slide: 0,
    });
    expect(gapQuestion(project(), slides(project(), null))).toBeNull();
    const alone = project({ about: null, team: [{ id: "a2", name: "Feeni", role: "Designer" }] });
    expect(gapQuestion(alone, slides(alone, null))?.asker?.name).toBe("Feeni");
    const none = project({ about: null, team: [] });
    expect(gapQuestion(none, slides(none, null))?.asker).toBeNull();
  });

  it("counts in the corner, moves on arrows and space, and links by project", () => {
    expect(counterText(2, 4)).toBe("3 / 4");
    expect(["ArrowRight", " ", "PageDown", "ArrowDown"].map(presentKey)).toEqual([1, 1, 1, 1]);
    expect(["ArrowLeft", "PageUp", "ArrowUp"].map(presentKey)).toEqual([-1, -1, -1]);
    expect(["Escape", "a", "Enter"].map(presentKey)).toEqual([0, 0, 0]);
    expect(showHref("photon scan")).toBe("/show.html?id=photon%20scan");
  });
});

// Cashbook as nova's records have it (30 Nov): one repo, one server, one web address, a FastAPI.
const DESCRIPTION: Description = {
  text: {
    what: "Cashbook tells you how cloudy the sky will be.",
    who: "It helps photographers.",
    how: ["It fetches weather data.", "It sorts the clouds.", "It answers for any place."],
    parts: { r1: "All of its code.", a1: "Answers questions about clouds.", s1: "The computer it runs on." },
    words: [{ word: "API", means: "A door other programs knock on." }],
  },
  facts: {
    repos: [{ id: "r1", repo: "example-org/cashbook", url: "https://github.com/example-org/cashbook" }],
    servers: [{ id: "s1", label: "203.0.113.174", runs: ["gfs-cloud-api", "gfs-fetcher"] }],
    sites: [{ id: "w1", url: "https://cashbook.earnest.io" }],
    apis: [{ id: "a1", title: "GFS Cloud Profile API", docs: { url: "https://cashbook.earnest.io/docs", from: "code" }, docsPath: "/docs" }],
    databases: [],
  },
  writtenAt: "2026-11-30T10:05:00Z",
  readAt: "2026-11-30T10:00:00Z",
  writer: { id: "a1", name: "Duuni" },
};
const STATE: DescriptionState = { description: DESCRIPTION, writing: false, error: null, writer: { id: "a1", name: "Duuni" }, off: null };

describe("the description", () => {
  it("checks the answer's shape, and only https is a link", () => {
    expect(isDescriptionState(STATE)).toBe(true);
    expect(isDescriptionState({ ...STATE, description: null })).toBe(true);
    expect(isDescriptionState({ ...STATE, off: "maybe" })).toBe(false);
    expect(isDescriptionState({ ...STATE, description: { ...DESCRIPTION, text: { ...DESCRIPTION.text, how: [1] } } })).toBe(false);
    expect(isDescriptionState({ ...STATE, description: { ...DESCRIPTION, facts: { ...DESCRIPTION.facts, sites: [{ id: "w1" }] } } })).toBe(false);
    expect(safeHref("https://cashbook.earnest.io/docs")).toBe("https://cashbook.earnest.io/docs");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref("http://cashbook.earnest.io")).toBeNull();
  });

  it("fills the template: fixed headings, the model's words, Weemuu's links", () => {
    const s = descriptionSections(DESCRIPTION);
    expect(s.map((x) => x.heading)).toEqual(["What it is", "Who it helps", "How it works", "Where it lives", "Its parts", "Words to know"]);
    expect(s[2]).toMatchObject({ steps: true, text: ["It fetches weather data.", "It sorts the clouds.", "It answers for any place."] });
    expect(s[3]!.lines).toEqual([
      { label: "Server 203.0.113.174", href: null, note: "The computer it runs on. Runs gfs-cloud-api, gfs-fetcher.", extra: null, list: [] },
      { label: "cashbook.earnest.io", href: "https://cashbook.earnest.io", note: "Its web address.", extra: null, list: [] },
    ]);
    expect(s[4]!.lines).toEqual([
      { label: "Code: example-org/cashbook", href: "https://github.com/example-org/cashbook", note: "All of its code.", extra: null, list: [] },
      { label: "API: GFS Cloud Profile API", href: null, note: "Answers questions about clouds.", extra: { text: "API docs", href: "https://cashbook.earnest.io/docs" }, list: [] },
      { label: "Database", href: null, note: null, extra: { text: "No database found.", href: null }, list: [] },
    ]);
    expect(s[5]!.text).toEqual(["API: A door other programs knock on."]);
  });

  it("says when API docs or tables weren't found, and lists a database's tables", () => {
    const tables = Array.from({ length: 10 }, (_, i) => ({ name: `t${i}`, columns: i ? [] : ["id", "at"] }));
    const s = descriptionSections({
      ...DESCRIPTION,
      text: { ...DESCRIPTION.text, words: [] },
      facts: {
        ...DESCRIPTION.facts,
        servers: [],
        sites: [],
        apis: [{ id: "a1", title: "Clips", docs: null, docsPath: "/docs" }, { id: "a2", title: "Spec", docs: { url: "https://github.com/o/r/blob/main/openapi.yaml", from: "spec" }, docsPath: null }, { id: "a3", title: "Bare", docs: null, docsPath: null }],
        databases: [{ id: "d1", kind: "PostgreSQL", url: "https://github.com/o/r/tree/main/migrations", tables }, { id: "d2", kind: null, url: null, tables: [] }],
      },
    });
    expect(s.map((x) => x.heading)).not.toContain("Words to know");
    expect(s[3]).toMatchObject({ text: ["No server or web address found yet."], lines: [] });
    const parts = s[4]!.lines;
    expect(parts[1]!.extra).toEqual({ text: "API docs: the code serves them at /docs, but no web address was found yet.", href: null });
    expect(parts[2]!.extra).toEqual({ text: "API docs (in the repo)", href: "https://github.com/o/r/blob/main/openapi.yaml" });
    expect(parts[3]!.extra).toEqual({ text: "No API docs found.", href: null });
    expect(parts[4]).toMatchObject({ label: "Database: PostgreSQL", extra: { text: "Its tables in the repo", href: "https://github.com/o/r/tree/main/migrations" } });
    expect(parts[4]!.list).toEqual(["t0: id, at", "t1", "t2", "t3", "t4", "t5", "t6", "t7", "and 2 more"]);
    expect(parts[5]).toMatchObject({ label: "Database: kind not found yet", extra: { text: "No table list found.", href: null } });
  });

  it("says who wrote it, when, and from which read", () => {
    expect(bylineText(DESCRIPTION)).toBe("Written by Duuni on 30 Nov, from Weemuu's read of the project on 30 Nov.");
    expect(bylineText({ ...DESCRIPTION, readAt: null })).toBe("Written by Duuni on 30 Nov.");
  });

  it("says what's happening, and offers Write it (again) only when it can run", () => {
    expect(descriptionStatus(STATE)).toEqual({ text: null, button: "Write it again" });
    expect(descriptionStatus({ ...STATE, description: null })).toEqual({ text: "No description yet. Duuni writes one after Weemuu reads the project, or now if you ask.", button: "Write it" });
    expect(descriptionStatus({ ...STATE, writing: true })).toEqual({ text: "Duuni is writing it. It takes about a minute.", button: null });
    expect(descriptionStatus({ ...STATE, error: "The answer didn't follow the template, so it wasn't kept. Write it again." }).button).toBe("Write it again");
    expect(descriptionStatus({ ...STATE, description: null, writer: null, off: "no_lead" })).toEqual({ text: "No description yet. A Tech Lead writes it; hire one on Team.", button: null });
    expect(descriptionStatus({ ...STATE, off: "chats_off" })).toEqual({ text: null, button: null });
  });

  it("fills slide 1 when the owner hasn't said what it is, and then asks nothing", () => {
    const p = project({ about: null });
    expect(gapQuestion(p, slides(p, status))).not.toBeNull();
    const deck = slides(p, status, DESCRIPTION.text.what);
    expect(deck[0]).toEqual({ kicker: "What it is", big: "earnest.io", text: "Cashbook tells you how cloudy the sky will be.", lines: [] });
    expect(gapQuestion(p, deck)).toBeNull();
    // The owner's own words come first.
    expect(slides(project(), status, "x")[0]!.text).toBe("Weather on a globe.");
  });
});

describe("the people on the project", () => {
  const meri = { id: "m1", name: "Meri", role: "member" as const, addedAt: "2026-12-01T08:00:00Z" };
  it("checks the shape", () => {
    expect(isProjectPeople({ people: [meri], team: [{ id: "a", name: "Aino", role: "admin" }], canEdit: true })).toBe(true);
    expect(isProjectPeople({ people: [{ ...meri, role: "owner" }], team: [], canEdit: true })).toBe(false);
    expect(isProjectPeople({ people: [], team: [] })).toBe(false);
  });
  it("words: what being on it means, the empty line, and the pick only for who may change it", () => {
    expect(peopleWords({ people: [], team: [{ id: "a", name: "Aino", role: "admin" }], canEdit: true }, "Photon Scan")).toEqual({ lead: expect.stringMatching(/^People on Photon Scan see its conversations/), empty: "No one from the team is on it yet. Add someone below.", pick: "Add a person from the team" });
    expect(peopleWords({ people: [meri], team: [], canEdit: true }, "P")).toMatchObject({ empty: null, pick: expect.stringMatching(/Invite more people on Members/) });
    expect(peopleWords({ people: [meri], team: [], canEdit: false }, "P")).toMatchObject({ empty: null, pick: null });
    expect(personRoleWord("admin")).toBe("Admin");
  });
});

describe("Weemuu's example project", () => {
  it("says once what it is, with the way to its design library; the owner's own projects say nothing", () => {
    expect(exampleNote({ id: "p1", example: false })).toBeNull();
    expect(exampleNote({ id: "p1" })).toBeNull();
    const n = exampleNote({ id: "p 1", example: true })!;
    expect(n.text).toMatch(/^An example/);
    expect(n.text).toContain("nothing here runs");
    expect(n.link).toEqual({ label: "Open its design library", href: "/project.html?id=p%201&view=designs" });
  });
});
