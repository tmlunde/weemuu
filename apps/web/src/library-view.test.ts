// The design library's words and order (docs/plans/design-library.md, section 1), on Photon-shaped
// data: a brand with Map and Scan building on it, an override with a change in flight, an empty
// section, a fresh project read from its repo, and Weemuu's own library with its creatures.
import { describe, expect, it } from "vitest";
import {
  cardOf,
  changeAsk,
  chipOf,
  commentActions,
  commentDoneLine,
  libraryAsk,
  pictureHref,
  commonHome,
  contrastText,
  crc32,
  downloadAll,
  emptyOf,
  fromBrand,
  fromProject,
  headOf,
  hexOf,
  inkOf,
  isBrandLibrary,
  isInternal,
  ordered,
  overview,
  ownCounts,
  panelOf,
  ratingOf,
  sectionEmpty,
  sectionOf,
  shortName,
  statesOf,
  syncedText,
  tabs,
  themeOf,
  valueOf,
  voiceOf,
  weightOf,
  zip,
  zipName,
  type BrandLibrary,
  type LibItem,
} from "./library-view.ts";
import type { ViewDetail } from "./projects-view.ts";

const feeni = { id: "des1", name: "Feeni", role: "Designer" };
let n = 0;
const item = (o: Partial<LibItem> & { title: string }): LibItem => {
  const seq = ++n;
  return {
    id: `i${seq}`,
    state: "real",
    kind: "colour",
    about: null,
    from: "brand",
    by: null,
    createdAt: `2026-11-20T10:00:${String(seq).padStart(2, "0")}.000Z`,
    updatedAt: "2026-11-20T10:00:00.000Z",
    approvedAt: "2026-11-20T10:00:00.000Z",
    url: null,
    tasks: [],
    replaces: null,
    replacedBy: null,
    waitingForYou: false,
    facts: [],
    versions: [],
    section: null,
    overrides: null,
    unknown: [],
    preview: null,
    origin: "keeper",
    ...o,
  };
};
const BR = "photon-scan:design/brand/";
const colour = (id: string, title: string, hex: string, o: Partial<LibItem> = {}) => item({ id, title, section: "colour", facts: [{ label: "Value", value: hex }, { label: "Lives in", value: `${BR}colours.json` }], ...o });

const deep = colour("deep", "Deep sea", "#0B3D5C", { about: "Headers and primary buttons." });
const fjord = colour("fjord", "Fjord", "#1F6E8C");
const coral = colour("coral", "Coral", "#E8735A", { about: "Accent and charts. Never for text." });
const ink = colour("ink", "Ink", "#10212B");
const logo = item({ id: "logo", title: "Logo", kind: "logo", section: "logo", picture: true, facts: [{ label: "Value", value: "SVG" }, { label: "File", value: "design/brand/logo.svg" }, { label: "Lives in", value: `${BR}logo.svg` }], preview: { kind: "logo", picture: true } });
const display = item({ id: "display", title: "Display", kind: "type", section: "type", facts: [{ label: "Font", value: "Photon Sans" }, { label: "Weight", value: "700" }, { label: "Sizes", value: "32 and 24" }, { label: "Lives in", value: `${BR}type.css` }] });
const button = item({ id: "button", title: "Button", kind: "component", section: "components", facts: [{ label: "Value", value: "Primary · Secondary · Quiet" }, { label: "States", value: "default, hover, focus, disabled" }, { label: "Import", value: "import { Button } from 'web/src/ui/Button'" }, { label: "Lives in", value: "photon-scan:web/src/ui/Button.tsx" }], preview: { kind: "button" } });
const plain = item({ id: "plain", title: "Plain and calm", kind: "voice", section: "voice", facts: [{ label: "Say", value: "Feeding stopped at Site 4 at 06:10." }, { label: "Not", value: "ANOMALY DETECTED at Site 4!" }] });

const BRAND: BrandLibrary = {
  brand: { id: "photon", name: "Photon", shared: "Calm, plain and site first" },
  keeper: feeni,
  checkedAt: null,
  refreshing: false,
  draftFrom: "photon-map",
  pictureProject: null,
  items: [deep, fjord, coral, ink, logo, display, button, plain],
  projects: [
    { id: "photon-map", name: "Photon Map", adds: 2, overrides: [{ itemId: "deep", by: "night", title: "Sea at night" }] },
    { id: "photon-scan", name: "Photon Scan", adds: 0, overrides: [] },
  ],
  synced: { at: "2026-11-28T09:00:00.000Z", after: "PR #41" },
  asks: [{ id: "ask-1", title: "Which font is Display?", kind: "library_ask" }],
  readOnly: false,
};
const brand = () => fromBrand(BRAND);

