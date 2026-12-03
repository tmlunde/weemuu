import { describe, expect, it } from "vitest";
import {
  badgeFor,
  checkedText,
  flagFor,
  groupsOf,
  isProjectsList,
  isViewDetail,
  itemFacts,
  itemMeta,
  kindFilters,
  kindName,
  pickedItem,
  projectsError,
  safeUrl,
  shelves,
  viewError,
  viewHref,
  viewName,
  viewParams,
  FIRST_VIEWS,
  viewTabs,
  type DesignItem,
  type Project,
  type ProjectsList,
  type ViewDetail,
  type ViewSummary,
} from "./projects-view.ts";

const NOW = new Date("2026-11-18T18:00:00.000Z");
const ingrid = { id: "des1", name: "Ingrid", role: "Designer" };

const summary = (over: Partial<ViewSummary> = {}): ViewSummary => ({
  kind: "designs",
  keeper: ingrid,
  counts: { real: 1, progress: 2, retired: 0 },
  summary: "3 items, 2 in progress",
  differs: 0,
  waiting: 0,
  checkedAt: "2026-11-18T17:40:00.000Z",
  refreshing: false,
  ...over,
});

const project = (over: Partial<Project> = {}): Project => ({
  id: "photon-map",
  name: "Photon Map",
  about: "Vessels, farms and harbours on one map",
  brandId: "photon",
  paperclipProjectId: null,
  team: [ingrid],
  views: [summary()],
  now: "Draw the harbour panel",
  ...over,
});

const item = (over: Partial<DesignItem> = {}): DesignItem => ({
  id: "i1",
  state: "real",
  kind: "prototype",
  title: "Map prototype v3",
  about: "The map as we are building it.",
  from: "project",
  by: ingrid,
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-12T12:00:00.000Z",
  approvedAt: "2026-11-02T12:00:00.000Z",
  url: "https://claude.ai/artifact/abc",
  tasks: [],
  replaces: null,
  replacedBy: null,
  waitingForYou: false,
  facts: [],
  versions: [],
  ...over,
});

const detail = (items: DesignItem[], over: Partial<ViewDetail> = {}): ViewDetail => ({
  project: { id: "photon-map", name: "Photon Map", brand: { id: "photon", name: "Photon" } },
  kind: "designs",
  keeper: ingrid,
  checkedAt: "2026-11-18T17:40:00.000Z",
  refreshing: false,
  otherViews: ["architecture"],
  items,
  differs: [],
  ...over,
});

describe("isProjectsList", () => {
  it("takes the server's shape", () => {
    const list: ProjectsList = { brands: [{ id: "photon", name: "Photon", shared: null, projects: [project()] }], projects: [] };
    expect(isProjectsList(list)).toBe(true);
    expect(isProjectsList({ brands: [], projects: [] })).toBe(true);
  });
  it.each([null, "x", {}, { brands: [] }, { brands: {}, projects: [] }])("refuses %j", (v) => expect(isProjectsList(v)).toBe(false));
});

describe("isViewDetail", () => {
  it("takes the server's shape", () => expect(isViewDetail(detail([item()]))).toBe(true));
  it.each([null, {}, { project: {}, items: [] }, { project: { id: "p" }, items: [], differs: {} }])("refuses %j", (v) => expect(isViewDetail(v)).toBe(false));
});

describe("groupsOf", () => {
  it("shows brands first, then each project without a brand as its own product", () => {
    const crew = project({ id: "crew", name: "Weemuu", brandId: null, about: "This app" });
    const groups = groupsOf({ brands: [{ id: "photon", name: "Photon", shared: "Logo and voice", projects: [project()] }], projects: [crew] });
    expect(groups.map((g) => [g.name, g.kind, g.shared, g.projects.map((p) => p.id)])).toEqual([
      ["Photon", "Brand", "Logo and voice", ["photon-map"]],
      ["Weemuu", "Product", null, ["crew"]],
    ]);
    expect(groups.map((g) => g.mark)).toEqual(["P", "W"]);
  });
  it("keeps a brand with no projects yet, so the owner sees it exists", () => {
    const groups = groupsOf({ brands: [{ id: "b", name: "  ", shared: null, projects: [] }], projects: [] });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.mark).toBe("?");
  });
});

describe("viewName and viewHref", () => {
  it.each([
    ["designs", "Design library"],
    ["architecture", "Architecture"],
    ["data", "Data & models"],
    ["docs", "Docs"],
    ["other", "Other"],
  ])("%s is %s", (k, name) => expect(viewName(k)).toBe(name));
  it("links to the project page with the view", () => expect(viewHref("a b/c", "designs")).toBe("/project.html?id=a%20b%2Fc&view=designs"));
});

