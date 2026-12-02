import { describe, expect, it } from "vitest";
import type { ViewDetail, ViewItem } from "./projects-view.ts";
import { fact, itemDiffers, itemTitle, pipeRows, places, scanError, scanText, sourcesText, statusFor } from "./spaces-views.ts";

const sol = { id: "lead1", name: "Sol", role: "Tech Lead" };

const item = (id: string, over: Partial<ViewItem> = {}): ViewItem => ({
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
  ...over,
});

const runs = (v: string) => [{ label: "Runs as", value: v }];

const detail = (kind: string, items: ViewItem[], differs: ViewDetail["differs"] = []): ViewDetail => ({
  project: { id: "scan", name: "Photon Scan", brand: null },
  kind,
  keeper: sol,
  checkedAt: "2026-11-18T17:40:00.000Z",
  refreshing: false,
  otherViews: [],
  items,
  differs,
});

const flagOn = (itemId: string | null, sentence = "x") => ({ id: `f-${itemId}`, itemId, sentence, raisedAt: "2026-11-18T17:00:00.000Z", source: "repo" as const });

describe("fact", () => {
  it("finds a fact by its label, ignoring case", () => expect(fact(item("a", { facts: runs("systemd") }), "runs as")).toBe("systemd"));
  it("is null when missing", () => expect(fact(item("a"), "Runs as")).toBeNull());
});

describe("places", () => {
  it("groups what is in the repo by where it runs, in the order first seen, and keeps what is gone apart", () => {
    const d = detail("architecture", [
      item("caddy", { facts: runs("Docker, receiver stack") }),
      item("catalog-api", { facts: runs("systemd") }),
      item("api", { facts: runs("Docker, receiver stack") }),
      item("web", { kind: "package" }),
      item("old", { state: "retired", facts: runs("systemd") }),
    ]);
    const p = places(d.items);
    expect(p.places.map((x) => [x.name, x.items.map((i) => i.id)])).toEqual([
      ["Docker, receiver stack", ["caddy", "api"]],
      ["systemd", ["catalog-api"]],
      ["Elsewhere", ["web"]],
    ]);
    expect(p.gone.map((i) => i.id)).toEqual(["old"]);
  });

  it("puts places the way traffic goes: sites, then services, then packages", () => {
    const d = detail("architecture", [
      item("lib", { kind: "package", facts: runs("Node package") }),
      item("api", { facts: runs("systemd") }),
      item("map", { kind: "site", facts: runs("nginx") }),
      item("db", { facts: runs("Docker, x stack") }),
    ]);
    expect(places(d.items).places.map((x) => x.name)).toEqual(["nginx", "systemd", "Docker, x stack", "Node package"]);
  });
});

describe("itemDiffers and statusFor", () => {
  const d = detail("architecture", [item("event"), item("old", { state: "retired" }), item("api")], [flagOn("event", "event needs queue")]);
  it("finds the flags on an item", () => expect(itemDiffers(d, "event").map((f) => f.sentence)).toEqual(["event needs queue"]));
  it.each([
    ["event", { tone: "warn", text: "Differs" }],
    ["old", { tone: "quiet", text: "Gone from the repo" }],
    ["api", { tone: "ok", text: "In the repo" }],
  ])("%s", (id, s) => expect(statusFor(d, d.items.find((i) => i.id === id)!)).toEqual(s));
  it("calls a keeper's item what it is", () => expect(statusFor(d, item("x", { fromRepo: false }))).toEqual({ tone: "ok", text: "Current" }));
});

describe("sourcesText", () => {
  it.each([
    [undefined, null],
    [{ files: [], partial: false }, "The last read found no files Weemuu understands."],
    [{ files: ["deploy/compose.yml"], partial: false }, "Read from deploy/compose.yml."],
    [{ files: ["a", "b", "c"], partial: false }, "Read from a, b and c."],
    [{ files: ["a", "b", "c", "d", "e"], partial: true }, "Read from 5 files. Weemuu stopped early, so some files weren't read."],
  ])("%j", (s, text) => expect(sourcesText(s)).toBe(text));
});

