import { describe, expect, it } from "vitest";
import {
  badgeText,
  brandFoldKey,
  foldStorageKey,
  groupState,
  leadOf,
  tellWho,
  navGroups,
  pageHead,
  parseCache,
  parseFold,
  shellOf,
  projectList,
  SETUP_LINKS,
  lessonWaiting,
  shellKey,
  sideGroups,
  sideModel,
  statesOf,
  tabState,
  teamFaces,
  teamOf,
  toggleFold,
  TOP_LINKS,
  waitingCount,
  type SideInput,
  type TeamFace,
} from "./nav-view.ts";

const BODY = {
  brands: [
    { id: "photon", name: "Photon", projects: [{ id: "scan", name: "Photon Scan" }, { id: "map", name: "Photon Map" }] },
    { id: "earnestio", name: "earnest.io", projects: [{ id: "light", name: "Light API" }] },
    { id: "weemuu", name: "Weemuu", projects: [] },
  ],
  projects: [{ id: "old", name: "Old one" }],
};
const groups = sideGroups(navGroups(200, BODY)!);
const team: TeamFace[] = [
  { id: "d", name: "Duuni", role: "Tech Lead", status: "working" },
  { id: "f", name: "Feeni", role: "Designer", status: "waiting" },
  { id: "k", name: "Kooti", role: "Tester", status: "asleep" },
  { id: "o", name: "Formi", role: "Industrial designer", status: "working" },
  { id: "x", name: "Ordo", role: "Writer", status: "working" },
];
const input = (o: Partial<SideInput> = {}): SideInput => ({ current: "work", projectId: null, waiting: 3, groups, states: { scan: "needs", map: "resting", light: "moving" }, team, fold: {}, ...o });

describe("the sidebar's groups", () => {
  it("runs Needs you, Chat, Work, Team and Company at the top", () => {
    expect(TOP_LINKS.map((l) => [l.label, l.href])).toEqual([
      ["Needs you", "/queue.html"],
      ["Chat", "/chat.html"],
      ["Work", "/work.html"],
      ["Team", "/team.html"],
      ["Company", "/company.html"],
    ]);
  });

  it("puts Connections, Servers, Tools and Budgets under Setup", () => {
    expect(SETUP_LINKS.map((l) => l.label)).toEqual(["Connections", "Servers", "Tools", "Lessons", "Members"]);
  });

  it("lists each company group with one row per project, then its design library", () => {
    const m = sideModel(input());
    expect(m.groups.map((b) => [b.name, b.projects.map((p) => p.name)])).toEqual([
      ["Photon", ["Photon Scan", "Photon Map"]],
      ["earnest.io", ["Light API"]],
      ["Weemuu", []],
      ["Other", ["Old one"]],
    ]);
    expect(m.groups[0]!.projects[0]).toMatchObject({ href: "/conversations.html?id=scan", state: "needs", stateText: "needs you" });
    expect(m.groups.map((g) => g.library?.href ?? null)).toEqual(["/library.html?brand=photon", "/library.html?brand=earnestio", "/library.html?brand=weemuu", null]);
    expect(sideModel(input({ current: "library", brandId: "earnestio" })).groups.map((g) => g.library?.current ?? null)).toEqual([false, true, false, null]);
  });

  it("puts the yellow count on Needs you only, and none when nothing waits or it is unknown", () => {
    expect(sideModel(input()).top.map((r) => r.badge)).toEqual(["3", null, null, null, null]);
    expect(sideModel(input({ waiting: 0 })).top[0]!.badge).toBeNull();
    expect(sideModel(input({ waiting: null })).top[0]!.badge).toBeNull();
  });

  it("shows the team's faces on the Team row: whoever waits first, then who works, four at most", () => {
    const row = sideModel(input()).top.find((r) => r.id === "team")!;
    expect(row.faces.map((f) => [f.name, f.state])).toEqual([
      ["Feeni", "needs"],
      ["Duuni", "think"],
      ["Formi", "think"],
      ["Ordo", "think"],
    ]);
    expect(teamFaces([{ id: "k", name: "Kooti", role: "Tester", status: "asleep" }])).toEqual([{ id: "k", name: "Kooti", role: "Tester", state: "idle" }]);
  });

  it("marks the current page and the open project", () => {
    expect(sideModel(input({ current: "team" })).top.filter((r) => r.current).map((r) => r.id)).toEqual(["team"]);
    const p = sideModel(input({ current: "projects", projectId: "map" }));
    expect(p.groups.flatMap((b) => b.projects).filter((x) => x.current).map((x) => x.id)).toEqual(["map"]);
    // A project's Work tab: the project is marked, and Work isn't marked beside it.
    const w = sideModel(input({ current: "work", projectId: "map" }));
    expect(w.groups.flatMap((g) => g.projects).filter((x) => x.current).map((x) => x.id)).toEqual(["map"]);
    expect(w.top.filter((r) => r.current)).toEqual([]);
    expect(sideModel(input({ current: "work" })).top.filter((r) => r.current).map((r) => r.id)).toEqual(["work"]);
    expect(sideModel(input({ current: "budgets" })).setup.rows.filter((r) => r.current)).toEqual([]);
    expect(sideModel(input({ current: "lessons" })).setup).toMatchObject({ folded: false, current: true });
  });

  it("puts a yellow dot on Lessons while a lesson waits for your yes (step 14)", () => {
    const row = (o: Partial<SideInput>) => sideModel(input(o)).setup.rows.find((r) => r.id === "lessons")!;
    expect(row({})).toMatchObject({ href: "/lessons.html", icon: "lessons", dot: null });
    expect(row({ lessonWaits: true }).dot).toBe("a lesson waits for your yes");
    expect(sideModel(input({ lessonWaits: true })).setup.rows.filter((r) => r.dot).map((r) => r.id)).toEqual(["lessons"]);
    expect(lessonWaiting(200, { items: [{ kind: "plan" }, { kind: "lesson" }] })).toBe(true);
    expect(lessonWaiting(200, { items: [{ kind: "plan" }] })).toBe(false);
    expect(lessonWaiting(401, null)).toBeNull();
  });

  it("says when there are no projects at all", () => {
    expect(sideModel(input({ groups: [] })).empty).toBe(true);
    expect(sideModel(input()).empty).toBe(false);
  });
});

