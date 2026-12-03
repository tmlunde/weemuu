// What they may bring up (docs/plans/coffee.md, C2): the owner's say over the coffee machine, kept
// in lean.owner.coffee (127). GET|PUT /api/coffee/settings (coffee-routes.ts), owner only.
//   topics       done (what the team finished, C1), outside (news from the owner's sources, C6),
//                city (the weather and the light, C5), starter (a conversation starter, C3); all on.
//   city         {name, lat, lon}: typed, and placed once with this device's location; coordinates
//                kept to two decimals (about a kilometre), and only ever sent to the owner's own
//                weather service (C5).
//   industries   at most 6; suggested from the projects until the owner says (suggestIndustries).
//   sources      at most 10 web addresses the owner trusts; read once a morning by C6, nothing else.
//   weather      (GET only) whether earnest.io's key is connected (lean/coffee-weather.ts), C5.
//   chattiness   morning (the default): the morning lines; few: one more line after lunch when
//                something landed; off: Home shows only work.
// Whatever the setting, the machine speaks only on the owner's work days and within their hours
// (Your week's hours, lean/company-numbers.ts): never on an evening or a weekend.
import type pg from "pg";
import { clean } from "./hire-draft.ts";

export const TOPICS = ["done", "outside", "city", "starter"] as const;
export type Topic = (typeof TOPICS)[number];
export const CHATTINESS = ["morning", "few", "off"] as const;
export type Chattiness = (typeof CHATTINESS)[number];
export const MAX_INDUSTRIES = 6;
export const MAX_SOURCES = 10;

export interface CoffeeSettings {
  topics: Record<Topic, boolean>;
  city: { name: string; lat: number | null; lon: number | null } | null;
  industries: string[];
  sources: { url: string; host: string }[];
  chattiness: Chattiness;
}

export const COFFEE_DEFAULTS: CoffeeSettings = { topics: { done: true, outside: true, city: true, starter: true }, city: null, industries: [], sources: [], chattiness: "morning" };

export class CoffeeError extends Error {
  readonly code = "bad_input" as const;
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "CoffeeError";
    this.field = field;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** A web address the owner trusts: http(s), no credentials, at most 300 characters. */
export function sourceOf(v: unknown): { url: string; host: string } | null {
  if (typeof v !== "string") return null;
  const raw = v.trim();
  if (!raw || raw.length > 300) return null;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || !u.hostname.includes(".")) return null;
  u.hash = "";
  return { url: u.toString(), host: u.hostname.replace(/^www\./, "") };
}

/** The saved settings over the defaults; anything it doesn't know falls back to them. */
export function settingsOf(saved: unknown): CoffeeSettings {
  const s = isObj(saved) ? saved : {};
  const topics = { ...COFFEE_DEFAULTS.topics };
  if (isObj(s.topics)) for (const t of TOPICS) if (typeof s.topics[t] === "boolean") topics[t] = s.topics[t];
  const c = isObj(s.city) && typeof s.city.name === "string" ? s.city : null;
  const coord = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max ? round2(v) : null);
  return {
    topics,
    city: c ? { name: String(c.name), lat: coord(c.lat, 90), lon: coord(c.lon, 180) } : null,
    industries: Array.isArray(s.industries) ? s.industries.filter((x): x is string => typeof x === "string").slice(0, MAX_INDUSTRIES) : [],
    sources: Array.isArray(s.sources) ? s.sources.flatMap((x) => (isObj(x) && typeof x.url === "string" ? [sourceOf(x.url)].filter((y) => y !== null) : [])).slice(0, MAX_SOURCES) : [],
    chattiness: (CHATTINESS as readonly unknown[]).includes(s.chattiness) ? (s.chattiness as Chattiness) : COFFEE_DEFAULTS.chattiness,
  };
}

