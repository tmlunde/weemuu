// The owner's weather and light for the coffee machine (docs/plans/coffee.md C5), from earnest.io's
// own services (connections/earnestio.ts) with the owner's earnest.io key (Connections: kind api_key,
// provider earnestio). Only for the owner's city (What they may bring up: placed, two decimals), only
// while "Your city" is on. One reading is kept for 30 minutes; Home never waits for earnest.io: it
// shows the last reading (up to 3 hours old) and a stale one is read again in the background.
// Without a key, a city or the topic, there is no reading and the machine works on without it.
import type pg from "pg";
import type { Briefing, Earnestio, Sky } from "../connections/earnestio.ts";
import type { LeanConnections } from "./connections.ts";
import { settingsOf } from "./coffee-settings.ts";

/** A reading is read again after this long. */
export const FRESH_MS = 30 * 60_000;
/** Home shows a reading at most this old. */
export const SHOW_MS = 3 * 3_600_000;

export interface Reading {
  city: string;
  lat: number;
  lon: number;
  briefing: Briefing;
  sky: Sky | null;
  at: number;
}

/** GET /api/home's weather: the date line's words and the sky, for the owner only. */
export interface HomeWeather {
  city: string;
  tempC: number | null;
  precip: string | null;
  fog: boolean;
  wind: string | null;
  label: string;
  sky: Sky | null;
  at: string;
}

export const homeWeather = (r: Reading): HomeWeather => ({
  city: r.city,
  tempC: r.briefing.weather?.tempC ?? null,
  precip: r.briefing.weather?.precip ?? null,
  fog: r.briefing.weather?.fog ?? false,
  wind: r.briefing.weather?.wind ?? null,
  label: r.briefing.label,
  sky: r.sky,
  at: new Date(r.at).toISOString(),
});

export function createCoffeeWeather(d: { pool: pg.Pool; schema: string; connections: Pick<LeanConnections, "list" | "forOwner">; earnestio: Earnestio; now?: () => number; log?: (line: string) => void }) {
  const now = d.now ?? Date.now;
  let last: Reading | null = null;
  let job: Promise<Reading | null> | null = null;

  /** The owner's placed city, while "Your city" is on; null otherwise. */
  async function place(): Promise<{ city: string; lat: number; lon: number } | null> {
    const s = settingsOf((await d.pool.query<{ coffee: unknown }>(`SELECT coffee FROM ${d.schema}.owner`)).rows[0]?.coffee);
    if (!s.topics.city || !s.city || s.city.lat === null || s.city.lon === null) return null;
    return { city: s.city.name, lat: s.city.lat, lon: s.city.lon };
  }

  async function key() {
    return (await d.connections.list()).find((c) => c.kind === "api_key" && c.provider === "earnestio" && c.status !== "failed" && c.status !== "expired") ?? null;
  }

  const same = (r: Reading | null, p: { city: string; lat: number; lon: number }) => !!r && r.city === p.city && r.lat === p.lat && r.lon === p.lon;

  async function read(): Promise<Reading | null> {
    const p = await place();
    const c = p ? await key() : null;
    if (!p || !c) {
      last = null;
      return null;
    }
    if (same(last, p) && now() - last!.at < FRESH_MS) return last;
    try {
      const { secret } = await d.connections.forOwner(c.id, "weather and light for the coffee machine");
      const briefing = await d.earnestio.briefing(secret, p.lat, p.lon);
      if (!briefing) return same(last, p) ? last : null;
      // The sky's colour is a nicety: without it, the reading still counts.
      const sky = await d.earnestio.sky(secret, p.lat, p.lon).catch(() => null);
      last = { ...p, briefing, sky, at: now() };
      return last;
    } catch (e) {
      d.log?.(`coffee weather: ${e instanceof Error ? e.message : String(e)}`);
      return same(last, p) ? last : null;
    }
  }

  /** One read at a time; others wait for it. */
  const refresh = (): Promise<Reading | null> => (job ??= read().finally(() => (job = null)));

  return {
    /** Whether an earnest.io key is saved and hasn't failed its Test. */
    connected: async () => (await key()) !== null,
    /** A fresh reading, read now if needed (the timer and the rare-light check). */
    refresh,
    /** For Home: the last reading if it is recent enough; a stale one is read again in the background. */
    async forHome(): Promise<HomeWeather | null> {
      const p = await place();
      if (!p) return null;
      if (!same(last, p) || now() - last!.at >= FRESH_MS) void refresh().catch(() => undefined);
      return same(last, p) && now() - last!.at < SHOW_MS ? homeWeather(last!) : null;
    },
  };
}

export type CoffeeWeather = ReturnType<typeof createCoffeeWeather>;