const night = colour("night", "Sea at night", "#082A3F", { from: "project", overrides: "deep", about: "Replaces Deep sea when the map is in night mode.", tasks: [{ id: "PMAP-4", title: "Night mode for the map" }], facts: [{ label: "Value", value: "#082A3F" }, { label: "Lives in", value: "photon-map:map/theme/night.json" }] });
const harbour = colour("harbour", "Harbour", "#6B4E16", { from: "project" });
const vessel = item({ id: "vessel", title: "Vessel marker", section: "components", kind: "component", from: "project", facts: [{ label: "States", value: "moving, still, stale, selected" }] });
const MAP: ViewDetail & { synced: { at: string; after: string | null } } = {
  project: { id: "photon-map", name: "Photon Map", brand: { id: "photon", name: "Photon" } },
  kind: "designs",
  keeper: feeni,
  checkedAt: null,
  refreshing: false,
  otherViews: ["architecture"],
  items: [...BRAND.items, harbour, night, vessel],
  differs: [],
  synced: { at: "2026-11-28T09:00:00.000Z", after: "PR #12" },
};
const map = () => fromProject(MAP);

describe("the library's shape and order", () => {
  it("checks a brand's answer, synced included", () => {
    expect(isBrandLibrary(BRAND)).toBe(true);
    expect(isBrandLibrary({ ...BRAND, synced: "x" })).toBe(false);
    expect(isBrandLibrary({ brand: {}, items: [] })).toBe(false);
  });

  it("shows every section as a tab with its count, a 0 too; Screens only on a project, Creatures only with creatures", () => {
    expect(tabs(brand(), false).map((t) => [t.label, t.count])).toEqual([
      ["Overview", null],
      ["Logo", 1],
      ["Colour", 4],
      ["Type", 1],
      ["Icons", 0],
      ["Voice", 1],
      ["Components", 1],
    ]);
    expect(tabs(map(), false).map((t) => t.label)).toContain("Screens");
    expect(tabs(map(), true).map((t) => [t.label, t.count]).filter(([, c]) => c !== null)).toEqual([
      ["Logo", 0],
      ["Colour", 2],
      ["Type", 0],
      ["Icons", 0],
      ["Voice", 0],
      ["Components", 1],
      ["Screens", 0],
    ]);
    const weemuu = fromBrand({ ...BRAND, items: [item({ title: "The brand Weemuu", section: "creatures", kind: "creature-brand" })] });
    expect(tabs(weemuu, false).map((t) => t.label)).toEqual(["Overview", "Logo", "Weemuus", "Colour", "Type", "Icons", "Voice", "Components"]);
  });

  it("shows Rules first and Space and motion after Type, only when a library has them; a rule copies as Do and Never", () => {
    const never = item({ title: "Never", section: "rules", kind: "rule-never", about: "Never a dark bar.", facts: [{ label: "Do", value: "Soft grey" }, { label: "Never", value: "A dark bar" }] });
    const corners = item({ title: "Corners", section: "space", kind: "space-corners", facts: [{ label: "Value", value: "8 · 14 · 16 · 999" }] });
    const lib = fromBrand({ ...BRAND, items: [...BRAND.items, never, corners] });
    expect(tabs(lib, false).map((t) => t.label)).toEqual(["Overview", "Rules", "Logo", "Colour", "Type", "Space and motion", "Icons", "Voice", "Components"]);
    expect(tabs(brand(), false).map((t) => t.label)).not.toContain("Rules");
    const panel = panelOf(lib, never);
    expect(panel.actions.find((x) => x.label === "Copy")?.copy).toBe("Do: Soft grey · Never: A dark bar · Never a dark bar.");
    expect(panel.more.map((m) => m.label)).not.toContain("Never");
    expect(panelOf(lib, corners).value).toBe("8 · 14 · 16 · 999");
  });

  it("puts a project's override right after the brand item it replaces, and its own additions last", () => {
    expect(ordered(map(), { tab: "colour", own: false }).map((i) => i.title)).toEqual(["Deep sea", "Sea at night", "Fjord", "Coral", "Ink", "Harbour"]);
    expect(ordered(map(), { tab: "colour", own: true }).map((i) => i.title)).toEqual(["Sea at night", "Harbour"]);
    // A brand's library never lists a project's items.
    expect(ordered(fromBrand({ ...BRAND, items: [...BRAND.items, harbour] }), { tab: "colour", own: false }).map((i) => i.title)).not.toContain("Harbour");
    expect(ownCounts(map())).toEqual({ adds: 2, overrides: 1 });
  });

  it("sorts items into sections by their own section, else their kind; a brand has no screens", () => {
    expect(sectionOf(item({ title: "x", kind: "colour-deep-sea" }))).toBe("colour");
    expect(sectionOf(item({ title: "x", kind: "screen", from: "brand" }))).toBe("components");
    expect(sectionOf(item({ title: "x", kind: "screen", from: "project" }))).toBe("screens");
  });
});

