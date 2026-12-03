// Live-shaped crew-server answers for the design library (docs/plans/design-library.md, step 6):
// Photon's brand library with real items, Map building on it with overrides and a change in
// flight, Scan with nothing of its own, a fresh project read from its repo, a brand with no
// library yet, and Weemuu's own library from the template, read only. Shapes are the server's
// (lean/made-of.ts ViewItem, ViewDetail; lean/library.ts BrandLibrary); pictures by item id.
import { templateItems } from "@workforce/shared/template-library";
import { shellBody } from "./shell-fixtures.ts";

export const feeni = { id: "des1", name: "Feeni", role: "Designer" };
export const TEAM = { members: [{ id: "lead", name: "Duuni", role: "Tech Lead", status: "working" }, { ...feeni, status: "working" }] };

let n = 0;
/** A stable uuid per name, so #item= links and picture routes work as they do live. */
const uuids = new Map<string, string>();
export const uuid = (name: string): string => {
  if (!uuids.has(name)) uuids.set(name, `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
  return uuids.get(name)!;
};
const at = (k: number) => new Date(Date.parse("2026-11-20T10:00:00Z") + k * 1000).toISOString();
let made = 0;
type Fact = { label: string; value: string };
type Item = ReturnType<typeof item>;
function item(o: { key: string; title: string; section: string; facts?: Fact[]; about?: string | null; from?: "brand" | "project"; projectId?: string | null; preview?: Record<string, unknown> | null; picture?: boolean; tasks?: { id: string; title: string | null }[]; overrides?: string | null; origin?: string; state?: string; kind?: string }) {
  return {
    id: uuid(o.key),
    state: o.state ?? "real",
    kind: o.kind ?? `${o.section}-${o.key}`.slice(0, 40),
    title: o.title,
    about: o.about ?? null,
    from: o.from ?? "brand",
    by: o.origin === "read" || o.origin === "template" ? null : feeni,
    createdAt: at(++made),
    updatedAt: at(made),
    approvedAt: o.state === "progress" || o.origin === "read" || o.origin === "template" ? null : at(made),
    url: null,
    tasks: o.tasks ?? [],
    replaces: null,
    replacedBy: null,
    waitingForYou: false,
    facts: o.facts ?? [],
    versions: [],
    fromRepo: o.origin === "read" || o.origin === "template",
    picture: o.picture ?? false,
    pasted: false,
    section: o.section,
    overrides: o.overrides ?? null,
    unknown: [],
    links: [],
    design: null,
    projectId: o.from === "project" ? (o.projectId ?? null) : null,
    preview: o.preview ?? null,
    origin: o.origin ?? "keeper",
  };
}

// ---- Photon, the brand ------------------------------------------------------------------------

const BR = "photon-scan:design/brand/";
const IC: Record<string, string> = {
  site: "M4 20h16M6 20V10l6-5 6 5v10M10 20v-5h4v5",
  sonar: "M11 12.5a1 1 0 1 0 2 0 1 1 0 1 0-2 0M8.5 9a5 5 0 0 0 0 7M15.5 9a5 5 0 0 1 0 7M5.5 6a9 9 0 0 0 0 13M18.5 6a9 9 0 0 1 0 13",
  fish: "M3 12c3-4 8-5 12-3l4-3v12l-4-3c-4 2-9 1-12-3zM14.5 11h.01",
  clip: "M6 3h8l4 4v14H6zM9.5 12v4M12 10v8M14.5 13v2",
  upload: "M12 16V4M7 9l5-5 5 5M5 20h14",
  alert: "M12 3l9.5 17h-19zM12 10v4M12 17v.5",
  calm: "M3 14c3-3 6-3 9 0s6 3 9 0M3 9c3-3 6-3 9 0s6 3 9 0",
  map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1",
  vessel: "M3 15h18l-3 5H6zM6 15V9h9l3 6M10 9V5h3",
  harbour: "M12 6v14M8 9h8M5 13a7 7 0 0 0 14 0M10.5 4.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0",
  layers: "M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 17.5l10 5 10-5",
};
/** The SVG the picture route serves for an icon or a logo read from the repo. */
export const PICTURES = new Map<string, { type: string; body: string }>();
const svgIcon = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#10212B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const icon = (key: string, title: string, dir: string, from: "brand" | "project" = "brand", projectId: string | null = null) => {
  const it = item({ key: `icon-${dir}-${key}`, title, section: "icons", from, projectId, picture: true, preview: { kind: "icon", picture: true }, facts: [{ label: "Value", value: "24 px" }, { label: "File", value: `${dir.split(":")[1]}${key}.svg` }, { label: "Lives in", value: `${dir}${key}.svg` }] });
  PICTURES.set(it.id, { type: "image/svg+xml", body: svgIcon(IC[key]!) });
  return it;
};
const logoSvg = (fg: string, bg: string | null, word: boolean) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${word ? 220 : 64}" height="64" viewBox="0 0 ${word ? 220 : 64} 64">${bg ? `<rect width="100%" height="100%" rx="12" fill="${bg}"/>` : ""}<g fill="none" stroke="${fg}" stroke-width="4" stroke-linecap="round"><circle cx="32" cy="32" r="6"/><path d="M22 22a14 14 0 0 0 0 20M42 22a14 14 0 0 1 0 20M14 14a26 26 0 0 0 0 36M50 14a26 26 0 0 1 0 36"/></g>${word ? `<text x="70" y="44" font-family="Atkinson Hyperlegible Next, sans-serif" font-size="34" font-weight="700" fill="${fg}">photon</text>` : ""}</svg>`;
const logo = (key: string, title: string, kind: string, file: string, svg: string, about: string, value = "SVG") => {
  const it = item({ key, title, section: "logo", picture: true, about, preview: { kind, picture: true }, facts: [{ label: "Value", value }, { label: "File", value: file }, { label: "Lives in", value: `photon-scan:${file}` }] });
  PICTURES.set(it.id, { type: "image/svg+xml", body: svg });
  return it;
};
const swatch = (key: string, title: string, hex: string, about: string, o: Partial<Parameters<typeof item>[0]> = {}) => item({ key, title, section: "colour", about, preview: { kind: "swatch", hex }, facts: [{ label: "Value", value: hex }, { label: "Lives in", value: `${BR}colours.json` }], ...o });

export const BRAND_ITEMS = [
  logo("logo", "Logo", "logo", "design/brand/logo.svg", logoSvg("#0B3D5C", null, true), "On white and Foam. Clear space: the height of the mark."),
  logo("logo-rev", "Logo, reversed", "logo-reversed", "design/brand/logo-reversed.svg", logoSvg("#FFFFFF", null, true), "White on Deep sea, nowhere else."),
  logo("mark", "Mark", "mark", "design/brand/mark.svg", logoSvg("#0B3D5C", null, false), "App icon and small places, 16 px and up."),
  logo("favicon", "Favicon", "favicon", "web/public/favicon.svg", logoSvg("#0B3D5C", "#EAF3F6", false), "Made from the mark.", "32 × 32"),
  swatch("deep", "Deep sea", "#0B3D5C", "Headers and primary buttons."),
  swatch("fjord", "Fjord", "#1F6E8C", "Links, focus and selected rows."),
  swatch("kelp", "Kelp", "#2E6B4F", "Calm: all is well at a site."),
  swatch("coral", "Coral", "#E8735A", "Accent and charts. Never for text."),
  swatch("foam", "Foam", "#EAF3F6", "Surfaces and panels."),
  swatch("ink", "Ink", "#10212B", "Text."),
  item({ key: "display", title: "Display", section: "type", preview: { kind: "type", font: "Atkinson Hyperlegible Next", sample: "Site 4 is calm this morning", size: 30, weight: 700 }, facts: [{ label: "Value", value: "Photon Sans · 700 · 32 and 24" }, { label: "Font", value: "Photon Sans" }, { label: "Weight", value: "700" }, { label: "Lives in", value: `${BR}type.css` }] }),
  item({ key: "text", title: "Text", section: "type", preview: { kind: "type", font: "Atkinson Hyperlegible Next", sample: "Feeding stopped at 06:10 and started again at 06:24.", size: 15 }, facts: [{ label: "Value", value: "Photon Sans · 400 · 15 and 13" }, { label: "Lives in", value: `${BR}type.css` }] }),
  item({ key: "nums", title: "Numbers", section: "type", preview: { kind: "type", mono: true, sample: "06:10  8.4 °C  pen 2", size: 15 }, facts: [{ label: "Value", value: "Photon Mono · tabular" }, { label: "Lives in", value: `${BR}type.css` }] }),
  ...(["site", "sonar", "fish", "clip", "upload", "alert", "calm", "map", "search", "settings"] as const).map((k) => icon(k, { site: "Site", sonar: "Listening", fish: "Fish", clip: "Clip", upload: "Upload", alert: "Alert", calm: "Calm", map: "Map", search: "Search", settings: "Settings" }[k], "photon-scan:design/icons/")),
  item({ key: "plain", title: "Plain and calm", section: "voice", about: "Say what happened at the site, then what to do. The colour carries the alarm, not the words.", preview: { kind: "voice", say: "Feeding stopped at Site 4 at 06:10.", not: "ANOMALY DETECTED at Site 4!" }, facts: [{ label: "Value", value: "tone" }, { label: "Lives in", value: `${BR}voice.md` }] }),
  item({ key: "sitefirst", title: "Site first", section: "voice", about: "Name the site and the pen before the sensor.", preview: { kind: "voice", say: "Site 4 · pen 2: three clips to listen to.", not: "Three clips from the sensor need review." }, facts: [{ label: "Value", value: "order" }, { label: "Lives in", value: `${BR}voice.md` }] }),
  item({ key: "units", title: "Units and a time", section: "voice", about: "Every number carries its unit and when it was measured.", preview: { kind: "voice", say: "Water 8.4 °C at 06:00.", not: "Temp: 8.4" }, facts: [{ label: "Value", value: "numbers" }, { label: "Lives in", value: `${BR}voice.md` }] }),
  item({ key: "button", title: "Button", section: "components", preview: { kind: "button" }, facts: [{ label: "Value", value: "Primary · Secondary · Quiet" }, { label: "States", value: "default, hover, focus, disabled" }, { label: "Import", value: "import { Button } from 'web/src/ui/Button'" }, { label: "Lives in", value: "photon-scan:web/src/ui/Button.tsx" }] }),
  item({ key: "input", title: "Input", section: "components", preview: { kind: "input" }, facts: [{ label: "Value", value: "Text field" }, { label: "States", value: "empty, filled, error, disabled" }, { label: "Lives in", value: "photon-scan:web/src/ui/Input.tsx" }] }),
  item({ key: "card", title: "Card", section: "components", preview: { kind: "card" }, facts: [{ label: "Value", value: "Site card" }, { label: "States", value: "default, selected" }, { label: "Lives in", value: "photon-scan:web/src/ui/Card.tsx" }] }),
  item({ key: "pin", title: "Map pin", section: "components", facts: [{ label: "Value", value: "Site on a map" }, { label: "States", value: "site, selected, alert" }, { label: "Lives in", value: "photon-scan:web/src/ui/MapPin.tsx" }] }),
  item({ key: "chip", title: "Status chip", section: "components", preview: { kind: "chip", states: ["calm", "watch", "alert"] }, facts: [{ label: "Value", value: "Calm · Watch · Alert" }, { label: "States", value: "calm, watch, alert" }, { label: "Lives in", value: "photon-scan:web/src/ui/StatusChip.tsx" }] }),
];
const B = (key: string) => BRAND_ITEMS.find((i) => i.id === uuid(key))!;

// ---- Map: builds on Photon, adds and overrides ---------------------------------------------------

const M = "photon-map";
export const MAP_ITEMS = [
  swatch("night", "Sea at night", "#082A3F", "Replaces Deep sea when the map is in night mode.", { from: "project", projectId: M, overrides: uuid("deep"), tasks: [{ id: "PMAP-4", title: "Night mode for the map" }], facts: [{ label: "Value", value: "#082A3F" }, { label: "Lives in", value: "photon-map:map/theme/night.json" }] }),
  item({ key: "track", title: "Vessel track", section: "colour", from: "project", projectId: M, about: "Fades over 24 hours so harbours stay readable (PMAP-3).", preview: { kind: "ramp", hex: "#E8735A" }, facts: [{ label: "Value", value: "Coral, 100 → 10 %" }, { label: "Lives in", value: "photon-map:map/layers/tracks.ts" }] }),
  swatch("harbour", "Harbour", "#6B4E16", "Harbour labels and pins.", { from: "project", projectId: M, facts: [{ label: "Value", value: "#6B4E16" }, { label: "Lives in", value: "photon-map:map/theme/colours.json" }] }),
  swatch("land", "Land", "#F2F0EA", "Base map land.", { from: "project", projectId: M, facts: [{ label: "Value", value: "#F2F0EA" }, { label: "Lives in", value: "photon-map:map/theme/colours.json" }] }),
  item({ key: "labels", title: "Map labels", section: "type", from: "project", projectId: M, preview: { kind: "type", font: "Atkinson Hyperlegible Next", sample: "Havn · Harbour", size: 14, weight: 600 }, facts: [{ label: "Value", value: "Photon Sans · 600 · 13 · Foam halo 2 px" }, { label: "Lives in", value: "photon-map:map/theme/labels.json" }] }),
  icon("vessel", "Vessel", "photon-map:map/icons/", "project", M),
  icon("harbour", "Harbour", "photon-map:map/icons/", "project", M),
  icon("layers", "Layers", "photon-map:map/icons/", "project", M),
  item({ key: "norsk", title: "Norwegian first", section: "voice", from: "project", projectId: M, about: "Place names and map labels in Norwegian first, English second.", preview: { kind: "voice", say: "Havn · Harbour", not: "Harbour (Havn)" }, facts: [{ label: "Value", value: "labels" }, { label: "Lives in", value: "photon-map:map/theme/labels.json" }] }),
  item({ key: "pin-map", title: "Map pin", section: "components", from: "project", projectId: M, overrides: uuid("pin"), about: "Adds a cluster state for zoomed-out views.", facts: [{ label: "Value", value: "Site on a map, with clusters" }, { label: "States", value: "site, selected, alert, cluster" }, { label: "Lives in", value: "photon-map:map/ui/MapPin.tsx" }] }),
  item({ key: "vesselm", title: "Vessel marker", section: "components", from: "project", projectId: M, facts: [{ label: "Value", value: "AIS position" }, { label: "States", value: "moving, still, stale, selected" }, { label: "Lives in", value: "photon-map:map/ui/VesselMarker.tsx" }] }),
  item({ key: "layer", title: "Layer toggle", section: "components", from: "project", projectId: M, state: "progress", facts: [{ label: "Value", value: "Map layers" }, { label: "States", value: "on, off, loading" }, { label: "Lives in", value: "photon-map:map/ui/LayerToggle.tsx" }] }),
  item({ key: "s-map", title: "Map", section: "screens", from: "project", projectId: M, facts: [{ label: "Value", value: "map.photon.example" }, { label: "Lives in", value: "photon-map:map/pages/Map.tsx" }] }),
  item({ key: "s-vessel", title: "Vessel panel", section: "screens", from: "project", projectId: M, facts: [{ label: "Value", value: "one vessel, last 24 h" }, { label: "Lives in", value: "photon-map:map/pages/VesselPanel.tsx" }] }),
  item({ key: "s-site", title: "Site panel", section: "screens", from: "project", projectId: M, facts: [{ label: "Value", value: "one site on the map" }, { label: "Lives in", value: "photon-map:map/pages/SitePanel.tsx" }] }),
];

const synced = (after: string | null) => ({ at: new Date(Date.now() - 26 * 3_600_000).toISOString(), after });

export const PHOTON = {
  brand: { id: "photon", name: "Photon", shared: "Calm, plain and site first" },
  keeper: feeni,
  checkedAt: synced(null).at,
  refreshing: false,
  draftFrom: M,
  pictureProject: null,
  items: BRAND_ITEMS,
  projects: [
    { id: M, name: "Photon Map", adds: 13, overrides: [{ itemId: uuid("deep"), by: uuid("night"), title: "Sea at night" }, { itemId: uuid("pin"), by: uuid("pin-map"), title: "Map pin" }] },
    { id: "photon-scan", name: "Photon Scan", adds: 0, overrides: [] },
  ],
  synced: synced("PR #41"),
  asks: [{ id: "00000000-0000-4000-8000-00000000a5c1", title: "Which font is Display?", kind: "library_ask" }],
  readOnly: false,
};

const view = (id: string, name: string, brand: { id: string; name: string } | null, items: unknown[], s = synced("PR #12")) => ({
  project: { id, name, brand },
  kind: "designs",
  keeper: feeni,
  checkedAt: s?.at ?? null,
  refreshing: false,
  otherViews: ["architecture"],
  items,
  differs: [],
  sources: { files: [], partial: false },
  synced: s,
});
export const MAP_VIEW = view(M, "Photon Map", { id: "photon", name: "Photon" }, [...BRAND_ITEMS, ...MAP_ITEMS]);
export const SCAN_VIEW = view("photon-scan", "Photon Scan", { id: "photon", name: "Photon" }, BRAND_ITEMS);

// ---- a fresh project, right after onboarding read its repo ------------------------------------------

const H = "hello";
const read = (key: string, o: Omit<Parameters<typeof item>[0], "key">) => item({ key: `read-${key}`, from: "project", projectId: H, origin: "read", ...o });
export const FRESH_ITEMS = [
  (() => {
    const it = read("logo", { title: "Logo", section: "logo", picture: true, preview: { kind: "logo", picture: true }, facts: [{ label: "Value", value: "SVG" }, { label: "File", value: "web/public/logo.svg" }, { label: "Lives in", value: "hello-world:web/public/logo.svg" }] });
    PICTURES.set(it.id, { type: "image/svg+xml", body: logoSvg("#3B2A8C", null, false) });
    return it;
  })(),
  read("ink", { title: "Ink", section: "colour", preview: { kind: "swatch", hex: "#1B1530" }, facts: [{ label: "Value", value: "#1B1530" }, { label: "Token", value: "--ink" }, { label: "Lives in", value: "hello-world:web/src/theme.css:3" }] }),
  read("violet", { title: "Violet", section: "colour", preview: { kind: "swatch", hex: "#3B2A8C" }, facts: [{ label: "Value", value: "#3B2A8C" }, { label: "Token", value: "--violet" }, { label: "Lives in", value: "hello-world:web/src/theme.css:4" }] }),
  read("sky", { title: "Sky", section: "colour", preview: { kind: "swatch", hex: "#E6F0FF" }, facts: [{ label: "Value", value: "#E6F0FF" }, { label: "Token", value: "--sky" }, { label: "Lives in", value: "hello-world:web/src/theme.css:5" }] }),
  read("coral", { title: "Coral", section: "colour", preview: { kind: "swatch", hex: "#F0605D" }, facts: [{ label: "Value", value: "#F0605D" }, { label: "Token", value: "--coral" }, { label: "Lives in", value: "hello-world:web/src/theme.css:6" }] }),
  read("inter", { title: "Inter", section: "type", preview: { kind: "type", font: "Inter", weight: 700 }, facts: [{ label: "Font", value: "Inter" }, { label: "Weight", value: "400, 700" }, { label: "Role", value: "Web font" }, { label: "Lives in", value: "hello-world:web/index.html:9" }] }),
  read("button", { title: "Button", section: "components", preview: { kind: "states" }, facts: [{ label: "Import", value: 'import { Button } from "web/src/components/Button"' }, { label: "Lives in", value: "hello-world:web/src/components/Button.tsx" }] }),
  read("modal", { title: "Modal", section: "components", preview: { kind: "states" }, facts: [{ label: "Import", value: 'import { Modal } from "web/src/components/Modal"' }, { label: "Lives in", value: "hello-world:web/src/components/Modal.tsx" }] }),
];
export const FRESH_VIEW = view(H, "Hello world", null, FRESH_ITEMS, { at: new Date(Date.now() - 4 * 60_000).toISOString(), after: null });
export const EMPTY_FRESH_VIEW = view(H, "Hello world", null, [], null as never);

// ---- a static site read from its repo (spaces/fixtures/ember-grill): CSS in its pages' <style>,
// Google Fonts, no logo file, so its header's name is the wordmark ---------------------------------

const E = "ember";
const ember = (key: string, o: Omit<Parameters<typeof item>[0], "key">) => item({ key: `ember-${key}`, from: "project", projectId: E, origin: "read", ...o });
const FRAUNCES = "Fraunces:ital,opsz,wght@0,9..144,300;0,9..144,400;1,9..144,300";
const emberSwatch = (key: string, title: string, hex: string, used: string, more: Record<string, unknown> = {}) =>
  ember(key, { title, section: "colour", preview: { kind: "swatch", hex, ...more }, facts: [{ label: "Value", value: typeof more.alpha === "number" ? `${hex} at ${Math.round((more.alpha as number) * 100)} %` : hex }, { label: "Token", value: `--${key}` }, { label: "Used", value: used }, { label: "Lives in", value: "ember-grill:index.html:12" }] });
export const EMBER_ITEMS = [
  ember("wordmark", { title: "Wordmark", section: "logo", preview: { kind: "logo", wordmark: true, word: "Ember Grill", font: "Fraunces", color: "#ECEAE4", background: "#0A0A0B", tracking: "0.3em", weight: 300, google: FRAUNCES }, facts: [{ label: "Text", value: "Ember Grill" }, { label: "Font", value: "Fraunces" }, { label: "Colour", value: "#ECEAE4 (Bone)" }, { label: "Letter-spacing", value: "0.3em" }, { label: "Weight", value: "300" }, { label: "Lives in", value: "ember-grill:index.html:33" }] }),
  emberSwatch("bone", "Bone", "#ECEAE4", "5 times"),
  emberSwatch("brass", "Brass", "#BFA06A", "3 times"),
  emberSwatch("hairline", "Hairline", "#ECEAE4", "3 times", { alpha: 0.1, on: "#0A0A0B" }),
  emberSwatch("coal", "Coal", "#0A0A0B", "2 times"),
  ember("fraunces", { title: "Fraunces", section: "type", preview: { kind: "type", font: "Fraunces", weight: 300, size: 30, role: "Headings", google: FRAUNCES }, facts: [{ label: "Font", value: "Fraunces" }, { label: "Role", value: "Headings" }, { label: "Weight", value: "300, 400" }, { label: "Style", value: "Roman and italic" }, { label: "Source", value: "Google Fonts" }, { label: "Used", value: "in 7 rules" }, { label: "Lives in", value: "ember-grill:index.html:9" }] }),
  ember("zen", { title: "Zen Kaku Gothic New", section: "type", preview: { kind: "type", font: "Zen Kaku Gothic New", weight: 300, role: "Body text", google: "Zen Kaku Gothic New:wght@300;400;500;700" }, facts: [{ label: "Font", value: "Zen Kaku Gothic New" }, { label: "Role", value: "Body text" }, { label: "Weight", value: "300, 400, 500, 700" }, { label: "Source", value: "Google Fonts" }, { label: "Used", value: "in 2 rules" }, { label: "Lives in", value: "ember-grill:index.html:9" }] }),
];
export const EMBER_VIEW = view(E, "Ember Grill", null, EMBER_ITEMS, { at: new Date(Date.now() - 4 * 60_000).toISOString(), after: null });

// ---- earnest.io: a brand with no library yet -------------------------------------------------------

export const EARNESTIO = { ...PHOTON, brand: { id: "earnestio", name: "earnest.io", shared: null }, items: [], projects: [{ id: "earnestio-web", name: "earnest.io web", adds: 0, overrides: [] }], synced: null, draftFrom: null, pictureProject: null, asks: [] };

// ---- Weemuu's own library, served from code (read only), as lean/library.ts weemuuLibrary ---------

export const WEEMUU_ITEMS = templateItems().map((t) => ({ ...item({ key: `template-${t.slot}`, kind: t.slot, title: t.title, section: t.section, about: t.note || null, facts: t.facts, preview: t.preview, origin: "template" }), id: `weemuu-${t.slot}` }));
export const WEEMUU = {
  brand: { id: "weemuu", name: "Weemuu", shared: "Calm and plain, with a face for each Weemuu" },
  keeper: null,
  checkedAt: null,
  refreshing: false,
  draftFrom: null,
  pictureProject: null,
  items: WEEMUU_ITEMS,
  projects: [],
  synced: null,
  designer: null,
  asks: [],
  readOnly: true,
};

// ---- Weemuu's example project (crew-server lean/example.ts): its Design library is Weemuu's own ---
export const EXAMPLE_BRAND = { id: "11111111-2222-4333-8444-555555555555", name: "Weemuu" };
export const EXAMPLE_VIEW = {
  ...view("wee-example", "Weemuu", EXAMPLE_BRAND, []),
  synced: null,
  keeper: null,
  checkedAt: null,
  otherViews: [],
  access: "off",
  designer: null,
  home: { ...WEEMUU, brand: { ...EXAMPLE_BRAND, shared: WEEMUU.brand.shared } },
};

const card = (id: string, name: string, brandId: string | null) => ({ id, name, about: null, brandId, paperclipProjectId: null, repoDir: null, team: [feeni], views: [{ kind: "designs", keeper: feeni, counts: { real: 1, progress: 0, retired: 0 }, summary: "", differs: 0, waiting: 0, checkedAt: null, refreshing: false }], now: null });
/** The sidebar's projects: each brand group ends in its Design library row. */
export const PROJECTS = {
  brands: [
    { id: "photon", name: "Photon", shared: PHOTON.brand.shared, projects: [card("photon-scan", "Photon Scan", "photon"), card(M, "Photon Map", "photon")] },
    { id: "earnestio", name: "earnest.io", shared: null, projects: [card("earnestio-web", "earnest.io web", "earnestio")] },
  ],
  projects: [card(H, "Hello world", null)],
};

export type Reply = { status: number; body: unknown; type?: string };
/** Every library answer by path, plus the pictures. */
export function replies(extra: Record<string, Reply> = {}): Record<string, Reply> {
  const out: Record<string, Reply> = {
    "/api/brands/photon/library": { status: 200, body: PHOTON },
    "/api/brands/earnestio/library": { status: 200, body: EARNESTIO },
    "/api/brands/weemuu/library": { status: 200, body: WEEMUU },
    "/api/brands/nope/library": { status: 404, body: { error: "not_found" } },
    // GET /api/projects/:id/made-of?view=designs (the fakes answer by path: these pages ask designs only).
    "/api/projects/photon-map/made-of": { status: 200, body: MAP_VIEW },
    "/api/projects/photon-scan/made-of": { status: 200, body: SCAN_VIEW },
    "/api/projects/hello/made-of": { status: 200, body: FRESH_VIEW },
    "/api/projects/ember/made-of": { status: 200, body: EMBER_VIEW },
    "/api/projects/wee-example/made-of": { status: 200, body: EXAMPLE_VIEW },
    "/api/team": { status: 200, body: TEAM },
    "/api/projects": { status: 200, body: PROJECTS },
    "/api/shell": { status: 200, body: shellBody({ projects: PROJECTS, team: TEAM }) },
    ...extra,
  };
  for (const it of [...BRAND_ITEMS, ...MAP_ITEMS, ...FRESH_ITEMS]) {
    const pic = PICTURES.get(it.id);
    if (!pic) continue;
    out[`/api/design-items/${it.id}/picture`] = { status: 200, body: pic.body, type: pic.type };
  }
  return out;
}
export const brandItem = B;
export type LibFixtureItem = Item;
