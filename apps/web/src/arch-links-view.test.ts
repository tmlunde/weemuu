import { describe, expect, it } from "vitest";
import type { ItemLink, ViewItem } from "./projects-view.ts";
import { arrows, bandsOf, firstPart, chipGroups, crossings, endOf, lit, orderPlaces, orthoRoutes, roundedPath, slots, stubs } from "./arch-links-view.ts";

const part = (id: string, links: ItemLink[] = [], over: Partial<ViewItem> = {}): ViewItem => ({
  id,
  state: "real",
  kind: "service",
  title: id,
  about: null,
  from: "project",
  by: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-18T05:40:00.000Z",
  approvedAt: null,
  url: null,
  tasks: [],
  replaces: null,
  replacedBy: null,
  waitingForYou: false,
  facts: [],
  versions: [],
  fromRepo: true,
  links,
  ...over,
});
const to = (id: string, how: ItemLink["how"], why = "f:1"): ItemLink => ({ to: id, name: id, how, why, outside: false });
const out = (name: string, how: ItemLink["how"], why = "f:2"): ItemLink => ({ to: null, name, how, why, outside: true });

const ITEMS = [
  part("site", [to("api", "sends", "nginx.conf:4"), out("tiles.example.org", "sends")], { kind: "site" }),
  part("api", [to("db", "needs", "compose.yml:7"), out("postgresql", "needs")]),
  part("db"),
  part("worker", [out("postgresql", "needs"), to("gone", "needs")]),
  part("gone", [to("api", "needs")], { state: "retired" }),
];

describe("arrows and stubs", () => {
  it("draws only between parts in the repo now, and to the stubs outside it", () => {
    expect(arrows(ITEMS)).toEqual([
      { from: "site", to: "api", how: "sends", why: "nginx.conf:4" },
      { from: "site", to: "outside:tiles.example.org", how: "sends", why: "f:2" },
      { from: "api", to: "db", how: "needs", why: "compose.yml:7" },
      { from: "api", to: "outside:postgresql", how: "needs", why: "f:2" },
      { from: "worker", to: "outside:postgresql", how: "needs", why: "f:2" },
    ]);
  });
  it("makes one stub per end outside the repo", () => {
    expect(stubs(ITEMS)).toEqual([
      { id: "outside:postgresql", name: "postgresql" },
      { id: "outside:tiles.example.org", name: "tiles.example.org" },
    ]);
    expect(endOf({ to: null, name: "x" })).toBe("outside:x");
    expect(endOf({ to: "a", name: "x" })).toBe("a");
  });
  it("has nothing for parts without links", () => {
    const bare = part("b");
    delete bare.links;
    expect(arrows([part("a"), bare])).toEqual([]);
    expect(stubs([part("a")])).toEqual([]);
  });
});

describe("firstPart", () => {
  it("opens on a part that differs, else the most connected one, never a loose part first", () => {
    const loose = part("loose");
    expect(firstPart([loose, ...ITEMS], (id) => id === "db")?.id).toBe("db");
    // api: site sends to it, it needs db and postgresql: three arrows, the most.
    expect(firstPart([loose, ...ITEMS], () => false)?.id).toBe("api");
    expect(firstPart([loose, part("other")], () => false)?.id).toBe("loose");
    expect(firstPart([part("old", [], { state: "retired" })], () => false)?.id).toBe("old");
    expect(firstPart([], () => false)).toBeNull();
  });
});

describe("chipGroups", () => {
  it("says what a part sends to, needs and uses, then what reaches it", () => {
    expect(chipGroups(ITEMS, "api")).toEqual([
      { label: "Needs", ends: [{ id: "db", name: "db", why: "compose.yml:7" }, { id: null, name: "postgresql", why: "f:2" }] },
      { label: "Gets traffic from", ends: [{ id: "site", name: "site", why: "nginx.conf:4" }] },
    ]);
    expect(chipGroups(ITEMS, "db")).toEqual([{ label: "Needed by", ends: [{ id: "api", name: "api", why: "compose.yml:7" }] }]);
    expect(chipGroups([part("a", [to("b", "uses")]), part("b")], "b")).toEqual([{ label: "Used by", ends: [{ id: "a", name: "a", why: "f:1" }] }]);
    expect(chipGroups(ITEMS, "site")[0]).toMatchObject({ label: "Sends to" });
  });
});

describe("lit", () => {
  it("lights the clicked part's arrows, both ways, and the parts at their ends", () => {
    const all = arrows(ITEMS);
    const on = lit(all, "api")!;
    expect([...on.arrows]).toEqual([0, 2, 3]);
    expect([...on.parts].sort()).toEqual(["api", "db", "outside:postgresql", "site"]);
    expect(lit(all, null)).toBeNull();
  });
});

