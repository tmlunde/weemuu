// earnest.io's light and weather (coffee C5): the two answers checked field by field (shapes from
// lumen-api src/routes/briefing.ts and solar-api src/services/geojsonBuilder.js), and the calls:
// the key only in x-api-key, the place to two decimals, a refused key said plainly. fetch is faked.
import { describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { briefingOf, createEarnestio, EarnestioError, isRare, LIGHT_URL, skyOf, SUNMOON_URL } from "./earnestio.ts";

const BRIEFING = {
  now: {
    label: "Sun halo",
    score: 71,
    verdict: "A full 22° ring around the sun.",
    rarity: "rare",
    regime: "day",
    primary: "halo_22",
    phenomena: ["halo_22"],
    observations: ["south west (221°): a ring around the sun", "north: blue sky", "east: thin cirrus", "fourth is cut"],
    transition: "sunset in 40 min",
    weather: { tempC: 6.4, feelsLike: "cold", wind: "breezy", precip: "drizzle", fog: false },
  },
  nextRare: { datetime: "2026-12-03T15:00:00Z", label: "Pink alpenglow", rarity: "uncommon", score: 60, hoursAway: 3.5, detection: "alpenglow" },
};

const GEOJSON = {
  type: "FeatureCollection",
  properties: { observer: { lat: 60.39, lon: 5.32, elevation: 12 } },
  features: [
    { type: "Feature", geometry: { type: "Point", coordinates: [5.32, 60.39] }, properties: { featureType: "pin", datetime: "2026-12-03T08:00:00Z", elevation: 12 } },
    { type: "Feature", geometry: { type: "Point", coordinates: [5.4, 60.3] }, properties: { featureType: "sun_dot", datetime: "2026-12-03T08:00:00Z", elevation: -2.34, azimuth: 140 } },
    { type: "Feature", geometry: { type: "LineString", coordinates: [] }, properties: { featureType: "sun_line", datetime: "2026-12-03T08:00:00Z", gradientStart: "#8A949B", towardSunColor: "#D9A07A" } },
    { type: "Feature", geometry: { type: "Point", coordinates: [5.4, 60.3] }, properties: { featureType: "sun_dot", datetime: "2026-12-03T09:00:00Z", elevation: 4 } },
  ],
};

/** A real answer from lumen-api (Bergen, 3 Dec 2026, 06:06 UTC), kept as it came. */
const REAL = {"now": {"label": "Mist Veil", "score": 5, "verdict": "GO", "rarity": "everyday", "regime": "night", "primary": "fog", "phenomena": [], "observations": ["all sky: Dense fog reduces the world to layered silhouettes. Objects at different distances appear in progressively lighter grey, creating natural depth separation."], "transition": null, "weather": {"tempC": 7, "feelsLike": "cold", "wind": "calm", "precip": null, "fog": true}}, "nextRare": {"datetime": "2026-12-03T09:06:19.546Z", "label": "Golden Fog", "rarity": "legendary", "score": 8, "hoursAway": 4, "detection": "golden_fog"}};

describe("briefingOf", () => {
  it("reads a real answer", () => {
    expect(briefingOf(REAL)).toMatchObject({ label: "Mist Veil", rarity: "everyday", weather: { tempC: 7, wind: "calm", precip: null, fog: true }, nextRare: { label: "Golden Fog", rarity: "legendary", hoursAway: 4 } });
  });
  it("keeps what the coffee machine uses", () => {
    expect(briefingOf(BRIEFING)).toEqual({
      label: "Sun halo",
      verdict: "A full 22° ring around the sun.",
      rarity: "rare",
      observations: ["south west (221°): a ring around the sun", "north: blue sky", "east: thin cirrus"],
      transition: "sunset in 40 min",
      weather: { tempC: 6, feelsLike: "cold", wind: "breezy", precip: "drizzle", fog: false },
      nextRare: { label: "Pink alpenglow", rarity: "uncommon", hoursAway: 3.5 },
    });
  });
  it("leaves out what doesn't fit, and refuses an answer with no now", () => {
    expect(briefingOf({ now: { ...BRIEFING.now, weather: { tempC: "6" } }, nextRare: null })?.weather).toBeNull();
    expect(briefingOf({ now: { ...BRIEFING.now, rarity: "very" } })).toBeNull();
    expect(briefingOf({})).toBeNull();
    expect(briefingOf("nope")).toBeNull();
  });
  it("rare, legendary and mythical are rare", () => {
    expect(["everyday", "common", "uncommon", "rare", "legendary", "mythical"].map((r) => isRare(r as never))).toEqual([false, false, false, true, true, true]);
  });
});

describe("skyOf", () => {
  it("the first slot's sun and the colour toward it", () => {
    expect(skyOf(GEOJSON)).toEqual({ color: "#d9a07a", sunElevation: -2.3 });
  });
  it("falls back to the line's start colour, and refuses a shape without a sun", () => {
    const noToward = { ...GEOJSON, features: GEOJSON.features.map((f) => (f.properties.featureType === "sun_line" ? { ...f, properties: { ...f.properties, towardSunColor: "red" } } : f)) };
    expect(skyOf(noToward)?.color).toBe("#8a949b");
    expect(skyOf({ features: [GEOJSON.features[0]] })).toBeNull();
    expect(skyOf(null)).toBeNull();
  });
});

describe("createEarnestio", () => {
  const fake = (status: number, body: unknown, seen: { url: string; headers: Record<string, string> }[]) =>
    createEarnestio({
      fetch: async (url, init) => {
        seen.push({ url, headers: init.headers });
        return { status, json: async () => body };
      },
    });

  it("sends the key in x-api-key only, and the place to two decimals", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const e = fake(200, BRIEFING, seen);
    expect((await e.briefing(new Secret("egl-secret"), 60.392993, 5.324152))?.label).toBe("Sun halo");
    expect(seen[0]!.url).toBe(`${LIGHT_URL}?lat=60.39&lon=5.32&hours=12`);
    expect(seen[0]!.headers["x-api-key"]).toBe("egl-secret");
    expect(seen[0]!.url).not.toContain("egl-secret");
    const sky = fake(200, GEOJSON, seen);
    expect(await sky.sky(new Secret("egl-secret"), 60.39, 5.32)).toEqual({ color: "#d9a07a", sunElevation: -2.3 });
    expect(seen[1]!.url).toBe(`${SUNMOON_URL}?lat=60.39&lon=5.32&hours=1&resolution=60`);
  });

  it("a refused key, a broken service and no answer each say so", async () => {
    const code = async (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof EarnestioError ? e.code : "other"));
    expect(await code(fake(401, {}, []).briefing(new Secret("k"), 0, 0))).toBe("invalid_key");
    expect(await code(fake(503, {}, []).briefing(new Secret("k"), 0, 0))).toBe("unreachable");
    expect(await code(fake(400, {}, []).briefing(new Secret("k"), 0, 0))).toBe("rejected");
    const down = createEarnestio({ fetch: async () => Promise.reject(new Error("ECONNREFUSED")) });
    expect(await code(down.briefing(new Secret("k"), 0, 0))).toBe("unreachable");
  });
});