describe("scanText and scanError", () => {
  it("says what the read found", () => {
    expect(scanText({ items: 4, retired: 1, differs: 2, files: ["a", "b"], partial: false })).toBe("Read 2 files: 4 things, 1 gone since last time, 2 differ.");
    expect(scanText({ items: 1, retired: 0, differs: 0, files: ["a"], partial: true })).toBe("Read 1 file: 1 thing. Weemuu stopped early, so some files weren't read.");
  });
  it("shows the server's words for no_repo, and plain words otherwise", () => {
    expect(scanError(409, { error: "no_repo", message: "Set the project's folder first." })).toBe("Set the project's folder first.");
    expect(scanError(409, { error: "no_repo" })).toBe("Weemuu can't read this project's folder. Is it set, and does it exist on this machine?");
    expect(scanError(401, null)).toBe("Sign in again to read the repo.");
    expect(scanError(403, null)).toBe("Only the owner can do this.");
    expect(scanError(0, null)).toBe("Can't reach crew-server. Is it running?");
    expect(scanError(500, null)).toBe("Couldn't read the repo (error 500). Try again in a moment.");
  });
});

describe("pipeRows", () => {
  const d = detail(
    "data",
    [
      item("counts", { kind: "source", title: "Weekly lens counts", about: "Usually arrives Tuesday night.", fromRepo: false, facts: [{ label: "Becomes", value: "Lens per site" }, { label: "Used by", value: "Lens model" }, { label: "Fresh", value: "2 days late" }] }),
      item("temp", { kind: "source", title: "Sea temperature", fromRepo: false, facts: [{ label: "Becomes", value: "Daily temperature" }, { label: "Fresh", value: "Today 05:40" }, { label: "Where", value: "earnest01" }] }),
      item("old", { state: "retired", fromRepo: false }),
    ],
    [flagOn("counts", "This week's counts haven't arrived.")],
  );
  it("reads source, what it becomes, who uses it and how fresh it is", () => {
    const rows = pipeRows(d);
    expect(rows.map((r) => [r.id, r.src, r.out, r.used, r.fresh])).toEqual([
      ["counts", "Weekly lens counts", "Lens per site", "Lens model", { tone: "warn", text: "2 days late" }],
      ["temp", "Sea temperature", "Daily temperature", null, { tone: "ok", text: "Today 05:40" }],
      ["old", "old", null, null, { tone: "quiet", text: "Retired" }],
    ]);
  });
  it("puts the keeper's words, what differs and the other facts in the detail", () => {
    const rows = pipeRows(d);
    expect(rows[0]!.notes).toEqual(["This week's counts haven't arrived.", "Usually arrives Tuesday night."]);
    expect(rows[1]!.facts).toEqual([{ label: "Where", value: "earnest01" }]);
  });
  it("says late when a flagged row has no Fresh fact, and when it was updated otherwise", () => {
    const rows = pipeRows(detail("data", [item("a"), item("b")], [flagOn("a")]));
    expect(rows.map((r) => r.fresh)).toEqual([
      { tone: "warn", text: "Late" },
      { tone: "ok", text: "Updated 18 Nov" },
    ]);
  });
});

describe("itemTitle", () => {
  const listen = (v: string) => [{ label: "Listens", value: v }];
  it("adds where it listens only when two items share a name", () => {
    const a = item("a", { title: "map.photon.example", facts: listen("80") });
    const b = item("b", { title: "map.photon.example", facts: listen("443 ssl") });
    const c = item("c", { title: "api", facts: listen("3000") });
    expect([a, b, c].map((i) => itemTitle(i, [a, b, c]))).toEqual(["map.photon.example · 80", "map.photon.example · 443 ssl", "api"]);
  });
});