/** A PUT's body over the current settings; throws CoffeeError naming the field that is off. */
export function applySettings(cur: CoffeeSettings, body: Record<string, unknown>): CoffeeSettings {
  const next: CoffeeSettings = { ...cur, topics: { ...cur.topics } };
  let any = false;
  if (body.topics !== undefined) {
    if (!isObj(body.topics)) throw new CoffeeError("topics", "Topics are {done, outside, city, starter}: true or false.");
    for (const [k, v] of Object.entries(body.topics)) {
      if (!(TOPICS as readonly string[]).includes(k) || typeof v !== "boolean") throw new CoffeeError("topics", "Topics are {done, outside, city, starter}: true or false.");
      next.topics[k as Topic] = v;
    }
    any = true;
  }
  if (body.city !== undefined) {
    if (body.city === null) next.city = null;
    else {
      const c = isObj(body.city) ? body.city : null;
      const name = c && typeof c.name === "string" ? clean(c.name) : "";
      if (!name || name.length > 80) throw new CoffeeError("city", "A city's name, up to 80 characters.");
      const has = c!.lat !== undefined && c!.lat !== null;
      if (has !== (c!.lon !== undefined && c!.lon !== null)) throw new CoffeeError("city", "Send both lat and lon, or neither.");
      const lat = has ? Number(c!.lat) : null;
      const lon = has ? Number(c!.lon) : null;
      if (has && (typeof c!.lat !== "number" || typeof c!.lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat!) > 90 || Math.abs(lon!) > 180)) throw new CoffeeError("city", "lat is -90 to 90, lon -180 to 180.");
      // A new name without coordinates drops the old ones: they were for the old name.
      next.city = { name, lat: lat === null ? null : round2(lat), lon: lon === null ? null : round2(lon) };
    }
    any = true;
  }
  if (body.industries !== undefined) {
    if (!Array.isArray(body.industries) || body.industries.length > MAX_INDUSTRIES) throw new CoffeeError("industries", `At most ${MAX_INDUSTRIES} industries.`);
    const list: string[] = [];
    for (const x of body.industries) {
      const t = typeof x === "string" ? clean(x) : "";
      if (!t || t.length > 40) throw new CoffeeError("industries", "Each industry is a few words, up to 40 characters.");
      if (!list.some((y) => y.toLowerCase() === t.toLowerCase())) list.push(t);
    }
    next.industries = list;
    any = true;
  }
  if (body.sources !== undefined) {
    if (!Array.isArray(body.sources) || body.sources.length > MAX_SOURCES) throw new CoffeeError("sources", `At most ${MAX_SOURCES} sources.`);
    const list: CoffeeSettings["sources"] = [];
    for (const x of body.sources) {
      const s = sourceOf(isObj(x) ? x.url : x);
      if (!s) throw new CoffeeError("sources", "A source is a web address, like example.com/news.");
      if (!list.some((y) => y.url === s.url)) list.push(s);
    }
    next.sources = list;
    any = true;
  }
  if (body.chattiness !== undefined) {
    if (!(CHATTINESS as readonly unknown[]).includes(body.chattiness)) throw new CoffeeError("chattiness", "How chatty is morning, few or off.");
    next.chattiness = body.chattiness as Chattiness;
    any = true;
  }
  if (!any) throw new CoffeeError("body", "Send topics, city, industries, sources or chattiness.");
  return next;
}

/** Industries a project's words point to, in this order; the owner keeps or changes them. */
const INDUSTRY_WORDS: [string, RegExp][] = [
  ["Aquaculture", /\b(aquacultur\w*|coral|fish\w*|lens|lus\w*|fiske\w*|oppdrett\w*|merd\w*)\b/i],
  ["Weather and maps", /\b(weather|forecast|maps?|tiles?|tides?|atlas|wave\w*|sky|climate|earnest\.io)\b/i],
  ["Maritime", /\b(vessels?|ships?|ais|harbou?rs?|maritime|marine)\b/i],
  ["Sound and audio", /\b(sound|audio|acoustic\w*|hydrophone\w*|listening)\b/i],
  ["Food and restaurants", /\b(restaurants?|menu|food|grill|caf[eé]|bakery)\b/i],
  ["Photography", /\b(photo\w*|albums?|camera)\b/i],
  ["Finance", /\b(bookkeeping|accounting|invoices?|finance|payments?)\b/i],
  ["Software tools", /\b(developer|devtools?|sdk|cli|agents?)\b/i],
];

/** Up to MAX_INDUSTRIES industries from the projects' names, abouts and descriptions. */
export function suggestIndustries(texts: readonly string[]): string[] {
  const all = texts.join("\n");
  return INDUSTRY_WORDS.filter(([, re]) => re.test(all))
    .map(([name]) => name)
    .slice(0, MAX_INDUSTRIES);
}

export function createCoffeeSettings(d: { pool: pg.Pool; schema: string; weatherConnected?: () => Promise<boolean> }) {
  const { pool, schema: s } = d;
  const read = async () => settingsOf((await pool.query<{ coffee: unknown }>(`SELECT coffee FROM ${s}.owner`)).rows[0]?.coffee);
  /** The settings, and industries suggested from the projects (shown until the owner picks). */
  async function page(): Promise<{ settings: CoffeeSettings; suggested: string[]; weather: { connected: boolean } }> {
      const [settings, rows] = await Promise.all([
        read(),
        pool.query<{ t: string }>(`SELECT concat_ws(' ', p.name, p.about, pd.text::text) AS t FROM ${s}.project p LEFT JOIN ${s}.project_description pd ON pd.project_id = p.id WHERE NOT p.example`),
      ]);
      const connected = d.weatherConnected ? await d.weatherConnected().catch(() => false) : false;
      return { settings, suggested: suggestIndustries(rows.rows.map((r) => r.t)), weather: { connected } };
  }
  return {
    read,
    page,
    async save(body: Record<string, unknown>): Promise<Awaited<ReturnType<typeof page>>> {
      const next = applySettings(await read(), body);
      await pool.query(`INSERT INTO ${s}.owner (id) VALUES (true) ON CONFLICT (id) DO NOTHING`);
      await pool.query(`UPDATE ${s}.owner SET coffee = $1, updated_at = now()`, [JSON.stringify(next)]);
      return page();
    },
  };
}

export type CoffeeSettingsStore = ReturnType<typeof createCoffeeSettings>;