describe("viewParams", () => {
  it("reads id and view; no view leaves the choice to Made of, which tries Architecture first", () => {
    expect(viewParams("?id=photon-map&view=designs")).toEqual({ id: "photon-map", view: "designs" });
    expect(viewParams("?id=photon-map")).toEqual({ id: "photon-map", view: null });
    expect(viewParams("")).toEqual({ id: null, view: null });
    expect(FIRST_VIEWS).toEqual(["architecture", "designs"]);
  });
});

describe("flagFor", () => {
  it("says what differs first", () => expect(flagFor(summary({ differs: 2, waiting: 1 }))).toEqual({ tone: "warn", text: "2 differ" }));
  it("then what waits for the owner", () => expect(flagFor(summary({ waiting: 1 }))).toEqual({ tone: "warn", text: "1 to review" }));
  it("then whether it is being checked or was never checked", () => {
    expect(flagFor(summary({ refreshing: true }))).toEqual({ tone: "quiet", text: "Checking now" });
    expect(flagFor(summary({ checkedAt: null }))).toEqual({ tone: "quiet", text: "Not checked yet" });
  });
  it("otherwise says it's in order, in the view's own word", () => {
    expect(flagFor(summary())).toEqual({ tone: "ok", text: "Current" });
    expect(flagFor(summary({ kind: "architecture" }))).toEqual({ tone: "ok", text: "Matches" });
    expect(flagFor(summary({ kind: "data" }))).toEqual({ tone: "ok", text: "Fresh" });
    expect(flagFor(summary({ differs: 1 }))).toEqual({ tone: "warn", text: "1 differs" });
  });
});

describe("checkedText", () => {
  it.each([
    [null, false, "Not checked yet."],
    ["2026-11-18T17:40:00.000Z", true, "Checking now."],
    ["2026-11-18T17:59:40.000Z", false, "Checked just now."],
    ["2026-11-18T17:40:00.000Z", false, "Checked 20 min ago."],
    ["2026-11-18T15:00:00.000Z", false, "Checked 3 h ago."],
    ["2026-11-12T12:00:00.000Z", false, "Checked 12 Nov."],
  ])("%s, refreshing %s → %s", (at, refreshing, text) => expect(checkedText(at, refreshing, NOW)).toBe(text));
});

describe("kindName", () => {
  it.each([
    ["prototype", false, "Prototype"],
    ["design-system", false, "Design system"],
    ["design-system", true, "Design systems"],
    ["brand", true, "Brand"],
    ["deck", true, "Decks"],
    ["user-flow", false, "User flow"],
    ["user-flow", true, "User flow"],
  ])("%s (plural %s) is %s", (k, plural, name) => expect(kindName(k, plural)).toBe(name));
});

describe("kindFilters", () => {
  it("offers All plus each kind there is, in the order first seen", () => {
    const items = [item({ kind: "prototype" }), item({ id: "2", kind: "design-system" }), item({ id: "3", kind: "prototype" })];
    expect(kindFilters(items, "design-system")).toEqual([
      { kind: "all", label: "All", on: false },
      { kind: "prototype", label: "Prototypes", on: false },
      { kind: "design-system", label: "Design systems", on: true },
    ]);
  });
  it("offers no filter for a single kind", () => expect(kindFilters([item()], "all")).toEqual([]));
});

describe("shelves", () => {
  const items = [item(), item({ id: "w", state: "progress", kind: "screen" }), item({ id: "o", state: "retired" })];
  it("puts items on the real, in progress and retired shelves", () => {
    expect(shelves(items, "all").map((s) => [s.state, s.title, s.items.map((i) => i.id)])).toEqual([
      ["real", "The real ones", ["i1"]],
      ["progress", "In progress", ["w"]],
      ["retired", "Retired", ["o"]],
    ]);
  });
  it("hides an empty shelf and filters by kind", () => expect(shelves(items, "screen").map((s) => s.state)).toEqual(["progress"]));
});

describe("pickedItem", () => {
  const items = [item({ id: "a", state: "retired" }), item({ id: "b", state: "progress", waitingForYou: true }), item({ id: "c" })];
  it("keeps the owner's pick", () => expect(pickedItem(items, "a")?.id).toBe("a"));
  it("otherwise starts with what waits for the owner, then the first real one", () => {
    expect(pickedItem(items, null)?.id).toBe("b");
    expect(pickedItem([items[0]!, items[2]!], "gone")?.id).toBe("c");
    expect(pickedItem([items[0]!], null)?.id).toBe("a");
    expect(pickedItem([], null)).toBeNull();
  });
});

describe("badgeFor", () => {
  it.each([
    [item(), "The real one"],
    [item({ state: "progress" }), "In progress"],
    [item({ state: "progress", waitingForYou: true }), "Waiting for you"],
    [item({ state: "retired" }), "Retired"],
  ])("%#", (i, text) => expect(badgeFor(i).text).toBe(text));
});