describe("folding", () => {
  it("opens groups, Projects and Setup until folded (Setup open at first, as the design), and Setup always on its own pages", () => {
    const m = sideModel(input());
    expect(m.groups.map((b) => b.folded)).toEqual([false, false, false, false]);
    expect(m.projectsFolded).toBe(false);
    expect(sideModel(input({ fold: { projects: true } })).projectsFolded).toBe(true);
    expect(sideModel(input({ fold: { projects: true }, current: "projects", projectId: "map" })).projectsFolded).toBe(false);
    expect(m.setup.folded).toBe(false);
    // The owner's own fold is kept.
    expect(sideModel(input({ fold: { setup: true } })).setup.folded).toBe(true);
    expect(sideModel(input({ fold: { setup: false } })).setup.folded).toBe(false);
    expect(sideModel(input({ current: "tools", fold: { setup: true } })).setup.folded).toBe(false);
    const f = sideModel(input({ fold: { [brandFoldKey("earnestio")]: true } }));
    expect(f.groups.map((b) => b.folded)).toEqual([false, true, false, false]);
  });

  it("toggles one key and leaves the rest", () => {
    const a = toggleFold({}, "brand:photon");
    expect(a).toEqual({ "brand:photon": true });
    expect(toggleFold(toggleFold(a, "settings"), "brand:photon")).toEqual({ "brand:photon": false, settings: true });
  });

  it("keeps the fold per viewer, and reads only what it wrote", () => {
    expect(foldStorageKey("owner")).toBe("weemuu.fold.owner");
    expect(foldStorageKey("")).toBe("weemuu.fold.owner");
    expect(parseFold(JSON.stringify({ settings: true, "brand:photon": false, x: "yes" }))).toEqual({ settings: true, "brand:photon": false });
    expect(parseFold("not json")).toEqual({});
    expect(parseFold("[true]")).toEqual({});
    expect(parseFold(null)).toEqual({});
  });
});

describe("the wait dot", () => {
  it("shows one yellow dot on a folded group with something waiting, and none when open", () => {
    const open = sideModel(input());
    expect(open.groups.map((b) => b.dot)).toEqual([false, false, false, false]);
    expect(open.groups[0]!.waiting).toBe(true);
    const folded = sideModel(input({ fold: { [brandFoldKey("photon")]: true, [brandFoldKey("earnestio")]: true } }));
    expect(folded.groups.map((b) => b.dot)).toEqual([true, false, false, false]);
  });
});

