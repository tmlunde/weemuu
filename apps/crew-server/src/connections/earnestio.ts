// earnest.io's own light and weather for the coffee machine (docs/plans/coffee.md C5). The owner
// pastes an earnest.io key in Connections (kind api_key, provider earnestio); Weemuu (crew-server)
// calls two of earnest.io's services with it, for the owner's city only:
//   lumen-api   GET https://light.earnest.io/api/v1/briefing?lat&lon&hours: `now` (label, verdict,
//               rarity everyday…mythical, phenomena, up to three observations "direction (az°):
//               notice", the next transition, weather: tempC, feelsLike, wind, precip, fog) and
//               `nextRare` (lumen-api src/routes/briefing.ts).
//   solar-api GET https://sunmoon.earnest.io/api/geojson?lat&lon&hours=1&resolution=60: the first
//               slot's sun_dot elevation and sun_line towardSunColor / gradientStart, the sky's
//               colour toward the sun (solar-api src/services/geojsonBuilder.js).
// The key goes in the x-api-key header only: never in a URL, an error, a log line or a run. No
// Weemuu gets it. Every answer is checked field by field; what doesn't fit is left out.
import type { Secret } from "../secret.ts";
import type { Fetch } from "./github.ts";

export const LIGHT_URL = "https://light.earnest.io/api/v1/briefing";
export const SUNMOON_URL = "https://sunmoon.earnest.io/api/geojson";

export const RARITIES = ["everyday", "common", "uncommon", "rare", "legendary", "mythical"] as const;
export type Rarity = (typeof RARITIES)[number];
/** Rare, legendary or mythical: worth saying out loud. */
export const isRare = (r: Rarity) => RARITIES.indexOf(r) >= RARITIES.indexOf("rare");

export interface Briefing {
  label: string;
  verdict: string;
  rarity: Rarity;
  observations: string[];
  transition: string | null;
  weather: { tempC: number; feelsLike: string; wind: string; precip: string | null; fog: boolean } | null;
  nextRare: { label: string; rarity: Rarity; hoursAway: number } | null;
}

export interface Sky {
  /** The sky's colour toward the sun, "#rrggbb". */
  color: string;
  /** The sun's elevation in degrees (negative below the horizon). */
  sunElevation: number;
}

export type EarnestioErrorCode = "invalid_key" | "rejected" | "unreachable";

export class EarnestioError extends Error {
  readonly code: EarnestioErrorCode;
  constructor(code: EarnestioErrorCode) {
    super(code);
    this.name = "EarnestioError";
    this.code = code;
  }
}

export const EARNESTIO_REASONS: Record<EarnestioErrorCode, string> = {
  invalid_key: "earnest.io says this key isn't valid. Check it and paste it again.",
  rejected: "earnest.io refused the call. Try again later.",
  unreachable: "earnest.io didn't answer. Try again in a minute.",
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);
const rarity = (v: unknown): Rarity | null => ((RARITIES as readonly unknown[]).includes(v) ? (v as Rarity) : null);
const HEX = /^#[0-9a-f]{6}$/i;

/** lumen-api's briefing, checked; null when its `now` isn't there. */
export function briefingOf(raw: unknown): Briefing | null {
  if (!isObj(raw) || !isObj(raw.now)) return null;
  const n = raw.now;
  const label = text(n.label, 120);
  const r = rarity(n.rarity);
  if (!label || !r) return null;
  const w = isObj(n.weather) ? n.weather : null;
  const weather =
    w && typeof w.tempC === "number" && Number.isFinite(w.tempC) && typeof w.feelsLike === "string" && typeof w.wind === "string"
      ? { tempC: Math.round(w.tempC), feelsLike: w.feelsLike.slice(0, 20), wind: w.wind.slice(0, 20), precip: text(w.precip, 20), fog: w.fog === true }
      : null;
  const nr = isObj(raw.nextRare) ? raw.nextRare : null;
  const nextLabel = nr ? text(nr.label, 120) : null;
  const nextRarity = nr ? rarity(nr.rarity) : null;
  return {
    label,
    verdict: text(n.verdict, 300) ?? "",
    rarity: r,
    observations: Array.isArray(n.observations) ? n.observations.flatMap((o) => (text(o, 200) ? [text(o, 200)!] : [])).slice(0, 3) : [],
    transition: text(n.transition, 80),
    weather,
    nextRare: nr && nextLabel && nextRarity && typeof nr.hoursAway === "number" && Number.isFinite(nr.hoursAway) ? { label: nextLabel, rarity: nextRarity, hoursAway: nr.hoursAway } : null,
  };
}

/** solar-api's first slot: the sun's elevation and the colour toward it; null when they aren't there. */
export function skyOf(raw: unknown): Sky | null {
  if (!isObj(raw) || !Array.isArray(raw.features)) return null;
  const props = raw.features.flatMap((f) => (isObj(f) && isObj(f.properties) ? [f.properties] : []));
  const first = typeof props[0]?.datetime === "string" ? props[0].datetime : null;
  const slot = first ? props.filter((p) => p.datetime === first) : props;
  const sun = slot.find((p) => p.featureType === "sun_dot");
  const line = slot.find((p) => p.featureType === "sun_line" || p.featureType === "sun_line_blocked");
  const color = [line?.towardSunColor, line?.gradientStart].find((c): c is string => typeof c === "string" && HEX.test(c));
  if (!sun || typeof sun.elevation !== "number" || !Number.isFinite(sun.elevation) || !color) return null;
  return { color: color.toLowerCase(), sunElevation: Math.round(sun.elevation * 10) / 10 };
}

/** The coordinates as sent: two decimals, about a kilometre (the owner's city, never finer). */
const coord = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

export function createEarnestio(d: { fetch?: Fetch; timeoutMs?: number } = {}) {
  const fetch = d.fetch ?? globalThis.fetch;
  const timeoutMs = d.timeoutMs ?? 10_000;

  async function get(url: string, key: Secret): Promise<unknown> {
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await fetch(url, { headers: { accept: "application/json", "x-api-key": key.reveal() }, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new EarnestioError("unreachable");
    }
    if (res.status === 401 || res.status === 403) throw new EarnestioError("invalid_key");
    if (res.status < 200 || res.status > 299) throw new EarnestioError(res.status >= 500 ? "unreachable" : "rejected");
    try {
      return await res.json();
    } catch {
      throw new EarnestioError("rejected");
    }
  }

  return {
    /** lumen-api's briefing for the next `hours`; null when the answer doesn't fit. */
    async briefing(key: Secret, lat: number, lon: number, hours = 12): Promise<Briefing | null> {
      return briefingOf(await get(`${LIGHT_URL}?lat=${coord(lat)}&lon=${coord(lon)}&hours=${hours}`, key));
    },
    /** The sky toward the sun now; null when solar-api's answer doesn't fit. */
    async sky(key: Secret, lat: number, lon: number): Promise<Sky | null> {
      return skyOf(await get(`${SUNMOON_URL}?lat=${coord(lat)}&lon=${coord(lon)}&hours=1&resolution=60`, key));
    },
  };
}

export type Earnestio = ReturnType<typeof createEarnestio>;
