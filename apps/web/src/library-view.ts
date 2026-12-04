// The design library (docs/plans/design-library.md, section 1: the prototype's upper-left artboard):
// a brand's library, and a project's, which shows its brand's items plus what it adds or overrides.
// The words, the order and every decision on the page, pure so it is unit-tested; library-page.ts
// puts it on the page with textContent only. Everything agent-written or read from a repo is data
// to show, never markup.
import { contrastRatio, palette } from "@workforce/ui";
import { dayText, safeUrl, type DesignItem, type Person, type ViewDetail } from "./projects-view.ts";

export type Section = "rules" | "logo" | "creatures" | "sound" | "colour" | "type" | "space" | "icons" | "voice" | "components" | "screens";
export type LibTab = "overview" | Section;
/** Every section in the library's order. Creatures and Sound are Weemuu's own; Screens a project's; Rules first (the owner's Never rules). */
export const SECTIONS: Section[] = ["rules", "logo", "creatures", "sound", "colour", "type", "space", "icons", "voice", "components", "screens"];
export const SECTION_NAMES: Record<LibTab, string> = { overview: "Overview", rules: "Rules", logo: "Logo", creatures: "Weemuus", sound: "Sound", colour: "Colour", type: "Type", space: "Space and motion", icons: "Icons", voice: "Voice", components: "Components", screens: "Screens" };
/** How many cards a row holds in each section, on a wide screen (the artboard's grid). */
export const COLUMNS: Record<Section, number> = { rules: 2, space: 2, logo: 2, creatures: 3, sound: 2, colour: 3, type: 1, icons: 6, voice: 2, components: 1, screens: 3 };

/** How an item is drawn: a kind and a few safe parameters (migration 085), never markup. */
export type Preview = { kind: string } & Record<string, unknown>;

export interface LibItem extends DesignItem {
  section?: Section | null;
  overrides?: string | null;
  unknown?: string[];
  preview?: Preview | null;
  origin?: "read" | "template" | "keeper" | "owner" | null;
}

export type Synced = { at: string; after: string | null };

/** A waiting ask of this library in Needs you (so the page needn't read the whole queue). */
export interface LibraryAsk {
  id: string;
  title: string;
  kind: string;
}