describe("the header row", () => {
  it("names the page, and a project with its main project before it", () => {
    expect(pageHead("queue", null, groups)).toEqual({ crumb: null, title: "Needs you" });
    expect(pageHead("projects", "map", groups)).toEqual({ crumb: "Photon", title: "Photon Map" });
    expect(pageHead("projects", "old", groups)).toEqual({ crumb: null, title: "Old one" });
    expect(pageHead("projects", "gone", groups)).toEqual({ crumb: null, title: "Projects" });
    expect(pageHead("library", null, groups, "photon")).toEqual({ crumb: "Photon", title: "Design library" });
  });
});

describe("the cache", () => {
  it("keeps the nav's data between pages and refuses anything else", () => {
    const c = { projects: navGroups(200, BODY), states: { scan: "needs", x: "odd" }, waiting: 2, team: [...team, { id: 3 }] };
    const back = parseCache(JSON.stringify(c));
    expect(back.projects!.groups.map((g) => g.name)).toEqual(["Photon", "earnest.io", "Weemuu"]);
    expect(back.states).toEqual({ scan: "needs" });
    expect(back.waiting).toBe(2);
    expect(back.team).toHaveLength(5);
    expect(parseCache("{")).toEqual({ projects: null, states: {}, waiting: null, team: [], lessonWaits: false });
    expect(parseCache(JSON.stringify({ lessonWaits: true })).lessonWaits).toBe(true);
    expect(parseCache(JSON.stringify({ waiting: -1 })).waiting).toBeNull();
  });
  it("keeps the saved faces, so a hire's colour is right on the next page's first paint (H3)", () => {
    const faces = { a: { colour: "#2E8C83", ears: "tuft" }, b: { colour: "red", ears: "tuft" }, c: { colour: "#000000", ears: "<b>" }, d: null };
    expect(parseCache(JSON.stringify({ faces })).faces).toEqual({ a: { colour: "#2E8C83", ears: "tuft" } });
    expect(parseCache(JSON.stringify({})).faces).toBeUndefined();
    expect(parseCache(JSON.stringify({ ways: { a: "maker", b: "boss", c: 3 } })).ways).toEqual({ a: "maker" });
  });

  it("reads the team, and finds the Tech Lead to tell", () => {
    expect(teamOf({ members: team }).map((m) => m.name)).toEqual(["Duuni", "Feeni", "Kooti", "Formi", "Ordo"]);
    expect(teamOf(null)).toEqual([]);
    expect(leadOf(team)?.name).toBe("Duuni");
    expect(leadOf([{ id: "s", name: "Sol", role: "tech_lead", status: "asleep" }])?.name).toBe("Sol");
    // Tell names the real lead, or says "the Tech Lead"; never a made-up name.
    expect(tellWho(leadOf([{ id: "s", name: "Sol", role: "tech_lead", status: "asleep" }]))).toBe("Sol");
    expect(tellWho(leadOf([{ id: "k", name: "Kooti", role: "Tester", status: "asleep" }]))).toBe("the Tech Lead");
    expect(leadOf([])).toBeNull();
  });
});

describe("the shell's keys", () => {
  const k = (key: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; typing: boolean }> = {}, afterG = false) => shellKey({ key, metaKey: false, ctrlKey: false, altKey: false, typing: false, ...o }, afterG);
  it("finds with ⌘K or Ctrl+K, even while typing", () => {
    expect(k("k", { metaKey: true })).toBe("palette");
    expect(k("K", { ctrlKey: true, typing: true })).toBe("palette");
  });
  it("tells Duuni with C, and goes to Needs you with G then N, but not while typing", () => {
    expect(k("c")).toBe("tell");
    expect(k("g")).toBe("go");
    expect(k("n", {}, true)).toBe("needs");
    expect(k("n")).toBeNull();
    expect(k("c", { typing: true })).toBeNull();
    expect(k("c", { metaKey: true })).toBeNull();
  });
});