describe("itemMeta", () => {
  it("names who made it and when", () => expect(itemMeta(item(), "Photon")).toBe("Ingrid · 12 Nov"));
  it("says when it comes from the brand", () => expect(itemMeta(item({ from: "brand" }), "Photon")).toBe("From the Photon brand"));
  it("says when it was replaced", () => expect(itemMeta(item({ state: "retired", replacedBy: "x" }), null)).toBe("Replaced 12 Nov"));
  it("works with no maker", () => expect(itemMeta(item({ by: null }), null)).toBe("12 Nov"));
});

describe("itemFacts", () => {
  it("lists approval, tasks, what it replaced, old versions, then the keeper's own facts", () => {
    const old = item({ id: "v2", title: "Map prototype v2", state: "retired" });
    const it3 = item({
      replaces: "v2",
      tasks: [{ id: "t1", title: "Draw the harbour panel" }, { id: "t2", title: null }],
      versions: [{ at: "2026-10-01T12:00:00.000Z", url: null, title: "Map prototype v1" }],
      facts: [{ label: "Screens", value: "11 desktop, 6 phone" }],
    });
    expect(itemFacts(it3, [old, it3], "Photon")).toEqual([
      { label: "Approved", value: "2 Nov" },
      { label: "Tasks", value: "Draw the harbour panel, task t2" },
      { label: "Replaces", value: "Map prototype v2" },
      { label: "Earlier versions", value: "Map prototype v1" },
      { label: "Screens", value: "11 desktop, 6 phone" },
    ]);
  });
  it("names the brand for brand items and the replacement for retired ones", () => {
    const next = item({ id: "n", title: "DS v2" });
    expect(itemFacts(item({ from: "brand", approvedAt: null, replacedBy: "n", state: "retired" }), [next], "Photon")).toEqual([
      { label: "Lives in", value: "Photon brand" },
      { label: "Replaced by", value: "DS v2" },
    ]);
  });
});

describe("safeUrl", () => {
  it.each([
    ["https://claude.ai/artifact/x", "https://claude.ai/artifact/x"],
    ["http://example.com", null],
    ["javascript:alert(1)", null],
    ["not a url", null],
    [null, null],
  ])("%s → %s", (u, out) => expect(safeUrl(u)).toBe(out));
});

describe("viewTabs", () => {
  it("lists this view and the others the project has, as the design: Architecture · Design library · Boards", () => {
    expect(viewTabs(detail([]))).toEqual([
      { kind: "architecture", label: "Architecture", href: "/project.html?id=photon-map&view=architecture", current: false },
      { kind: "designs", label: "Design library", href: "/project.html?id=photon-map&view=designs", current: true },
      { kind: "boards", label: "Boards", href: "/project.html?id=photon-map&view=boards", current: false },
    ]);
    // On the Boards tab, Boards is the one marked.
    expect(viewTabs(detail([]), true).filter((t) => t.current).map((t) => t.kind)).toEqual(["boards"]);
  });
});

describe("errors", () => {
  it("asks to sign in on 401", () => expect(projectsError(401)).toEqual({ text: "Sign in to see your projects.", signIn: true }));
  it("explains a switched-off server", () => expect(projectsError(503).text).toMatch(/off/));
  it("says when crew-server can't be reached", () => expect(projectsError(0).text).toMatch(/reach crew-server/));
  it("says a project or view is not there", () => {
    expect(viewError(404, "project_not_found").text).toBe("This project doesn't exist.");
    expect(viewError(404, "view_not_found").text).toBe("This project doesn't have this view.");
    expect(viewError(404, null).text).toBe("This project doesn't exist, or doesn't have this view.");
    expect(viewError(401, null).signIn).toBe(true);
    expect(viewError(500, null).text).toMatch(/error 500/);
  });
});

describe("one project (GET /api/projects/:id)", () => {
  const P = {
    id: "p1",
    name: "Photon scan",
    key: "PS",
    about: null,
    brand: { id: "b1", name: "Photon" },
    brandId: "b1",
    access: { level: "read", at: null, by: "owner", words: "The team reads the code and answers. Nothing changes." },
    repos: [{ fullName: "photon/scan", position: 0, cloned: true }],
    servers: [{ id: "s1", label: "earnest03" }],
    team: [{ id: "a1", name: "Duuni", role: "tech_lead" }],
    views: [{ kind: "architecture", counts: { real: 2, progress: 0, retired: 0 } }],
  };
  it("checks its shape, the access level too", async () => {
    const { isProjectDetail } = await import("./projects-view.ts");
    expect(isProjectDetail(P)).toBe(true);
    expect(isProjectDetail({ ...P, access: "read" })).toBe(false);
    expect(isProjectDetail({ ...P, views: [{ kind: "designs", counts: { real: 1 } }] })).toBe(false);
  });
  it("says roles in words for Show and the chat's column", async () => {
    const { roleText, shownProject } = await import("./projects-view.ts");
    expect(roleText("tech_lead")).toBe("Tech Lead");
    expect(roleText("Designer")).toBe("Designer");
    expect(roleText(null)).toBeNull();
    expect(shownProject(P as never).team[0]!.role).toBe("Tech Lead");
  });
});