/** GET /api/brands/<id>/library. */
export interface BrandLibrary {
  brand: { id: string; name: string; shared: string | null };
  keeper: Person | null;
  checkedAt: string | null;
  refreshing: boolean;
  draftFrom: string | null;
  /** Pictures are served by item id now: always null. */
  pictureProject: null;
  items: LibItem[];
  projects: { id: string; name: string; adds: number; overrides: { itemId: string; by: string; title: string }[] }[];
  synced?: Synced | null;
  /** The company's live designer, or null when none is hired. */
  designer?: Person | null;
  asks: LibraryAsk[];
  /** Weemuu's own library, served from code: nothing in it changes. */
  readOnly: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isAsk = (v: unknown): v is LibraryAsk => isObj(v) && typeof v.id === "string" && typeof v.title === "string" && typeof v.kind === "string";
export function isBrandLibrary(v: unknown): v is BrandLibrary {
  return (
    isObj(v) &&
    isObj(v.brand) &&
    typeof v.brand.id === "string" &&
    typeof v.brand.name === "string" &&
    Array.isArray(v.items) &&
    Array.isArray(v.projects) &&
    (v.synced === undefined || v.synced === null || isObj(v.synced)) &&
    Array.isArray(v.asks) &&
    v.asks.every(isAsk) &&
    typeof v.readOnly === "boolean"
  );
}

/** Everything the page needs, from either a brand's library or a project's designs view. */
export interface Library {
  scope: "brand" | "project";
  /** The brand's id, or the project's: the zip's name. */
  id: string;
  /** The brand's name, or the project's. */
  name: string;
  /** The brand a project builds on, or null. */
  brand: { id: string; name: string } | null;
  /** The project, on a project's library. */
  project: { id: string; name: string } | null;
  keeper: Person | null;
  refreshing: boolean;
  /** What the brand shares, in the owner's words. */
  tagline: string | null;
  items: LibItem[];
  /** The projects that build on a brand's library. */
  projects: BrandLibrary["projects"];
  /** The brand whose library Read the repo again and Start from Weemuu's library change; null for none (a project with no brand). */
  brandOf: string | null;
  /** Weemuu's own library: no Make real, Start from or Read again, no comments. */
  readOnly: boolean;
  /** This library's waiting asks in Needs you. */
  asks: LibraryAsk[];
  synced: Synced | null;
  /** The company's live designer, who drafts a library when it has no keeper; null when none is hired. */
  designer: Person | null;
}

export function fromBrand(b: BrandLibrary): Library {
  return { scope: "brand", id: b.brand.id, name: b.brand.name, brand: { id: b.brand.id, name: b.brand.name }, project: null, keeper: b.keeper, refreshing: b.refreshing, tagline: b.brand.shared, items: b.items, projects: b.projects, brandOf: b.readOnly ? null : b.brand.id, readOnly: b.readOnly, asks: b.asks, synced: b.synced ?? null, designer: b.designer ?? null };
}

/** A project's designs view (GET /api/projects/:id/made-of?view=designs): its brand's items and its own. */
/** A project's designs view; Weemuu's example project, under Weemuu's own brand, shows that library (`home`). */
export function fromProject(d: ViewDetail & { synced?: Synced | null }): Library {
  if (isBrandLibrary(d.home)) return fromBrand(d.home);
  return { scope: "project", id: d.project.id, name: d.project.name, brand: d.project.brand, project: { id: d.project.id, name: d.project.name }, keeper: d.keeper, refreshing: d.refreshing, tagline: null, items: d.items as LibItem[], projects: [], brandOf: d.project.brand?.id ?? null, readOnly: false, asks: [], synced: d.synced ?? null, designer: d.designer ?? null };
}

/** An item's picture, by its id alone; null when it has none. */
export const pictureHref = (i: Pick<LibItem, "id" | "picture">): string | null => (i.picture ? `/api/design-items/${encodeURIComponent(i.id)}/picture` : null);

/** The waiting ask an unknown value of an item links to: the one that names the value, else the one that names the item, else the library's only one. */
export function libraryAsk(asks: LibraryAsk[], item: Pick<LibItem, "title">, label: string): LibraryAsk | null {
  const byValue = asks.filter((a) => a.title.includes(label));
  if (byValue.length) return byValue[0]!;
  const byItem = asks.filter((a) => a.title.includes(item.title));
  if (byItem.length === 1) return byItem[0]!;
  return asks.length === 1 ? asks[0]! : null;
}

/** Who drafts and changes the library: its keeper, else the designer on the team, else no one yet. */
export const drafter = (lib: Library): string | null => lib.keeper?.name ?? lib.designer?.name ?? null;
/** Where to hire a designer, on a trial, when the team has none. */
export const HIRE_HREF = "/hire.html";

/** The composer's words for "Ask for a change" in a section: to the drafter, or plain when there is none. */
export function changeAsk(lib: Library, tab: Section): string {
  const what = `${SECTION_NAMES[tab].toLowerCase()} to the ${lib.scope === "project" ? projectMark(lib) : lib.name} library: `;
  const who = drafter(lib);
  return who ? `Ask ${who} to add ${what}` : `Add ${what}`;
}

const KIND_SECTION: Record<string, Section> = {
  logo: "logo",
  mark: "logo",
  brand: "logo",
  colour: "colour",
  color: "colour",
  type: "type",
  font: "type",
  typeface: "type",
  icon: "icons",
  icons: "icons",
  voice: "voice",
  rule: "rules",
  rules: "rules",
  space: "space",
  motion: "space",
  component: "components",
  "design-system": "components",
  screen: "screens",
  prototype: "screens",
  exploration: "screens",
  deck: "screens",
};

/** The section an item shows in: its own, else one its kind names; a brand never has screens. */
export function sectionOf(i: LibItem): Section {
  const s = i.section ?? KIND_SECTION[i.kind] ?? KIND_SECTION[i.kind.split("-")[0] ?? ""] ?? "screens";
  return s === "screens" && i.from === "brand" ? "components" : s;
}

/** A fact by its usual labels, case aside, the first label first. */
export function fact(i: Pick<LibItem, "facts">, ...labels: string[]): string | null {
  for (const l of labels) {
    const f = i.facts.find((x) => x.label.toLowerCase() === l.toLowerCase());
    if (f) return f.value;
  }
  return null;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const sixHex = (v: string): string | null => {
  const t = v.trim();
  if (!HEX.test(t)) return null;
  const h = t.slice(1);
  return `#${(h.length === 3 ? [...h].map((c) => c + c).join("") : h).toUpperCase()}`;
};
/** A colour's #hex, six digits in capitals, or null: its preview's, else its Value fact. */
export function hexOf(i: LibItem): string | null {
  const p = i.preview?.hex;
  return (typeof p === "string" ? sixHex(p) : null) ?? sixHex(fact(i, "Value", "Hex", "Colour", "Color") ?? "");
}
export const pathOf = (i: LibItem): string | null => fact(i, "Lives in", "Path", "File");
export const importOf = (i: LibItem): string | null => fact(i, "Import");
/** A preview parameter as text, or null. */
export const param = (i: LibItem, k: string): string | null => (typeof i.preview?.[k] === "string" ? (i.preview[k] as string) : typeof i.preview?.[k] === "number" ? String(i.preview[k]) : null);

/** The library's Ink: its colour named Ink (or Spruce), else Weemuu's Spruce. */
export function inkOf(items: LibItem[]): string {
  const ink = items.find((i) => sectionOf(i) === "colour" && ["ink", "spruce", "text"].includes(i.title.trim().toLowerCase()));
  return (ink && hexOf(ink)) ?? palette.spruce;
}

/**
 * The contrast as the page shows it, to one decimal, cut down rather than rounded up: 4.46 shows
 * as 4.4, so the number and its grade always agree, and nothing below 4.5 ever reads as 4.5.
 */
export const shownRatio = (a: string, b: string): number => Math.floor(contrastRatio(a, b) * 10 + 1e-9) / 10;
export const ratio = (a: string, b: string): string => `${shownRatio(a, b).toFixed(1)}:1`;

/** What a contrast is good for, by WCAG 2.2, in the artboard's words. */
export function ratingOf(r: number): string {
  if (r >= 7) return "AAA text";
  if (r >= 4.5) return "AA text";
  if (r >= 3) return "large text and marks only";
  return "decor only, never text";
}

/** "On white 11.4:1, AAA text · on Ink 13.9:1", computed, never reported. */
export function contrastText(hex: string, ink: string): string {
  const w = shownRatio(hex, "#FFFFFF");
  return [`On white ${ratio(hex, "#FFFFFF")}, ${ratingOf(w)}`, ...(hex === ink ? [] : [`on Ink ${ratio(hex, ink)}`])].join(" · ");
}

/** The text colour that reads on a swatch. */
export const onSwatch = (hex: string): string => (contrastRatio(hex, "#FFFFFF") >= contrastRatio(hex, palette.spruce) ? "#FFFFFF" : palette.spruce);

/** "Map" for Photon Map in Photon: the project's own mark. */
export function shortName(project: string, brand: string | null): string {
  if (brand && project.toLowerCase().startsWith(`${brand.toLowerCase()} `) && project.length > brand.length + 1) return project.slice(brand.length + 1);
  return project;
}

const live = (items: LibItem[]) => items.filter((i) => i.state !== "retired");
const byMade = (a: LibItem, b: LibItem) => a.createdAt.localeCompare(b.createdAt) || a.title.localeCompare(b.title);

/** Sections a library shows only when it has items in them. */
const ONLY_WITH_ITEMS = new Set<Section>(["creatures", "sound", "rules", "space"]);
/** The sections a library shows as tabs: Creatures, Sound, Rules and Space and motion only when it has some, Screens only on a project. */
export function sectionsOf(lib: Library): Section[] {
  return SECTIONS.filter((s) => (s === "screens" ? lib.scope === "project" : ONLY_WITH_ITEMS.has(s) ? live(lib.items).some((i) => sectionOf(i) === s) : true));
}

/**
 * The items in the order the library shows them: section by section; in a project, its brand's
 * items first, each override right after the item it overrides, then what the project adds.
 */
export function ordered(lib: Library, opts: { tab: LibTab; own: boolean }): LibItem[] {
  const items = live(lib.items);
  const out: LibItem[] = [];
  for (const s of SECTIONS) {
    if (opts.tab !== "overview" && opts.tab !== s) continue;
    const here = items.filter((i) => sectionOf(i) === s);
    const brand = here.filter((i) => i.from === "brand").sort(byMade);
    const mine = here.filter((i) => i.from === "project").sort(byMade);
    // A brand's library only shows its own items, never a project's (they are on the project's).
    if (lib.scope === "brand") {
      out.push(...brand);
      continue;
    }
    const placed = new Set<string>();
    for (const b of brand) {
      if (!opts.own) out.push(b);
      for (const o of mine.filter((m) => m.overrides === b.id)) {
        out.push(o);
        placed.add(o.id);
      }
    }
    out.push(...mine.filter((m) => !placed.has(m.id)));
  }
  return out;
}

/** The section tabs: Overview, then every section with its count, a 0 too. */
export function tabs(lib: Library, own: boolean): { id: LibTab; label: string; count: number | null }[] {
  const shown = ordered(lib, { tab: "overview", own });
  return [{ id: "overview" as LibTab, label: SECTION_NAMES.overview, count: null }, ...sectionsOf(lib).map((s) => ({ id: s as LibTab, label: SECTION_NAMES[s], count: shown.filter((i) => sectionOf(i) === s).length }))];
}

/** A project's own items: what it adds and what it overrides. */
export const ownItems = (lib: Library): LibItem[] => live(lib.items).filter((i) => i.from === "project");
const brandIds = (lib: Library) => new Set(live(lib.items).filter((i) => i.from === "brand").map((i) => i.id));
/** What a project adds and what it overrides. */
export function ownCounts(lib: Library): { adds: number; overrides: number } {
  const ids = brandIds(lib);
  const own = ownItems(lib);
  const overrides = own.filter((i) => i.overrides && ids.has(i.overrides)).length;
  return { adds: own.length - overrides, overrides };
}

/** The project's mark on chips and words: "Map" for Photon Map. */
export const projectMark = (lib: Library): string => (lib.project ? shortName(lib.project.name, lib.brand?.name ?? null) : lib.name);

/** On a brand's library: which projects override an item. */
export function overriddenIn(lib: Library, id: string): string[] {
  return lib.projects.filter((p) => p.overrides.some((o) => o.itemId === id)).map((p) => shortName(p.name, lib.name));
}

export type ChipTone = "brand" | "own" | "over";
/** An item's chip: "from Photon", "Map only", "Map overrides Deep sea", or on a brand "Overridden in Map". */
export function chipOf(lib: Library, i: LibItem): { text: string; tone: ChipTone } | null {
  if (lib.scope === "brand") {
    const by = overriddenIn(lib, i.id);
    return by.length ? { text: `Overridden in ${by.join(", ")}`, tone: "over" } : null;
  }
  if (!lib.brand) return null;
  if (i.from === "brand") return { text: `from ${lib.brand.name}`, tone: "brand" };
  const over = i.overrides ? lib.items.find((x) => x.id === i.overrides && x.from === "brand") : null;
  return over ? { text: `${projectMark(lib)} overrides ${over.title}`, tone: "over" } : { text: `${projectMark(lib)} only`, tone: "own" };
}

/** A change in flight on an item: its record's name (PMAP-4) when it has one, its title, where it is. */
export type InFlight = { id: string; label: string; title: string; state: string };
const NAME = /^[A-Z][A-Z0-9]{1,5}-\d+(?:\.\d+)?$/;
export function inFlightOf(lib: Library, i: LibItem): InFlight | null {
  const t = i.tasks[0];
  if (!t) return null;
  return { id: t.id, label: NAME.test(t.id) ? t.id : "A change", title: t.title ?? "A change to it", state: `${lib.keeper?.name ?? "The keeper"} is working on it` };
}

/** The line in mono after an item's name: its hex, value or states. */
export function valueOf(i: LibItem): string {
  const s = sectionOf(i);
  const hex = s === "colour" ? hexOf(i) : null;
  if (hex) return hex;
  const v = fact(i, "Value");
  if (v) return v;
  if (s === "type") {
    // A font read from a repo is titled by its name: say its role instead of the name twice.
    const font = fact(i, "Font", "Typeface", "Family");
    return [font && font.toLowerCase() !== i.title.toLowerCase() ? font : (fact(i, "Role") ?? font), fact(i, "Weight"), fact(i, "Sizes")].filter(Boolean).join(" · ");
  }
  if (s === "components") return statesOf(i).join(" · ");
  return "";
}

/** One card of a section, in the artboard's order: preview, name and value, note, contrast, chip, in flight, path. */
export interface CardModel {
  id: string;
  name: string;
  value: string;
  note: string | null;
  contrast: string | null;
  chip: { text: string; tone: ChipTone } | null;
  inFlight: InFlight | null;
  path: string | null;
  picked: boolean;
  draft: boolean;
}
export function cardOf(lib: Library, i: LibItem, picked: string | null): CardModel {
  const hex = sectionOf(i) === "colour" ? hexOf(i) : null;
  return {
    id: i.id,
    name: i.title,
    value: valueOf(i),
    note: i.about,
    contrast: hex ? contrastText(hex, inkOf(lib.items)) : null,
    chip: chipOf(lib, i),
    inFlight: inFlightOf(lib, i),
    path: pathOf(i),
    picked: picked === i.id,
    draft: i.state === "progress",
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The folder every item's path shares, as repo:folder/, or null. */
export function commonHome(items: LibItem[]): string | null {
  const paths = items.map(pathOf).filter((p): p is string => !!p && p.includes(":"));
  if (!paths.length) return null;
  const repos = new Set(paths.map((p) => p.slice(0, p.indexOf(":"))));
  if (repos.size !== 1) return null;
  const dirs = paths.map((p) => p.slice(p.indexOf(":") + 1).replace(/:\d+$/, "").split("/").slice(0, -1));
  const shared: string[] = [];
  for (let k = 0; dirs.every((d) => d.length > k && d[k] === dirs[0]![k]); k++) shared.push(dirs[0]![k]!);
  return shared.length ? `${[...repos][0]}:${shared.join("/")}/` : [...repos][0]!;
}

/** The head: the h2, the line under it, and the keeper line. */
export function headOf(lib: Library, now: Date = new Date()): { title: string; line: string; kept: string; keeper: string } {
  const keeper = lib.keeper?.name ?? "Weemuu";
  const mark = projectMark(lib);
  const line =
    lib.scope === "brand"
      ? `The look every ${lib.name} project starts from: logo and marks, colour, type, icons, voice and components. Projects inherit all of it and only add or override.`
      : lib.brand
        ? `Everything ${mark} looks like: ${lib.brand.name}'s library, plus what ${mark} adds or overrides. Click anything to copy it, download it, or see where it lives in the repo.`
        : `Everything ${lib.name} looks like. Click anything to copy it, download it, or see where it lives in the repo.`;
  return { title: libraryTitle(lib), line, kept: `${keeper} keeps it in step with the code after each merge · ${syncedText(lib.synced, now)}`, keeper };
}

/** "last synced after PR #12 · 29 Nov", or "not synced yet". */
export function syncedText(s: Synced | null, now: Date = new Date()): string {
  if (!s) return "not synced yet";
  const day = new Date(s.at).toDateString() === now.toDateString() ? "today" : dayText(s.at);
  return s.after ? `last synced after ${s.after} · ${day}` : `last synced ${day}`;
}

/** The overview card: logo and kicker, colour, type and components, three facts, builders, in flight. */
export interface OverviewModel {
  logo: LibItem | null;
  kicker: string;
  title: string;
  lead: string;
  palette: LibItem[];
  type: LibItem[];
  components: LibItem[];
  facts: { k: string; v: string }[];
  usedBy: { id: string; name: string; line: string }[];
  inFlight: InFlight[];
}
export function overview(lib: Library): OverviewModel {
  const all = ordered(lib, { tab: "overview", own: false });
  const own = all.filter((i) => i.from === "project");
  const brand = all.filter((i) => i.from === "brand");
  const at = (s: Section, xs = all) => xs.filter((i) => sectionOf(i) === s);
  const mark = projectMark(lib);
  const overridden = new Set(own.map((i) => i.overrides).filter(Boolean));
  const isProject = lib.scope === "project" && !!lib.brand;
  const swatch = (i: LibItem) => !!hexOf(i) && i.preview?.kind !== "ramp";
  const colours = isProject ? [...at("colour", own).filter(swatch), ...at("colour", brand).filter((i) => swatch(i) && !overridden.has(i.id))] : at("colour").filter(swatch);
  const types = isProject ? [...at("type", own), ...at("type", brand).slice(0, 1)] : at("type");
  // The components a tech review sees first: a button and a chip, then the rest in order.
  const rank = (i: LibItem) => ["button", "chip"].indexOf(String(i.preview?.kind ?? "")) + 1 || 9;
  const comps = (isProject && at("components", own).length ? at("components", own) : at("components")).map((i, k) => ({ i, k })).sort((a, b) => rank(a.i) - rank(b.i) || a.k - b.k).map((x) => x.i);
  const sections = new Set(all.map(sectionOf));
  const home = commonHome(all);
  const keeper = lib.keeper?.name ?? "Weemuu";
  const counts = ownCounts(lib);
  return {
    logo: (isProject ? at("logo", own)[0] : undefined) ?? at("logo")[0] ?? null,
    kicker: lib.scope === "brand" ? `${lib.name} · brand` : lib.brand ? `${mark} · builds on ${lib.brand.name}` : `${lib.name} · project`,
    title: lib.name,
    lead:
      lib.scope === "brand"
        ? `${lib.tagline ? `${lib.tagline.replace(/[.\s]+$/, "")}: the` : "The"} look of every ${lib.name} product.`
        : lib.brand
          ? `${mark} uses ${lib.brand.name}'s look${counts.adds + counts.overrides ? " and adds what it needs" : " as it is"}.`
          : `What ${lib.name} looks like, read from its repo.`,
    palette: colours.slice(0, 6),
    type: types.slice(0, 2),
    components: comps.slice(0, 2),
    facts: isProject
      ? [
          { k: `From ${lib.brand!.name}`, v: plural(brand.length, "item") },
          { k: `${mark} adds`, v: plural(counts.adds, "item") },
          { k: `${mark} overrides`, v: plural(counts.overrides, "item") },
        ]
      : [
          { k: "In the library", v: `${plural(all.length, "item")} in ${plural(sections.size, "section")}` },
          { k: "Lives in", v: home ?? "—" },
          { k: "Kept by", v: `${keeper}, after each merge` },
        ],
    usedBy: lib.scope === "brand" ? lib.projects.map((p) => ({ id: p.id, name: p.name, line: p.adds || p.overrides.length ? `adds ${p.adds} · overrides ${p.overrides.length}` : "uses it as it is" })) : [],
    inFlight: (lib.scope === "brand" ? brand : own).flatMap((i) => inFlightOf(lib, i) ?? []),
  };
}

/** The empty library, in the artboard's words: whose it is, who can draft it (or hire a designer), and the two ways on. */
export interface EmptyModel {
  title: string;
  body: string;
  ask: string;
  primary: string;
  /** The primary opens this page (hire a designer) instead of the composer. */
  primaryHref?: string;
  secondary: { label: string; href?: string; action?: "copy" };
}
export function emptyOf(lib: Library): EmptyModel | null {
  const who = drafter(lib);
  const hire = { primary: "Hire a designer", primaryHref: HIRE_HREF };
  const noOne = "There's no designer on the team yet. Hire one on a trial to draft";
  if (lib.scope === "brand") {
    if (live(lib.items).length) return null;
    const every = `Every ${lib.name} project then builds on it.`;
    const secondary: EmptyModel["secondary"] = lib.readOnly ? { label: "See Weemuu's library", href: "/library.html?brand=weemuu" } : { label: "Start from Weemuu's library", action: "copy" };
    if (!who)
      return {
        title: `${lib.name} has no design library yet.`,
        body: `${noOne} it from the repos:\nthe logo, colours, type, icons and components the code already uses, each with its file.\n${every}`,
        ask: `Find a designer to draft a design library for ${lib.name} from the repos.`,
        ...hire,
        secondary,
      };
    return {
      title: `${lib.name} has no design library yet.`,
      body: `${who} can draft one from the repo: the logo, colours, type,\nicons and components the code already uses, each with its file.\n${every}`,
      ask: `Ask ${who} to draft a design library for ${lib.name} from the repos.`,
      primary: `Ask ${who} to draft it`,
      secondary,
    };
  }
  if (ownItems(lib).length) return null;
  const mark = projectMark(lib);
  const uses = lib.brand ? `It uses ${lib.brand.name}'s library as it is. ` : "";
  const what = "the colours, type and components the code already uses, each with its file.";
  return {
    title: `${mark} has no design library of its own yet.`,
    body: who ? `${uses}${who} can draft one from the repo:\n${what}` : `${uses}${noOne} one from the repo:\n${what}`,
    ask: who ? `Ask ${who} to draft a design library for ${lib.name} from the repo.` : `Find a designer to draft a design library for ${lib.name} from the repo.`,
    ...(who ? { primary: `Ask ${who} to draft it` } : hire),
    secondary: lib.brand ? { label: `Open ${lib.brand.name}'s library`, href: `/library.html?brand=${encodeURIComponent(lib.brand.id)}` } : { label: "See Weemuu's library", href: "/library.html?brand=weemuu" },
  };
}

/** The line in a section with nothing in it. */
export function sectionEmpty(lib: Library, tab: Section, own: boolean): string {
  if (lib.scope === "project" && lib.brand && own) return `${projectMark(lib)} adds nothing here; it uses ${lib.brand.name}'s as it is.`;
  const words: Partial<Record<Section, string>> = { logo: "No logo yet.", colour: "No colours yet.", type: "No type yet.", icons: "No icons yet.", voice: `No voice rules yet. ${drafter(lib) ?? "A designer"} can write them from the app's own words.`, components: "No components yet.", screens: "No screens yet." };
  return words[tab] ?? "Nothing here yet.";
}

/** A link inside Weemuu (/n.html?PC-1#design), never another site's. */
export const isInternal = (href: string): boolean => /^\/[a-z0-9-]+\.html(?:[?#][^\s]*)?$/i.test(href);

export type PanelAction = { label: string; primary?: boolean; copy?: string; download?: { name: string }; href?: string; play?: Preview };
/** One item's panel, in the artboard's order. */
export interface PanelModel {
  name: string;
  chip: { text: string; tone: ChipTone } | null;
  why: string | null;
  value: string;
  contrast: string | null;
  states: string | null;
  path: string | null;
  keeper: string;
  inFlight: InFlight | null;
  /** The prefilled Ask for a change. */
  ask: string;
  /** A draft the owner can approve (decision 1), and the note on where it stands. */
  approve: boolean;
  draftNote: string | null;
  /** Rows the artboard doesn't name: facts the keeper gave, unknowns asked in Needs you, the hand-in it came from. */
  more: { label: string; value: string; href?: string }[];
  actions: PanelAction[];
}
export function panelOf(lib: Library, i: LibItem, opts: { pictureHref: string | null; askHref?: (itemId: string, label: string) => string | null } = { pictureHref: null }): PanelModel {
  const s = sectionOf(i);
  const hex = s === "colour" ? hexOf(i) : null;
  const path = pathOf(i);
  const imp = importOf(i);
  const file = fact(i, "File") ?? path?.replace(/^[^:]+:/, "").replace(/:\d+$/, "") ?? "";
  const base = (file.split("/").pop() ?? "").replace(/\.[a-z0-9]+$/i, "") || i.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const ext = (/\.([a-z0-9]+)$/i.exec(file)?.[1] ?? "png").toLowerCase();
  const actions: PanelAction[] = [];
  const src = param(i, "src");
  const picture = opts.pictureHref ?? (src && /^\/[a-z0-9@._/-]+\.png$/i.test(src) ? src : null);
  if (hex) actions.push({ label: `Copy ${hex}`, primary: true, copy: hex });
  // A sound plays from the panel, never by itself.
  // A mood plays in each Weemuu's own voice, one Play each, as the Sound design's table does.
  const cast = i.preview?.cast;
  if (s === "sound" && i.preview?.kind === "sound" && Array.isArray(cast) && cast.length)
    for (const who of cast) if (typeof who === "string") actions.push({ label: `Play ${who[0]!.toUpperCase()}${who.slice(1)}`, primary: true, play: { ...i.preview, who } });
  if (s === "sound" && i.preview?.kind === "sound" && !(Array.isArray(cast) && cast.length)) actions.push({ label: "Play", primary: true, play: i.preview });
  if ((s === "logo" || s === "icons") && picture) actions.push({ label: ext === "svg" ? "SVG" : "PNG", href: picture, download: { name: `${base}.${ext === "svg" ? "svg" : "png"}` } });
  if ((s === "components" || s === "creatures" || s === "sound" || s === "logo" || s === "icons") && imp) actions.push({ label: "Copy the import", copy: imp });
  if (s === "type" || s === "voice" || s === "rules" || s === "space") {
    const [yes, no] = s === "rules" ? ["Do", "Never"] : ["Say", "Not"];
    const v = s === "voice" || s === "rules" ? [voiceOf(i).say && `${yes}: ${voiceOf(i).say}`, voiceOf(i).not && `${no}: ${voiceOf(i).not}`].filter(Boolean).join(" · ") : valueOf(i);
    actions.push({ label: "Copy", copy: [v, i.about].filter(Boolean).join(" · ") || i.title });
  }
  if (s === "screens" && picture) actions.push({ label: "PNG", href: picture, download: { name: `${base}.png` } });
  const url = safeUrl(i.url);
  if (url) actions.push({ label: "Open it", href: url });
  const from = i.design && isInternal(i.design.href) ? i.design : null;
  if (from) actions.push({ label: "Open full size", href: from.href });
  const shown = new Set(["value", "hex", "colour", "color", "lives in", "path", "file", "import", "states", "say", "not", "do", "don't", "dont", "never", "token"]);
  const more: PanelModel["more"] = i.facts.filter((f) => !shown.has(f.label.toLowerCase())).map((f) => ({ label: f.label, value: f.value }));
  for (const label of i.unknown ?? []) more.push({ label, value: `${lib.keeper?.name ?? "Weemuu"} asked you in Needs you`, href: opts.askHref?.(i.id, label) ?? "/queue.html" });
  if (from) more.push({ label: "From", value: `${from.name}'s hand-in`, href: from.href });
  const states = statesOf(i);
  return {
    name: i.title,
    chip: chipOf(lib, i),
    why: i.about,
    value: valueOf(i) || "—",
    contrast: hex ? contrastText(hex, inkOf(lib.items)) : null,
    states: states.length && s !== "creatures" ? states.join(", ") : null,
    path,
    keeper: lib.keeper?.name ?? "Weemuu",
    inFlight: inFlightOf(lib, i),
    ask: `${drafter(lib) ? `Ask ${drafter(lib)} to change` : "Change"} ${i.title} in the ${lib.scope === "project" ? projectMark(lib) : lib.name} library: `,
    approve: !lib.readOnly && i.state === "progress" && !i.waitingForYou && (!i.fromRepo || !!from),
    draftNote: i.waitingForYou ? "Waiting for your yes in Needs you." : i.state === "progress" ? (i.from === "brand" ? `A draft. Approving it changes every ${lib.brand?.name ?? "brand"} project.` : "A draft. Approve it, and later work is checked against it.") : null,
    more,
    actions,
  };
}

/** Download all: the zip's name, and the library as one JSON of what each item is and where it lives. */
export function downloadAll(lib: Library): { name: string; json: string } {
  const items = ordered(lib, { tab: "overview", own: false }).map((i) => ({
    section: sectionOf(i),
    name: i.title,
    ...(i.about ? { note: i.about } : {}),
    ...(hexOf(i) ? { hex: hexOf(i) } : {}),
    value: valueOf(i) || null,
    from: i.from === "brand" ? (lib.brand?.name ?? lib.name) : (lib.project?.name ?? lib.name),
    path: pathOf(i),
    state: i.state,
    facts: Object.fromEntries(i.facts.map((f) => [f.label, f.value])),
  }));
  return { name: `${lib.id}-design-library.zip`, json: `${JSON.stringify({ library: libraryTitle(lib), items }, null, 2)}\n` };
}

/** A file name inside the zip: the section, then the item's file's name, made safe and unique. */
export function zipName(i: LibItem, taken: Set<string>, ext: string): string {
  const raw = (fact(i, "File") ?? i.title).split("/").pop()!.replace(/\.[a-z0-9]+$/i, "");
  const base = `${sectionOf(i)}/${raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item"}`;
  let name = `${base}.${ext}`;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}.${ext}`;
  taken.add(name);
  return name;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip of the files as they are (stored, no compression): readable by every unzip. */
export function zip(files: { name: string; bytes: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.bytes.length, true);
    local.setUint32(22, f.bytes.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, f.bytes);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.bytes.length, true);
    c.setUint32(24, f.bytes.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + f.bytes.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The type sample's weight: the preview's, else the last plain number in the Weight fact. */
export function weightOf(i: LibItem): string | null {
  const p = param(i, "weight");
  if (p && /^[1-9]00$/.test(p)) return p;
  return fact(i, "Weight")?.match(/\b([1-9]00)\b/g)?.at(-1) ?? null;
}

/** What a voice item says and doesn't. */
export function voiceOf(i: LibItem): { say: string | null; not: string | null } {
  return { say: param(i, "say") ?? fact(i, "Say", "Do"), not: param(i, "not") ?? fact(i, "Not", "Never", "Don't", "Dont") };
}

/** A component's states, from its preview or its States fact. */
export function statesOf(i: LibItem): string[] {
  const p = i.preview?.states;
  const list = Array.isArray(p) ? p.filter((x): x is string => typeof x === "string") : (fact(i, "States") ?? "").split(/[,·;]/);
  return list
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
}

/** The colours a library's generic components are drawn in: its own primary, accent, ink and alert. */
export function themeOf(lib: Library): { primary: string; accent: string; ink: string; danger: string } {
  const colours = ordered(lib, { tab: "colour", own: false }).filter((i) => hexOf(i));
  const ink = inkOf(lib.items);
  const usable = colours.filter((i) => !/alert|danger|error/i.test(i.title)).map((i) => hexOf(i)!).filter((h) => h !== ink && contrastRatio(h, "#FFFFFF") >= 4.5);
  const danger = colours.find((i) => /alert|danger|error/i.test(i.title));
  return { primary: usable[0] ?? ink, accent: usable[1] ?? usable[0] ?? palette.ok, ink, danger: (danger && hexOf(danger)) ?? palette.danger };
}

/** The page title: "Photon design library". */
export const libraryTitle = (lib: Pick<Library, "name">): string => `${lib.name} design library`;

/** Words for a failed read of a brand's library. */
export function libraryError(status: number): { text: string; signIn: boolean } {
  if (status === 404) return { text: "There's no such main project. Pick one in the sidebar.", signIn: false };
  if (status === 401) return { text: "Sign in to see this design library.", signIn: true };
  if (status === 503) return { text: "Projects are off until setup is finished. Finish it in Set up.", signIn: false };
  if (status === 0) return { text: "Can't reach crew-server. Is it running?", signIn: false };
  return { text: `Couldn't load this design library (error ${status}). Try again in a moment.`, signIn: false };
}

/** An item's comments (L3), as GET /api/design-items/<id>/comments gives them. */
export interface CommentDone {
  told?: string[];
  notTold?: { name: string; why: string }[];
  sentBack?: string;
  proposed?: string;
}
export interface ItemComment {
  id: string;
  body: string;
  at: string;
  mentions: { id: string; name: string }[];
  done: CommentDone;
}
export interface ItemThread {
  comments: ItemComment[];
  sendBack: { taskName: string; title: string } | null;
  lead: { id: string; name: string } | null;
}

export function isItemThread(v: unknown): v is ItemThread {
  return isObj(v) && Array.isArray(v.comments) && (v.sendBack === null || isObj(v.sendBack)) && (v.lead === null || isObj(v.lead));
}

const names = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** What happened with a comment, in one line, or null. */
export function commentDoneLine(d: CommentDone): string | null {
  const parts: string[] = [];
  if (d.told?.length) parts.push(`Sent to ${names(d.told)} in chat`);
  for (const n of d.notTold ?? []) parts.push(`${n.name} didn't get it: ${n.why}`);
  if (d.sentBack) parts.push("Sent back with this note");
  if (d.proposed) parts.push(`Asked ${d.proposed} to make it a task`);
  return parts.length ? `${parts.join(" · ")}.` : null;
}

/** The actions under a comment: send back the task it came from, or ask the Tech Lead for a task. */
export function commentActions(t: Pick<ItemThread, "sendBack" | "lead">, c: Pick<ItemComment, "done">): { action: "send_back" | "task"; label: string }[] {
  const out: { action: "send_back" | "task"; label: string }[] = [];
  if (t.sendBack && !c.done.sentBack) out.push({ action: "send_back", label: `Send back on ${t.sendBack.taskName}` });
  if (t.lead && !c.done.proposed) out.push({ action: "task", label: `Make it a task for ${t.lead.name}` });
  return out;
}

/**
 * The project a library's asks are about, so the thread (and any Weemuu it asks) reads that
 * project's files: its own project, or a main project's only one; none when it has several.
 */
export function libraryProject(lib: Pick<Library, "project" | "projects">): { id: string; name: string } | null {
  if (lib.project) return lib.project;
  return lib.projects.length === 1 ? { id: lib.projects[0]!.id, name: lib.projects[0]!.name } : null;
}