describe("reading the server", () => {
  it("counts what waits", () => {
    expect(waitingCount(200, { items: [{}, {}] })).toBe(2);
    expect(waitingCount(401, null)).toBeNull();
    expect(badgeText(100)).toBe("99+");
  });

  it("reads project states and lists", () => {
    expect(tabState({ waiting: { count: 1 }, doing: [] })).toBe("needs");
    expect(tabState({ waiting: { count: 0 }, doing: [{}] })).toBe("moving");
    expect(tabState(null)).toBe("unknown");
    expect(statesOf({ states: { a: "needs", b: "odd" } })).toEqual({ a: "needs" });
    expect(projectList(200, BODY)!.map((p) => p.id)).toEqual(["scan", "map", "light", "old"]);
    expect(projectList(503, null)).toBeNull();
    expect(groupState([{ id: "scan" }, { id: "map" }], { scan: "needs" })).toBe("needs");
  });
});

describe("shellOf (GET /api/shell)", () => {
  const shell = {
    brands: [{ id: "b1", name: "Photon", projects: [{ id: "p1", name: "Scan", state: "needs" }] }],
    projects: [{ id: "p2", name: "Light", state: "resting" }],
    waiting: 3,
    lessonWaits: true,
    team: [
      { id: "a1", name: "Duuni", role: "Tech Lead", status: "waiting", face: { colour: "teal", ears: "round" }, way: "finisher", voice: { f0: 200 } },
      { id: "a2", name: "Ola", role: "Ops", status: "working", face: null, way: "wizard", voice: "loud" },
    ],
    leadId: "a1",
    mapWaiting: null,
    rulesOff: 1,
  };
  it("gives the nav its groups, states, counts, team, faces, ways (only the four) and picked voices (objects only)", () => {
    expect(shellOf(200, shell)).toEqual({
      projects: { groups: [{ id: "b1", name: "Photon", projects: [{ id: "p1", name: "Scan" }] }], loose: [{ id: "p2", name: "Light" }] },
      states: { p1: "needs", p2: "resting" },
      waiting: 3,
      lessonWaits: true,
      team: [
        { id: "a1", name: "Duuni", role: "Tech Lead", status: "waiting" },
        { id: "a2", name: "Ola", role: "Ops", status: "working" },
      ],
      faces: { a1: { colour: "teal", ears: "round" } },
      ways: { a1: "finisher" },
      voices: { a1: { f0: 200 } },
      rulesOff: 1,
      mapWaiting: null,
      role: "owner",
    });
  });
  it("is null for anything but a 200 with projects; bad parts fall back", () => {
    expect(shellOf(401, { error: "signed_out" })).toBeNull();
    expect(shellOf(200, null)).toBeNull();
    expect(shellOf(200, { brands: [] })).toBeNull();
    expect(shellOf(200, { projects: [{ id: "x", name: "X", state: "on fire" }], waiting: -1, rulesOff: "2", mapWaiting: { open: 2, lead: "Duuni" } })).toMatchObject({ states: {}, waiting: 0, rulesOff: 0, team: [], mapWaiting: { open: 2, lead: "Duuni" } });
  });
});

describe("what each role's nav shows (part 8b)", () => {
  it("the owner: Needs you, and Setup with Members last", () => {
    const m = sideModel(input());
    expect(m.top.map((r) => r.id)).toContain("queue");
    expect(m.top.map((r) => r.id)).toContain("company");
    expect(m.setup.rows.map((r) => r.id)).toEqual(["connections", "servers", "tools", "lessons", "members"]);
  });
  it("an admin: no Needs you; Setup holds Members only", () => {
    const m = sideModel(input({ role: "admin" }));
    expect(m.top.map((r) => r.id)).toEqual(["chats", "work", "team"]);
    expect(m.setup.rows.map((r) => r.id)).toEqual(["members"]);
  });
  it("a member: no Needs you, no count, no Setup", () => {
    const m = sideModel(input({ role: "member" }));
    expect(m.top.map((r) => r.id)).toEqual(["chats", "work", "team"]);
    expect(m.top.some((r) => r.badge)).toBe(false);
    expect(m.setup.rows).toEqual([]);
  });
  it("reads me.role from the shell, the owner when it isn't there; the cache keeps it", () => {
    expect(shellOf(200, { brands: [], projects: [], me: { role: "member" } })?.role).toBe("member");
    expect(shellOf(200, { brands: [], projects: [], me: { role: "root" } })?.role).toBe("owner");
    expect(parseCache(JSON.stringify({ role: "admin" })).role).toBe("admin");
    expect(parseCache(JSON.stringify({ role: "god" })).role).toBeUndefined();
  });
});