describe("words in the artboard's terms", () => {
  it("the head: title, the line under it, and the keeper line with the last sync", () => {
    const now = new Date("2026-11-29T12:00:00Z");
    expect(headOf(brand(), now)).toEqual({
      title: "Photon design library",
      line: "The look every Photon project starts from: logo and marks, colour, type, icons, voice and components. Projects inherit all of it and only add or override.",
      kept: "Feeni keeps it in step with the code after each merge · last synced after PR #41 · 28 Nov",
      keeper: "Feeni",
    });
    expect(headOf(map(), now).line).toBe("Everything Map looks like: Photon's library, plus what Map adds or overrides. Click anything to copy it, download it, or see where it lives in the repo.");
    expect(syncedText(null)).toBe("not synced yet");
    expect(syncedText({ at: now.toISOString(), after: null }, now)).toBe("last synced today");
    expect(headOf(fromBrand({ ...BRAND, keeper: null }), now).kept).toMatch(/^Weemuu keeps it in step/);
  });

  it("chips: from the brand, the project's only, its override; on a brand, where it is overridden", () => {
    expect(chipOf(map(), deep)).toEqual({ text: "from Photon", tone: "brand" });
    expect(chipOf(map(), harbour)).toEqual({ text: "Map only", tone: "own" });
    expect(chipOf(map(), night)).toEqual({ text: "Map overrides Deep sea", tone: "over" });
    expect(chipOf(brand(), deep)).toEqual({ text: "Overridden in Map", tone: "over" });
    expect(chipOf(brand(), fjord)).toBeNull();
    expect(shortName("Photon Map", "Photon")).toBe("Map");
  });

  it("a card: value, note, contrast in the artboard's words, chip, in flight, path", () => {
    expect(cardOf(map(), night, "night")).toEqual({
      id: "night",
      name: "Sea at night",
      value: "#082A3F",
      note: "Replaces Deep sea when the map is in night mode.",
      contrast: "On white 14.8:1, AAA text · on Ink 1.1:1",
      chip: { text: "Map overrides Deep sea", tone: "over" },
      inFlight: { id: "PMAP-4", label: "PMAP-4", title: "Night mode for the map", state: "Feeni is working on it" },
      path: "photon-map:map/theme/night.json",
      picked: true,
      draft: false,
    });
    expect(cardOf(brand(), display, null).value).toBe("Photon Sans · 700 · 32 and 24");
    expect(valueOf(button)).toBe("Primary · Secondary · Quiet");
    expect(ratingOf(3.2)).toBe("large text and marks only");
    expect(ratingOf(1.4)).toBe("decor only, never text");
    expect(contrastText("#0B3D5C", "#0B3D5C")).toBe("On white 11.4:1, AAA text");
    expect(inkOf(BRAND.items)).toBe("#10212B");
  });

  it("the overview: kicker, title, lead, six swatches at most, type and components, three facts, builders, in flight", () => {
    const o = overview(brand());
    expect([o.kicker, o.title, o.lead]).toEqual(["Photon · brand", "Photon", "Calm, plain and site first: the look of every Photon product."]);
    expect(o.logo?.id).toBe("logo");
    expect(o.palette.map((i) => i.title)).toEqual(["Deep sea", "Fjord", "Coral", "Ink"]);
    expect(o.type.map((i) => i.title)).toEqual(["Display"]);
    expect(o.components.map((i) => i.title)).toEqual(["Button"]);
    expect(o.facts).toEqual([
      { k: "In the library", v: "8 items in 5 sections" },
      { k: "Lives in", v: "photon-scan" },
      { k: "Kept by", v: "Feeni, after each merge" },
    ]);
    expect(o.usedBy).toEqual([
      { id: "photon-map", name: "Photon Map", line: "adds 2 · overrides 1" },
      { id: "photon-scan", name: "Photon Scan", line: "uses it as it is" },
    ]);
    const m = overview(map());
    expect([m.kicker, m.title, m.lead]).toEqual(["Map · builds on Photon", "Photon Map", "Map uses Photon's look and adds what it needs."]);
    expect(m.palette.map((i) => i.title)).toEqual(["Sea at night", "Harbour", "Fjord", "Coral", "Ink"]);
    expect(m.facts).toEqual([
      { k: "From Photon", v: "8 items" },
      { k: "Map adds", v: "2 items" },
      { k: "Map overrides", v: "1 item" },
    ]);
    expect(m.inFlight.map((f) => f.label)).toEqual(["PMAP-4"]);
    expect(commonHome([deep, fjord])).toBe("photon-scan:design/brand/");
  });

  it("Weemuu's own library is read only: no approve, no Read again or Start from; read and copy go to the brand", () => {
    const WEEMUU: BrandLibrary = { ...BRAND, brand: { id: "weemuu", name: "Weemuu", shared: "Calm and plain, with a face for each Weemuu" }, keeper: null, projects: [], asks: [], readOnly: true };
    const lib = fromBrand(WEEMUU);
    expect(lib).toMatchObject({ scope: "brand", id: "weemuu", readOnly: true, brandOf: null });
    expect(emptyOf(lib)).toBeNull();
    const draft = item({ title: "Mist", section: "colour", state: "progress", approvedAt: null, from: "brand", facts: [{ label: "Value", value: "#DCE5E9" }] });
    expect(panelOf(lib, draft).approve).toBe(false);
    expect(emptyOf(fromBrand({ ...WEEMUU, items: [] }))?.secondary).toEqual({ label: "See Weemuu's library", href: "/library.html?brand=weemuu" });
    expect(brand()).toMatchObject({ brandOf: "photon", readOnly: false });
    expect(map()).toMatchObject({ brandOf: "photon" });
    expect(fromProject({ ...MAP, project: { id: "hello", name: "Hello", brand: null } }).brandOf).toBeNull();
  });

  it("serves pictures by item id, and links an unknown value to its own ask from the library's asks", () => {
    expect(pictureHref({ id: "logo 1", picture: true })).toBe("/api/design-items/logo%201/picture");
    expect(pictureHref({ id: "x", picture: false })).toBeNull();
    const asks = [
      { id: "a1", title: "Which font is Display?", kind: "library_ask" },
      { id: "a2", title: "What colour is Ink on dark?", kind: "library_ask" },
    ];
    expect(libraryAsk(asks, { title: "Display" }, "Font")).toEqual(asks[0]);
    expect(libraryAsk(asks, { title: "Nothing" }, "Weight")).toBeNull();
    expect(libraryAsk([asks[1]!], { title: "Nothing" }, "Weight")).toEqual(asks[1]);
  });

  it("with no designer hired, the empty states offer to hire one, never a Feeni who isn't on the team", () => {
    const none = { keeper: null, designer: null };
    expect(emptyOf(fromBrand({ ...BRAND, ...none, items: [] }))).toEqual({
      title: "Photon has no design library yet.",
      body: "There's no designer on the team yet. Hire one on a trial to draft it from the repos:\nthe logo, colours, type, icons and components the code already uses, each with its file.\nEvery Photon project then builds on it.",
      ask: "Find a designer to draft a design library for Photon from the repos.",
      primary: "Hire a designer",
      primaryHref: "/hire.html",
      secondary: { label: "Start from Weemuu's library", action: "copy" },
    });
    const scanView = { ...MAP, ...none, project: { id: "photon-scan", name: "Photon Scan", brand: { id: "photon", name: "Photon" } }, items: BRAND.items };
    const scan = fromProject(scanView);
    expect(emptyOf(scan)).toMatchObject({ body: expect.stringMatching(/^It uses Photon's library as it is\. There's no designer on the team yet\. Hire one on a trial to draft one from the repo:\n/), primary: "Hire a designer", primaryHref: "/hire.html" });
    expect(JSON.stringify(emptyOf(scan))).not.toMatch(/Feeni/);
    expect(sectionEmpty(fromBrand({ ...BRAND, ...none }), "voice", false)).toBe("No voice rules yet. A designer can write them from the app's own words.");
    expect(changeAsk(fromBrand({ ...BRAND, ...none }), "colour")).toBe("Add colour to the Photon library: ");
    expect(panelOf(fromBrand({ ...BRAND, ...none }), deep).ask).toBe("Change Deep sea in the Photon library: ");
    // A designer on the team who doesn't keep this library yet: the one named.
    const tryi = { id: "a-tryi", name: "Tryi", role: "Designer" };
    expect(emptyOf(fromProject({ ...scanView, designer: tryi }))).toMatchObject({ primary: "Ask Tryi to draft it", ask: "Ask Tryi to draft a design library for Photon Scan from the repo." });
    expect(emptyOf(fromBrand({ ...BRAND, keeper: null, designer: tryi, items: [] }))?.primaryHref).toBeUndefined();
    expect(changeAsk(fromBrand({ ...BRAND, keeper: null, designer: tryi }), "colour")).toBe("Ask Tryi to add colour to the Photon library: ");
  });

  it("the empty states, with the Ask prefilled and the second way on", () => {
    expect(emptyOf(fromBrand({ ...BRAND, items: [] }))).toEqual({
      title: "Photon has no design library yet.",
      body: "Feeni can draft one from the repo: the logo, colours, type,\nicons and components the code already uses, each with its file.\nEvery Photon project then builds on it.",
      ask: "Ask Feeni to draft a design library for Photon from the repos.",
      primary: "Ask Feeni to draft it",
      secondary: { label: "Start from Weemuu's library", action: "copy" },
    });
    const scan = fromProject({ ...MAP, project: { id: "photon-scan", name: "Photon Scan", brand: { id: "photon", name: "Photon" } }, items: BRAND.items });
    expect(emptyOf(scan)).toMatchObject({ title: "Scan has no design library of its own yet.", body: expect.stringMatching(/^It uses Photon's library as it is\. Feeni can draft one from the repo:\n/), secondary: { label: "Open Photon's library", href: "/library.html?brand=photon" } });
    const fresh = fromProject({ ...MAP, project: { id: "hello", name: "Hello", brand: null }, items: [] });
    // A project with no main project has no brand to copy into: it points at Weemuu's library instead.
    expect(emptyOf(fresh)?.secondary).toEqual({ label: "See Weemuu's library", href: "/library.html?brand=weemuu" });
    expect(emptyOf(map())).toBeNull();
    expect(sectionEmpty(map(), "icons", true)).toBe("Map adds nothing here; it uses Photon's as it is.");
    expect(sectionEmpty(brand(), "icons", false)).toBe("No icons yet.");
  });
});

describe("one item's panel", () => {
  it("a colour: value with contrast, where it lives, the change in flight, Copy #hex first", () => {
    const p = panelOf(map(), night, { pictureHref: null });
    expect(p).toMatchObject({ name: "Sea at night", chip: { text: "Map overrides Deep sea" }, why: "Replaces Deep sea when the map is in night mode.", value: "#082A3F", contrast: "On white 14.8:1, AAA text · on Ink 1.1:1", path: "photon-map:map/theme/night.json", keeper: "Feeni", inFlight: { label: "PMAP-4" }, approve: false, draftNote: null });
    expect(p.actions).toEqual([{ label: "Copy #082A3F", primary: true, copy: "#082A3F" }]);
    expect(panelOf(brand(), fjord, { pictureHref: null }).ask).toBe("Ask Feeni to change Fjord in the Photon library: ");
  });

  it("the action row by kind: SVG for a logo, Copy the import for a component, Copy for type and voice", () => {
    expect(panelOf(brand(), logo, { pictureHref: "/api/projects/photon-map/items/logo/picture" }).actions).toEqual([{ label: "SVG", href: "/api/projects/photon-map/items/logo/picture", download: { name: "logo.svg" } }]);
    expect(panelOf(brand(), button, { pictureHref: null })).toMatchObject({ states: "default, hover, focus, disabled", actions: [{ label: "Copy the import", copy: "import { Button } from 'web/src/ui/Button'" }] });
    expect(panelOf(brand(), display, { pictureHref: null }).actions).toEqual([{ label: "Copy", copy: "Photon Sans · 700 · 32 and 24" }]);
    expect(panelOf(brand(), plain, { pictureHref: null }).actions).toEqual([{ label: "Copy", copy: "Say: Feeding stopped at Site 4 at 06:10. · Not: ANOMALY DETECTED at Site 4!" }]);
  });

  it("a draft can be approved (decision 1); one read from the repo is real and never needs it", () => {
    const draft = item({ title: "Mist", section: "colour", state: "progress", approvedAt: null, from: "project", facts: [{ label: "Value", value: "#DCE5E9" }] });
    expect(panelOf(map(), draft, { pictureHref: null })).toMatchObject({ approve: true, draftNote: "A draft. Approve it, and later work is checked against it." });
    expect(panelOf(brand(), { ...draft, from: "brand", waitingForYou: true }, { pictureHref: null })).toMatchObject({ approve: false, draftNote: "Waiting for your yes in Needs you." });
    const read = item({ title: "Ink", section: "colour", origin: "read", fromRepo: true, approvedAt: null, facts: [{ label: "Value", value: "#10212B" }] });
    expect(panelOf(map(), read, { pictureHref: null })).toMatchObject({ approve: false, draftNote: null });
  });
});

describe("Download all", () => {
  it("is named after the library and holds a JSON of every item", () => {
    const d = downloadAll(brand());
    expect(d.name).toBe("photon-design-library.zip");
    const j = JSON.parse(d.json) as { library: string; items: { name: string; hex?: string; path: string | null }[] };
    expect(j.library).toBe("Photon design library");
    expect(j.items[0]).toMatchObject({ name: "Logo", path: `${BR}logo.svg` });
    expect(j.items.find((i) => i.name === "Deep sea")?.hex).toBe("#0B3D5C");
    const taken = new Set<string>();
    expect([zipName(logo, taken, "svg"), zipName(logo, taken, "svg")]).toEqual(["logo/logo.svg", "logo/logo-2.svg"]);
  });

  it("zips files as they are, with the right CRC and a central directory", () => {
    expect(crc32(new TextEncoder().encode("The quick brown fox jumps over the lazy dog"))).toBe(0x414fa339);
    const z = zip([{ name: "a.txt", bytes: new TextEncoder().encode("hi") }]);
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(v.getUint16(z.length - 22 + 10, true)).toBe(1);
  });
});

describe("small readers", () => {
  it("reads hex, weight, voice and states from the preview first, then the facts", () => {
    expect(hexOf(item({ title: "x", preview: { kind: "swatch", hex: "#abc" } }))).toBe("#AABBCC");
    expect(weightOf(item({ title: "x", facts: [{ label: "Weight", value: "400, 600, 700" }] }))).toBe("700");
    expect(weightOf(item({ title: "x", preview: { kind: "type", weight: 600 } }))).toBe("600");
    expect(voiceOf(item({ title: "x", preview: { kind: "voice", say: "Yes", not: "No!" } }))).toEqual({ say: "Yes", not: "No!" });
    expect(statesOf(item({ title: "x", preview: { kind: "states", states: ["on", "off"] } }))).toEqual(["on", "off"]);
    expect(themeOf(brand())).toEqual({ primary: "#0B3D5C", accent: "#1F6E8C", ink: "#10212B", danger: "#B8430A" });
    expect(isInternal("/n.html?PC-1#design")).toBe(true);
    expect(isInternal("https://evil.example/x.html")).toBe(false);
  });

  it("comments: what happened, and what can still be done", () => {
    expect(commentDoneLine({ told: ["Feeni", "Duuni"], proposed: "Duuni" })).toBe("Sent to Feeni and Duuni in chat · Asked Duuni to make it a task.");
    expect(commentActions({ sendBack: { taskName: "PMAP-4", title: "x" }, lead: { id: "l", name: "Duuni" } }, { done: { sentBack: "q1" } })).toEqual([{ action: "task", label: "Make it a task for Duuni" }]);
  });
});

describe("a library's asks are about its project", () => {
  it("a project's own; a main project's only one; none of several", async () => {
    const { libraryProject } = await import("./library-view.ts");
    const p = (id: string) => ({ id, name: id, adds: 0, overrides: [] });
    expect(libraryProject({ project: { id: "h", name: "Oldbox" }, projects: [] })).toEqual({ id: "h", name: "Oldbox" });
    expect(libraryProject({ project: null, projects: [p("oldbox")] })).toEqual({ id: "oldbox", name: "oldbox" });
    expect(libraryProject({ project: null, projects: [p("a"), p("b")] })).toBeNull();
  });
});
