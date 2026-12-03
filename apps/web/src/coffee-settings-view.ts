// What they may bring up (coffee.html, docs/plans/coffee.md C2), kept apart from the DOM: the shape
// of GET|PUT /api/coffee/settings (crew-server lean/coffee-settings.ts), the words for each topic
// and level, and what a failed save says. Topics not built yet say so: their switch is kept.

export type Topic = "done" | "outside" | "city" | "starter";
export type Chattiness = "morning" | "few" | "off";

export interface CoffeeSettings {
  topics: Record<Topic, boolean>;
  city: { name: string; lat: number | null; lon: number | null } | null;
  industries: string[];
  sources: { url: string; host: string }[];
  chattiness: Chattiness;
}

export interface CoffeePage {
  settings: CoffeeSettings;
  suggested: string[];
  /** Whether earnest.io's key is connected (coffee C5); the weather and light come from it. */
  weather?: { connected: boolean };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const num = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v));

export function isCoffeePage(v: unknown): v is CoffeePage {
  if (!isObj(v) || !strings(v.suggested) || !isObj(v.settings)) return false;
  const s = v.settings;
  const t = s.topics;
  const c = s.city;
  return (
    isObj(t) &&
    (["done", "outside", "city", "starter"] as const).every((k) => typeof t[k] === "boolean") &&
    (c === null || (isObj(c) && typeof c.name === "string" && num(c.lat) && num(c.lon))) &&
    strings(s.industries) &&
    Array.isArray(s.sources) &&
    s.sources.every((x) => isObj(x) && typeof x.url === "string" && typeof x.host === "string") &&
    (s.chattiness === "morning" || s.chattiness === "few" || s.chattiness === "off")
  );
}

export const TOPIC_WORDS: { id: Topic; name: string; about: string; later: string | null }[] = [
  { id: "done", name: "What the team finished", about: "A line each when a Weemuu ships, drafts or fixes something.", later: null },
  { id: "outside", name: "News from outside", about: "One item a morning from your sources, with why it matters here.", later: "Starts once Weemuu reads your sources." },
  { id: "city", name: "Your city", about: "Weather, and the odd local thing worth a smile.", later: "Starts once earnest.io is connected in Connections, and your city is placed." },
  { id: "starter", name: "A conversation starter", about: "One short question from a Weemuu you've talked to least.", later: "Starts with coffee chats." },
];

export const LEVEL_WORDS: { id: Chattiness; name: string; about: string }[] = [
  { id: "morning", name: "Once in the morning", about: "The coffee machine on Home, nothing after." },
  { id: "few", name: "A few times a day", about: "Also one line after lunch, when something lands." },
  { id: "off", name: "Off", about: "Home shows only work." },
];

/** A topic's "starts later" words for this page: Your city's go once earnest.io is connected and the city placed. */
export function laterWords(p: CoffeePage, t: (typeof TOPIC_WORDS)[number]): string | null {
  if (t.id === "city" && p.weather?.connected && p.settings.city?.lat != null) return null;
  return t.later;
}

/** Where the city is, said plainly: "Placed at 60.39, 5.32", or that it isn't yet. */
export function placeLine(c: CoffeeSettings["city"]): string {
  if (!c) return "No city yet.";
  return c.lat !== null && c.lon !== null ? `Placed at ${c.lat.toFixed(2)}, ${c.lon.toFixed(2)}, to about a kilometre.` : "Not placed yet. Use this device's location to place it, once.";
}

/** Suggested industries the owner hasn't picked yet. */
export const stillSuggested = (p: CoffeePage): string[] => p.suggested.filter((x) => !p.settings.industries.some((y) => y.toLowerCase() === x.toLowerCase()));

/** What a failed save says; nothing changed either way. */
export function saveError(status: number, body: unknown): string {
  const field = isObj(body) ? body.field : null;
  if (status === 400) {
    if (field === "sources") return "That isn't a web address Weemuu can use, like example.com/news. Nothing changed.";
    if (field === "city") return "A city's name, up to 80 characters. Nothing changed.";
    if (field === "industries") return "At most 6 industries, each a few words. Nothing changed.";
    return "Weemuu couldn't take that. Nothing changed.";
  }
  return "Weemuu couldn't save it right now. Nothing changed.";
}
