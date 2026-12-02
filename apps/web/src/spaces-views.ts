// The Architecture and Data & models views (plan, "Project spaces", step 4). Pure, so it
// is unit-tested; project.ts puts it on the page with textContent only.
import { dayText, type Differ, type Tone, type ViewDetail, type ViewItem } from "./projects-view.ts";

export function fact(i: ViewItem, label: string): string | null {
  const l = label.toLowerCase();
  return i.facts.find((f) => f.label.toLowerCase() === l)?.value ?? null;
}

const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const STOPPED = "Weemuu stopped early, so some files weren't read.";

// ---- Architecture ----

const LAYER: Record<string, number> = { site: 0, service: 1, package: 2 };
const layerOf = (list: ViewItem[]) => Math.min(...list.map((i) => LAYER[i.kind] ?? 1));

/**
 * "Where things run": what is in the repo, grouped by its "Runs as" fact; what has gone, apart.
 * Places go the way traffic does, sites first, then services, then packages; otherwise in the
 * order first seen.
 */
export function places(items: ViewItem[]): { places: { name: string; items: ViewItem[] }[]; gone: ViewItem[] } {
  const groups = new Map<string, ViewItem[]>();
  for (const i of items.filter((x) => x.state !== "retired")) {
    const name = fact(i, "Runs as") ?? "Elsewhere";
    groups.set(name, [...(groups.get(name) ?? []), i]);
  }
  // Things with no place go last.
  const named = [...groups].filter(([n]) => n !== "Elsewhere").map((g, n) => ({ g, n })).sort((p, q) => layerOf(p.g[1]) - layerOf(q.g[1]) || p.n - q.n).map((x) => x.g);
  const rest = groups.get("Elsewhere");
  return {
    places: [...named, ...(rest ? [["Elsewhere", rest] as const] : [])].map(([name, list]) => ({ name, items: list })),
    gone: items.filter((x) => x.state === "retired"),
  };
}

/** An item's name, with where it listens when another item has the same name (nginx sites on 80 and 443). */
export function itemTitle(i: ViewItem, all: ViewItem[]): string {
  const listens = fact(i, "Listens");
  const twin = all.some((x) => x.id !== i.id && x.title === i.title);
  return twin && listens ? `${i.title} · ${listens}` : i.title;
}

export const itemDiffers = (d: ViewDetail, itemId: string): Differ[] => d.differs.filter((f) => f.itemId === itemId);

/** A service's state in words. Nothing live is known yet, so it never says "running". */
export function statusFor(d: ViewDetail, i: ViewItem): { tone: Tone; text: string } {
  if (itemDiffers(d, i.id).length) return { tone: "warn", text: "Differs" };
  if (i.state === "retired") return { tone: "quiet", text: i.fromRepo ? "Gone from the repo" : "Retired" };
  return { tone: "ok", text: i.fromRepo ? "In the repo" : "Current" };
}

export function sourcesText(s: ViewDetail["sources"]): string | null {
  if (!s) return null;
  if (!s.files.length) return "The last read found no files Weemuu understands.";
  const what = s.files.length > 4 ? `${s.files.length} files` : andList(s.files);
  return `Read from ${what}.${s.partial ? ` ${STOPPED}` : ""}`;
}

export interface ScanResult {
  items: number;
  retired: number;
  differs: number;
  files: string[];
  partial: boolean;
}

export const isScanResult = (v: unknown): v is ScanResult =>
  typeof v === "object" && v !== null && typeof (v as ScanResult).items === "number" && Array.isArray((v as ScanResult).files);

export function scanText(r: ScanResult): string {
  const parts = [plural(r.items, "thing", "things")];
  if (r.retired) parts.push(`${r.retired} gone since last time`);
  if (r.differs) parts.push(`${r.differs} ${r.differs === 1 ? "differs" : "differ"}`);
  return `Read ${plural(r.files.length, "file", "files")}: ${parts.join(", ")}.${r.partial ? ` ${STOPPED}` : ""}`;
}

export function scanError(status: number, body: unknown): string {
  const b = (typeof body === "object" && body !== null ? body : {}) as { error?: unknown; message?: unknown };
  if (status === 409 && b.error === "no_repo") return typeof b.message === "string" && b.message ? b.message : "Weemuu can't read this project's folder. Is it set, and does it exist on this machine?";
  if (status === 409 && typeof b.message === "string") return b.message;
  if (status === 401) return "Sign in again to read the repo.";
  if (status === 403) return "Only the owner can do this.";
  if (status === 0) return "Can't reach crew-server. Is it running?";
  return `Couldn't read the repo (error ${status}). Try again in a moment.`;
}

// ---- Data & models ----

/** The facts a data row is drawn from; the rest show when it is opened. */
const PIPE_FACTS = ["becomes", "used by", "fresh"];

export interface PipeRow {
  id: string;
  src: string;
  out: string | null;
  used: string | null;
  fresh: { tone: Tone; text: string };
  /** What differs first, then the keeper's own words. */
  notes: string[];
  facts: { label: string; value: string }[];
}

export function pipeRows(d: ViewDetail): PipeRow[] {
  return d.items.map((i) => {
    const flags = itemDiffers(d, i.id);
    const said = fact(i, "Fresh");
    const fresh: PipeRow["fresh"] =
      i.state === "retired" ? { tone: "quiet", text: "Retired" } : flags.length ? { tone: "warn", text: said ?? "Late" } : { tone: "ok", text: said ?? `Updated ${dayText(i.updatedAt)}` };
    return {
      id: i.id,
      src: i.title,
      out: fact(i, "Becomes"),
      used: fact(i, "Used by"),
      fresh,
      notes: [...flags.map((f) => f.sentence), ...(i.about ? [i.about] : [])],
      facts: i.facts.filter((f) => !PIPE_FACTS.includes(f.label.toLowerCase())),
    };
  });
}

/** "Every role keeps one view": what each view is built from and what it flags. */
export const ROLES: { role: string; view: string; from: string; flags: string }[] = [
  { role: "Designer", view: "Designs", from: "the designs each task made, and which one you approved", flags: "two designs claiming to be the real one; screens built from a retired design" },
  { role: "Tech Lead", view: "Architecture", from: "the repo: compose, systemd, nginx and Caddy files, package scripts", flags: "something the repo points at that isn't there; a service that needs one nobody defines" },
  { role: "Modeller", view: "Data & models", from: "pipeline runs, file dates, model cards", flags: "late or missing data; a model running on stale input" },
  { role: "Writer", view: "Docs", from: "README, plan docs, help pages", flags: "docs that describe something the code no longer does" },
];