describe("the drawing pass: order and routes (step 14)", () => {
  const A = (from: string, to: string) => ({ from, to, how: "sends" as const, why: "x:1" });
  it("orders the parts of each place so fewer arrows cross", () => {
    const places = [
      { name: "sites", items: [{ id: "s1" }, { id: "s2" }, { id: "s3" }] },
      { name: "services", items: [{ id: "c" }, { id: "b" }, { id: "a" }] },
    ];
    const all = [A("s1", "a"), A("s2", "b"), A("s3", "c")];
    expect(crossings(places, all)).toBe(3);
    const out = orderPlaces(places, all);
    expect(crossings(out, all)).toBe(0);
    // Places keep their order; only the parts in them move.
    expect(out.map((p) => p.name)).toEqual(["sites", "services"]);
  });
  it("brings parts that link within a place next to each other when it helps", () => {
    const places = [{ items: [{ id: "x" }, { id: "y" }, { id: "z" }] }, { items: [{ id: "q" }] }];
    const out = orderPlaces(places, [A("x", "z"), A("z", "q")]);
    const ids = out[0]!.items.map((i) => i.id);
    expect(Math.abs(ids.indexOf("x") - ids.indexOf("z"))).toBe(1);
  });
  it("groups boxes into bands by height", () => {
    expect(bandsOf([{ left: 0, top: 0, width: 10, height: 40 }, { left: 20, top: 10, width: 10, height: 40 }, { left: 0, top: 100, width: 10, height: 40 }])).toEqual([
      { top: 0, bottom: 50 },
      { top: 100, bottom: 140 },
    ]);
  });
  it("rounds the corners of a path", () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 0, y: 20 }, { x: 40, y: 20 }])).toBe("M0,0 L0,12 Q0,20 8,20 L40,20");
  });
  const a = { left: 0, top: 0, width: 100, height: 40 };
  const b = { left: 300, top: 200, width: 100, height: 40 };
  const blocker = { left: 300, top: 100, width: 100, height: 40 };
  it("runs right-angled through the gaps, around a part in the way, never through it", () => {
    const [r] = orthoRoutes([A("a", "b")], new Map([["a", a], ["b", b]]), [a, b, blocker], 600);
    const nums = r!.d.match(/-?[\d.]+/g)!.map(Number);
    const xs = nums.filter((_, n) => n % 2 === 0);
    // It goes down a channel beside the blocker (300–400), not straight down through it.
    expect(xs.some((x) => x < 294 || x > 406)).toBe(true);
    expect(r!.d.startsWith("M50,40")).toBe(true);
    expect(r!.d.endsWith("L350,200")).toBe(true);
    // Its label sits in the gap below a, on the line, not on a part.
    expect(r!.label.y).toBeGreaterThan(40);
    expect(r!.label.y).toBeLessThan(100);
  });
  it("draws a straight line between neighbours in one band", () => {
    const n1 = { left: 0, top: 0, width: 100, height: 40 };
    const n2 = { left: 172, top: 0, width: 100, height: 40 };
    const [r] = orthoRoutes([A("n1", "n2")], new Map([["n1", n1], ["n2", n2]]), [n1, n2], 600);
    expect(r!.d).toBe("M100,20 L172,20");
    expect(r!.label).toEqual({ x: 136, y: 20 });
  });
  it("gives arrows that share a gap their own lanes", () => {
    const c = { left: 200, top: 0, width: 100, height: 40 };
    const d = { left: 0, top: 120, width: 100, height: 40 };
    const routes = orthoRoutes([A("a", "d"), A("c", "d")], new Map([["a", a], ["c", c], ["d", d]]), [a, c, d], 600);
    const laneOf = (s: string) => Number(/L[\d.]+,([\d.]+)/.exec(s)![1]);
    expect(laneOf(routes[0]!.d)).not.toBe(laneOf(routes[1]!.d));
  });
});

describe("slots", () => {
  it("fans several arrows at one part out in the order of their other ends, left to right", () => {
    const all = [
      { from: "s", to: "right", how: "sends" as const, why: "" },
      { from: "s", to: "left", how: "sends" as const, why: "" },
      { from: "x", to: "left", how: "needs" as const, why: "" },
    ];
    const x: Record<string, number> = { s: 50, x: 500, left: 0, right: 900 };
    expect(slots(all, (id) => x[id]!)).toEqual([
      { from: 0.8, to: 0 },
      { from: -0.8, to: -0.8 },
      { from: 0, to: 0.8 },
    ]);
  });
});
