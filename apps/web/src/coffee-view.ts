// The coffee machine on Home (docs/plans/coffee.md, C1), kept apart from the DOM: GET /api/home's
// `coffee` (crew-server lean/coffee.ts readCoffee) checked, the date line over the greeting, who
// is at the machine for the summary, and each line's when and link. Nothing on a quiet day.

export interface CoffeeLine {
  agentId: string;
  name: string;
  role: string;
  text: string;
  at: string;
  ref: string | null;
  /** A palette a Weemuu made for fun (coffee C6): its colours, #rrggbb. */
  palette?: string[];
}

export interface Coffee {
  day: string;
  lines: CoffeeLine[];
  /** The day's conversation starter (C3), or null. */
  starter: Starter | null;
}

export interface Starter {
  agentId: string;
  name: string;
  role: string;
  question: string;
  chips: string[];
  quietDays: number | null;
}

/** The starter's line over its question: "Kooti · Tester · you two haven't talked for 9 days". */
export function starterWho(s: Starter): string {
  const quiet = s.quietDays === null ? "you two haven't talked yet" : s.quietDays >= 2 ? `you two haven't talked for ${s.quietDays} days` : null;
  return [s.name, s.role, quiet].filter(Boolean).join(" · ");
}

/** "Something else" (or any chip like it) starts the chat without an answer. */
export const isSomethingElse = (chip: string) => /^something else$/i.test(chip.trim());

function starterOf(v: unknown): Starter | null {
  if (!isObj(v)) return null;
  const agentId = str(v.agentId, 64);
  const name = str(v.name, 100);
  const question = str(v.question, 160);
  if (!agentId || !name || !question || !Array.isArray(v.chips)) return null;
  const chips = (v.chips as unknown[]).flatMap((c) => (typeof c === "string" && c.trim() && c.length <= 40 ? [c.trim()] : [])).slice(0, 4);
  if (chips.length < 2) return null;
  return { agentId, name, role: str(v.role, 100) ?? "", question, chips, quietDays: typeof v.quietDays === "number" && v.quietDays >= 0 ? Math.floor(v.quietDays) : null };
}

const REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);

/** GET /api/home's coffee, or null (a quiet day, or a shape it doesn't know). Bad lines are left out; at most three (the after-lunch one, then the morning's two). */
/** A palette's colours, checked: 2 to 6 of #rrggbb; null otherwise. */
export function paletteOf(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length < 2 || v.length > 6 || !v.every((c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))) return null;
  return (v as string[]).map((c) => c.toLowerCase());
}

/** What a screen reader hears for a palette's swatches. */
export const paletteLabel = (p: readonly string[]) => `A palette of ${p.length} colours: ${p.join(", ")}`;

export function coffeeOf(v: unknown): Coffee | null {
  if (!isObj(v) || typeof v.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.day) || !Array.isArray(v.lines)) return null;
  const lines: CoffeeLine[] = [];
  for (const l of v.lines as unknown[]) {
    if (!isObj(l)) continue;
    const agentId = str(l.agentId, 64);
    const name = str(l.name, 100);
    const text = str(l.text, 280);
    const at = typeof l.at === "string" && !Number.isNaN(Date.parse(l.at)) ? l.at : null;
    if (!agentId || !name || !text || !at) continue;
    const palette = paletteOf(l.palette);
    lines.push({ agentId, name, role: str(l.role, 100) ?? "", text, at, ref: typeof l.ref === "string" && REF.test(l.ref) ? l.ref : null, ...(palette ? { palette } : {}) });
  }
  const starter = starterOf(v.starter);
  return lines.length || starter ? { day: v.day, lines: lines.slice(0, 3), starter } : null;
}

/** Who stands at Home's coffee machine on a quiet morning: the team, Bob aside, at most four. */
export function counterOf<M extends { name: string }>(team: readonly M[], max = 4): M[] {
  return team.filter((m) => m.name.trim().toLowerCase() !== "bob").slice(0, max);
}

/** "Duuni is in." / "Duuni and Nuvi are in." / "Duuni, Nuvi and Kooti are in."; "" with no one. */
export function inWords(names: readonly string[]): string {
  if (!names.length) return "";
  return names.length === 1 ? `${names[0]} is in.` : `${names.slice(0, -1).join(", ")} and ${names.at(-1)} are in.`;
}

/** "Thursday 3 December": the line over the greeting. */
export const dateLine = (d: Date): string => d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

/** "Nuvi and Duuni are at the coffee machine." / "Nuvi is at the coffee machine."; "" with no one. */
export function atTheMachine(c: Coffee | null): string {
  const names = [...new Set(c?.lines.map((l) => l.name) ?? [])];
  if (!names.length) return "";
  return names.length === 1 ? `${names[0]} is at the coffee machine.` : `${names.slice(0, -1).join(", ")} and ${names.at(-1)} are at the coffee machine.`;
}

/** When the line's facts are from: "last night" from 18:00, else "yesterday" (the browser's clock). */
export function whenOf(at: string, now: Date): string {
  const t = new Date(at);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (t >= today) return t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (t < yesterday) return "earlier";
  return t.getHours() >= 18 ? "last night" : "yesterday";
}

/** The line's link: the task or board it is about (n.html opens either). */
export const lineLink = (l: CoffeeLine): { label: string; href: string } | null => (l.ref ? { label: `Open ${l.ref}`, href: `/n.html?${encodeURIComponent(l.ref)}` } : null);

/** GET /api/home's weather (crew-server lean/coffee-weather.ts), the owner's only. */
export interface HomeWeather {
  city: string;
  tempC: number | null;
  precip: string | null;
  fog: boolean;
  wind: string | null;
  label: string;
  sky: { color: string; sunElevation: number } | null;
}

/** The weather, or null when it isn't there or doesn't fit. */
export function weatherOf(v: unknown): HomeWeather | null {
  if (!isObj(v)) return null;
  const city = str(v.city, 80);
  const label = str(v.label, 120);
  if (!city || !label) return null;
  const sky = isObj(v.sky) && typeof v.sky.color === "string" && /^#[0-9a-f]{6}$/i.test(v.sky.color) && typeof v.sky.sunElevation === "number" ? { color: v.sky.color, sunElevation: v.sky.sunElevation } : null;
  return {
    city,
    tempC: typeof v.tempC === "number" && Number.isFinite(v.tempC) ? Math.round(v.tempC) : null,
    precip: str(v.precip, 20),
    fog: v.fog === true,
    wind: str(v.wind, 20),
    label,
    sky,
  };
}

const WIND: Record<string, string> = { calm: "still", breezy: "a breeze", windy: "windy", stormy: "stormy" };

/** "Bergen, 6° and rain", "Oslo, −3° and snow", "Bergen, 12° and a breeze"; the light's name with no temperature. */
export function weatherWords(w: HomeWeather): string {
  if (w.tempC === null) return `${w.city}, ${w.label.toLowerCase()}`;
  const t = `${w.tempC < 0 ? "−" : ""}${Math.abs(w.tempC)}°`;
  const what = w.precip ?? (w.fog ? "fog" : w.wind ? (WIND[w.wind] ?? w.wind) : null);
  return what ? `${w.city}, ${t} and ${what}` : `${w.city}, ${t}`;
}
