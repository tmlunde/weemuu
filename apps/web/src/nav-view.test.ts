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
  LOWER_LINKS,
  PHONE_TABS,
  phoneTabOf,
  moreModel,
  waitingCount,
  activityOf,
  agoLong,
  agoShort,
  momentsOf,
  QUIET_DAYS,
  RECENT_DAYS,
  rowSaid,
  tierOf,
  type Activity,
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
  it("runs Work alone at the top, Team and Company under Projects, and no Chat or Needs you (simple-nav)", () => {
    expect(TOP_LINKS.map((l) => [l.label, l.href])).toEqual([["Work", "/work.html"]]);
    expect(LOWER_LINKS.map((l) => [l.label, l.href])).toEqual([
      ["Team", "/team.html"],
      ["Company", "/company.html"],
    ]);
    const m = sideModel(input());
    expect([...m.top, ...m.lower].map((r) => r.id)).toEqual(["work", "team", "company"]);
  });

  it("the phone's bar: Work, Projects, More; each page belongs to one", () => {
    expect(PHONE_TABS.map((t) => [t.label, t.href])).toEqual([
      ["Work", "/work.html"],
      ["Projects", "/"],
      ["More", "/more.html"],
    ]);
    expect(phoneTabOf("work", null)).toBe("work");
    expect(phoneTabOf("work", "map")).toBe("projects");
    expect(phoneTabOf("home", null)).toBe("projects");
    expect(phoneTabOf("library", null)).toBe("projects");
    expect(phoneTabOf("team", null)).toBe("more");
    expect(phoneTabOf("connections", null)).toBe("more");
  });

  it("More: Team, Company and Conversations, then Setup, as each role's sidebar", () => {
    const o = moreModel("owner", true);
    expect(o.main.map((l) => l.label)).toEqual(["Team", "Company", "Conversations"]);
    expect(o.setup.map((l) => [l.label, l.dot])).toEqual([["Connections", null], ["Servers", null], ["Tools", null], ["Lessons", "a lesson waits for your yes"], ["Members", null]]);
    expect(moreModel("admin").main.map((l) => l.label)).toEqual(["Team", "Conversations"]);
    expect(moreModel("admin").setup.map((l) => l.label)).toEqual(["Members"]);
    expect(moreModel("member").setup).toEqual([]);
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
    expect(m.groups[0]!.projects[0]).toMatchObject({ href: "/conversations.html?id=scan", state: "needs", said: "needs you", tier: null });
    expect(m.groups.map((g) => g.library?.href ?? null)).toEqual(["/library.html?brand=photon", "/library.html?brand=earnestio", "/library.html?brand=weemuu", null]);
    expect(sideModel(input({ current: "library", brandId: "earnestio" })).groups.map((g) => g.library?.current ?? null)).toEqual([false, true, false, null]);
  });

  it("puts the yellow count on Work, and none when nothing waits or it is unknown", () => {
    expect(sideModel(input()).top.map((r) => r.badge)).toEqual(["3"]);
    expect(sideModel(input()).lower.map((r) => r.badge)).toEqual([null, null]);
    expect(sideModel(input({ waiting: 0 })).top[0]!.badge).toBeNull();
    expect(sideModel(input({ waiting: null })).top[0]!.badge).toBeNull();
  });

  it("shows the team's faces on the Team row: whoever waits first, then who works, four at most", () => {
    const row = sideModel(input()).lower.find((r) => r.id === "team")!;
    expect(row.faces.map((f) => [f.name, f.state])).toEqual([
      ["Feeni", "needs"],
      ["Duuni", "think"],
      ["Formi", "think"],
      ["Ordo", "think"],
    ]);
    expect(teamFaces([{ id: "k", name: "Kooti", role: "Tester", status: "asleep" }])).toEqual([{ id: "k", name: "Kooti", role: "Tester", state: "idle" }]);
  });

  it("marks the current page and the open project", () => {
    expect(sideModel(input({ current: "team" })).lower.filter((r) => r.current).map((r) => r.id)).toEqual(["team"]);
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
    expect(pageHead("work", null, groups)).toEqual({ crumb: null, title: "Work" });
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
      activity: {},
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
  it("the owner: Work with its count, Company, and Setup with Members last", () => {
    const m = sideModel(input());
    expect(m.top[0]).toMatchObject({ id: "work", badge: "3" });
    expect(m.lower.map((r) => r.id)).toContain("company");
    expect(m.setup.rows.map((r) => r.id)).toEqual(["connections", "servers", "tools", "lessons", "members"]);
  });
  it("an admin: Work without a count, no Company; Setup holds Members only", () => {
    const m = sideModel(input({ role: "admin" }));
    expect(m.top.map((r) => [r.id, r.badge])).toEqual([["work", null]]);
    expect(m.lower.map((r) => r.id)).toEqual(["team"]);
    expect(m.setup.rows.map((r) => r.id)).toEqual(["members"]);
  });
  it("a member: no count, no Company, no Setup", () => {
    const m = sideModel(input({ role: "member" }));
    expect([...m.top, ...m.lower].map((r) => r.id)).toEqual(["work", "team"]);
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

describe("activity: working now, waits for you, recent, earlier, quiet", () => {
  const NOW = Date.parse("2026-12-09T12:00:00.000Z");
  const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
  const act = (o: Partial<Activity> = {}): Activity => ({ working: [], waiting: 0, lastActiveAt: daysAgo(1), ...o });

  it("keeps the thresholds at 7 and 28 days", () => {
    expect([RECENT_DAYS, QUIET_DAYS]).toEqual([7, 28]);
  });

  it("puts working now before waits for you, and both before the time since", () => {
    expect(tierOf(act({ working: [{ agentId: "d", since: daysAgo(0) }], waiting: 2, lastActiveAt: daysAgo(90) }), NOW)).toBe("now");
    expect(tierOf(act({ waiting: 1, lastActiveAt: daysAgo(90) }), NOW)).toBe("waits");
    expect(tierOf(act({ lastActiveAt: daysAgo(0) }), NOW)).toBe("recent");
    expect(tierOf(act({ lastActiveAt: daysAgo(7) }), NOW)).toBe("recent");
    expect(tierOf(act({ lastActiveAt: daysAgo(7.01) }), NOW)).toBe("earlier");
    expect(tierOf(act({ lastActiveAt: daysAgo(28) }), NOW)).toBe("earlier");
    expect(tierOf(act({ lastActiveAt: daysAgo(28.01) }), NOW)).toBe("quiet");
    // Nothing known is never quiet: nothing folds away on a guess.
    expect(tierOf(act({ lastActiveAt: null }), NOW)).toBe("earlier");
  });

  it("says how long ago, short on hover and in words for a screen reader", () => {
    expect([30_000, 12 * 60_000, 3 * 3_600_000, 4 * 86_400_000, 35 * 86_400_000].map(agoShort)).toEqual(["now", "12 min", "3 h", "4 d", "5 wk"]);
    expect([30_000, 60_000, 3_600_000, 16 * 86_400_000, 35 * 86_400_000].map(agoLong)).toEqual(["just now", "1 minute ago", "1 hour ago", "16 days ago", "5 weeks ago"]);
    expect(agoLong(28 * 86_400_000)).toBe("28 days ago");
    expect(agoShort(30 * 86_400_000)).toBe("4 wk");
  });

  it("gives every row words as well as marks", () => {
    const w = act({ working: [{ agentId: "d", since: daysAgo(0) }] });
    expect(rowSaid(w, "now", ["Duuni"], NOW)).toBe("Duuni working now");
    expect(rowSaid({ ...w, waiting: 1 }, "now", ["Duuni", "Kooti"], NOW)).toBe("Duuni and Kooti working now, and 1 card waiting for you");
    expect(rowSaid(act({ waiting: 2 }), "waits", [], NOW)).toBe("waits for you, 2 cards");
    expect(rowSaid(act({ lastActiveAt: new Date(NOW - 3 * 3_600_000).toISOString() }), "recent", [], NOW)).toBe("active 3 hours ago");
    expect(rowSaid(act({ lastActiveAt: daysAgo(35) }), "quiet", [], NOW)).toBe("quiet, last active 5 weeks ago");
  });

  it("reads activity from the shell and keeps it in the cache; anything malformed is left out", () => {
    expect(activityOf({ working: [{ agentId: "d", since: daysAgo(0) }, { agentId: 3 }], waiting: 1, lastActiveAt: null })).toEqual({ working: [{ agentId: "d", since: daysAgo(0) }], waiting: 1, lastActiveAt: null });
    expect(activityOf({ working: [], waiting: -1, lastActiveAt: null })).toBeNull();
    expect(activityOf({ working: [], waiting: 0, lastActiveAt: "yesterday" })).toBeNull();
    expect(activityOf({ id: "x", state: "resting" })).toBeNull();
    const sh = shellOf(200, { brands: [], projects: [{ id: "p", name: "P", state: "moving", working: [{ agentId: "d", since: daysAgo(0) }], waiting: 0, lastActiveAt: daysAgo(0) }, { id: "q", name: "Q", state: "resting" }] })!;
    expect(sh.states).toEqual({ p: "moving", q: "resting" });
    expect(Object.keys(sh.activity)).toEqual(["p"]);
    expect(parseCache(JSON.stringify({ activity: { ...sh.activity, bad: { working: "no" } } })).activity).toEqual(sh.activity);
  });

  describe("in the sidebar", () => {
    // Photon: Scan (working), Map (quiet). earnest.io: Light API (quiet): the whole brand is quiet. Other: Old one (earlier).
    const activity: Record<string, Activity> = {
      scan: act({ working: [{ agentId: "d", since: new Date(NOW - 12 * 60_000).toISOString() }], waiting: 1, lastActiveAt: daysAgo(0) }),
      map: act({ lastActiveAt: daysAgo(35) }),
      light: act({ lastActiveAt: daysAgo(40) }),
      old: act({ lastActiveAt: daysAgo(16) }),
    };
    const m = (o: Partial<SideInput> = {}) => sideModel(input({ activity, now: NOW, ...o }));

    it("keeps brands and projects in their order: a state changes a row, never its place", () => {
      const busy = m();
      expect(busy.groups.map((g) => [g.name, g.projects.map((p) => p.name)])).toEqual([
        ["Photon", ["Photon Scan"]],
        ["Weemuu", []],
        ["Other", ["Old one"]],
      ]);
      const calm = m({ activity: { ...activity, scan: act({ lastActiveAt: daysAgo(2) }) } });
      expect(calm.groups.map((g) => g.projects.map((p) => p.name))).toEqual(busy.groups.map((g) => g.projects.map((p) => p.name)));
    });

    it("shows who works there, with words, and how long on hover", () => {
      const scan = m().groups[0]!.projects[0]!;
      expect(scan).toMatchObject({ tier: "now", faces: [{ id: "d", name: "Duuni", role: "Tech Lead" }], alsoWaits: true, ago: "Duuni · 12 min", said: "Duuni working now, and 1 card waiting for you" });
      expect(m().groups[2]!.projects[0]).toMatchObject({ tier: "earlier", faces: [], ago: "16 d", said: "active 16 days ago" });
    });

    it("folds quiet projects into Quiet at the end, a wholly quiet brand with its library; folded until opened", () => {
      const q = m().quiet!;
      expect(q.folded).toBe(true);
      expect(q.count).toBe(2);
      expect(q.items.map((x) => (x.kind === "brand" ? `brand ${x.brand.name}: ${x.brand.projects.map((p) => p.name).join()} + ${x.brand.library!.href}` : `project ${x.project.name}`))).toEqual(["project Photon Map", "brand earnest.io: Light API + /library.html?brand=earnestio"]);
      expect(q.items[0]).toMatchObject({ project: { said: "quiet, last active 5 weeks ago", ago: "5 wk" } });
      expect(m({ fold: { quiet: false } }).quiet!.folded).toBe(false);
      expect(m({ activity: {} }).quiet).toBeNull();
    });

    it("never folds away the project or library on screen; it comes back the moment anything happens", () => {
      const on = m({ current: "projects", projectId: "map" });
      expect(on.groups[0]!.projects.map((p) => p.id)).toEqual(["scan", "map"]);
      expect(on.quiet!.count).toBe(1);
      expect(m({ current: "library", brandId: "earnestio" }).groups.map((g) => g.name)).toContain("earnest.io");
      const woke = m({ activity: { ...activity, map: act({ lastActiveAt: daysAgo(0) }) } });
      expect(woke.groups[0]!.projects.map((p) => p.id)).toEqual(["scan", "map"]);
    });

    it("a folded brand shows the faces of who works inside and the yellow dot on its head", () => {
      const f = m({ fold: { [brandFoldKey("photon")]: true } });
      expect(f.groups[0]).toMatchObject({ folded: true, dot: true, faces: [{ id: "d", name: "Duuni" }] });
      expect(m().groups[0]!.faces).toEqual([]);
    });

    it("an old cache with no activity draws the state's dot as before, and nothing is quiet", () => {
      const old = sideModel(input());
      expect(old.quiet).toBeNull();
      expect(old.groups[0]!.projects[0]).toMatchObject({ tier: null, said: "needs you", faces: [], ago: null });
    });
  });

  it("plays each change once: a run starts or ends, a card comes or is answered", () => {
    const d = { agentId: "d", since: daysAgo(0) };
    const k = { agentId: "k", since: daysAgo(0) };
    const before = { a: act(), b: act({ working: [d, k] }), c: act(), e: act({ waiting: 1 }), f: act({ working: [d] }) };
    const after = { a: act({ working: [d] }), b: act({ working: [] }), c: act({ waiting: 1 }), e: act(), f: act({ working: [d] }), g: act({ working: [k] }) };
    expect(momentsOf(before, after)).toEqual({ a: { kind: "enter" }, b: { kind: "settle", agentId: "d" }, c: { kind: "ask" }, e: { kind: "calm" } });
    expect(momentsOf({ b: act({ working: [d, k] }) }, { b: act({ working: [k] }) })).toEqual({});
    expect(momentsOf(undefined, after)).toEqual({});
  });
});
