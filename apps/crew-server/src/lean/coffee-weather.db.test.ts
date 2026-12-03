// The owner's weather and light (coffee C5) over the lean tables, earnest.io faked: no reading without
// a key, a placed city or the topic; one read per 30 minutes; Home never waits (the first open
// starts a read and shows nothing yet); and rare light becomes one line, once a week, by the explorer.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Briefing, Earnestio, Sky } from "../connections/earnestio.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { Secret } from "../secret.ts";
import { createCoffee, readCoffee } from "./coffee.ts";
import { createCoffeeWeather, FRESH_MS } from "./coffee-weather.ts";

// Thursday 3 December 2026, 10:00 in Oslo.
const NOW = Date.parse("2026-12-03T09:00:00Z");
const briefing = (rarity: Briefing["rarity"] = "everyday"): Briefing => ({
  label: rarity === "everyday" ? "Grey day" : "Sun Halo",
  verdict: "",
  rarity,
  observations: rarity === "everyday" ? [] : ["south west (221°): a ring around the sun"],
  transition: null,
  weather: { tempC: 6, feelsLike: "cold", wind: "breezy", precip: "rain", fog: false },
  nextRare: null,
});
const SKY: Sky = { color: "#8a949b", sunElevation: 6.2 };

describe.skipIf(!testDatabaseUrl)("coffee weather (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let now: number;
  let calls: { what: string; lat: number; lon: number }[];
  let rarity: Briefing["rarity"];
  let hasKey: boolean;

  const earnestio: Earnestio = {
    briefing: async (_k, lat, lon) => (calls.push({ what: "briefing", lat, lon }), briefing(rarity)),
    sky: async (_k, lat, lon) => (calls.push({ what: "sky", lat, lon }), SKY),
  };
  const connections = {
    list: async () => (hasKey ? [{ id: "c1", kind: "api_key", provider: "earnestio", status: "ok" }] : []) as never,
    forOwner: async () => ({ secret: new Secret("k"), connection: {} as never }),
  };
  const weather = () => createCoffeeWeather({ pool: db.pool, schema: s, connections, earnestio, now: () => now });
  const setCoffee = (v: unknown) => db.pool.query(`UPDATE ${s}.owner SET coffee = $1`, [JSON.stringify(v)]);

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    now = NOW;
    calls = [];
    rarity = "everyday";
    hasKey = true;
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, time_zone) VALUES (true, 'T', 'Europe/Oslo')`);
    await setCoffee({ city: { name: "Bergen", lat: 60.39, lon: 5.32 } });
  });
  afterEach(async () => {
    await db.drop();
  });

  it("no reading without a key, a placed city, or the topic", async () => {
    hasKey = false;
    expect(await weather().refresh()).toBeNull();
    hasKey = true;
    await setCoffee({ city: { name: "Bergen" } });
    expect(await weather().refresh()).toBeNull();
    await setCoffee({ city: { name: "Bergen", lat: 60.39, lon: 5.32 }, topics: { city: false } });
    expect(await weather().refresh()).toBeNull();
    expect(calls).toEqual([]);
  });

  it("reads the owner's city once per 30 minutes; Home never waits", async () => {
    const w = weather();
    // The first open starts a read in the background and shows nothing yet.
    expect(await w.forHome()).toBeNull();
    await w.refresh();
    expect(calls.map((c) => [c.what, c.lat, c.lon])).toEqual([
      ["briefing", 60.39, 5.32],
      ["sky", 60.39, 5.32],
    ]);
    expect(await w.forHome()).toEqual({ city: "Bergen", tempC: 6, precip: "rain", fog: false, wind: "breezy", label: "Grey day", sky: SKY, at: new Date(NOW).toISOString() });
    now += FRESH_MS - 1000;
    await w.refresh();
    expect(calls).toHaveLength(2);
    now += 2000;
    await w.refresh();
    expect(calls).toHaveLength(4);
    // A new city is read at once, never shown with the old one's weather.
    await setCoffee({ city: { name: "Oslo", lat: 59.91, lon: 10.75 } });
    expect(await w.forHome()).toBeNull();
  });

  it("rare light: one line by the explorer, with where to look, once a week", async () => {
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('tech_lead', 'Duuni', 'live', 'finisher'), ('designer', 'Nuvi', 'live', 'explorer')`);
    const w = weather();
    const coffee = (light = true) => createCoffee({ pool: db.pool, schema: s, model: "m", timeoutMs: 1000, now: () => now, runClaude: null, runs: null, light: light ? () => w.refresh() : null });
    // An everyday sky: no light line (the week's surprise may be Nuvi's palette, C6; it never blocks the light).
    await coffee().morning();
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.coffee_day WHERE slot = 'light'`)).rows[0].n).toBe(0);
    rarity = "rare";
    now += FRESH_MS;
    expect(await coffee().morning()).toBe("made");
    const today = await readCoffee({ pool: db.pool, schema: s, now: () => now });
    expect(today?.lines.filter((l) => !l.kind).map((l) => [l.name, l.text])).toEqual([["Nuvi", "Look up: sun halo, right now. South west (221°): a ring around the sun."]]);
    // Once a week: the next day's rare light says nothing.
    now += 24 * 3_600_000 + FRESH_MS;
    expect(await coffee().morning()).toBe("quiet");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.coffee_day WHERE slot = 'light'`)).rows[0].n).toBe(1);
  });

  it("rare light says nothing when Your city is off", async () => {
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('designer', 'Nuvi', 'live', 'explorer')`);
    await setCoffee({ city: { name: "Bergen", lat: 60.39, lon: 5.32 }, topics: { city: false } });
    rarity = "legendary";
    const w = weather();
    await createCoffee({ pool: db.pool, schema: s, model: "m", timeoutMs: 1000, now: () => now, runClaude: null, runs: null, light: () => w.refresh() }).morning();
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.coffee_day`)).rows[0].n).toBe(0);
  });

  it("the week's surprise: the first snow of the season, else an anniversary, else Nuvi's palette from the sky; one a week", async () => {
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('tech_lead', 'Duuni', 'live', 'finisher'), ('designer', 'Nuvi', 'live', 'explorer')`);
    const w = weather();
    let precip = "rain";
    let firsts: { name: string; date: string }[] = [];
    const light = async () => {
      const r = await w.refresh();
      return r ? { ...r, briefing: { ...r.briefing, weather: { ...r.briefing.weather!, precip } } } : null;
    };
    const coffee = () => createCoffee({ pool: db.pool, schema: s, model: "m", timeoutMs: 1000, now: () => now, runClaude: null, runs: null, light, firstCommits: async () => firsts });
    const surprises = async () => (await db.pool.query(`SELECT day::text, lines->0->>'kind' AS kind, lines->0->>'text' AS text, lines->0->'palette' AS palette FROM ${s}.coffee_day WHERE slot = 'surprise' ORDER BY day`)).rows;
    // A rainy day with a sky: Nuvi's palette, from the sky's colour.
    await coffee().morning();
    expect(await surprises()).toEqual([{ day: "2026-12-03", kind: "palette", text: "I made a palette from today's sky over Bergen, just for fun.", palette: ["#8a949b", expect.stringMatching(/^#[0-9a-f]{6}$/), expect.stringMatching(/^#[0-9a-f]{6}$/), expect.stringMatching(/^#[0-9a-f]{6}$/)] }]);
    // The room paints the explorer's mug in it.
    const { readRoom } = await import("./coffee.ts");
    expect((await readRoom({ pool: db.pool, schema: s, now: () => now })).palette?.[0]).toBe("#8a949b");
    // Within the week, nothing more, even the first snow.
    precip = "snow";
    now += 3 * 24 * 3_600_000;
    await coffee().morning();
    expect((await surprises()).length).toBe(1);
    // A week on: the first snow of the season, by Nuvi.
    now += 5 * 24 * 3_600_000;
    await coffee().morning();
    expect((await surprises()).at(-1)).toMatchObject({ kind: "snow", text: "First snow in Bergen this winter." });
    // Snow again a week later is no news; the repo's anniversary is, by the lead.
    now += 7 * 24 * 3_600_000;
    firsts = [{ name: "earnest.io", date: "2022-12-18T10:00:00+01:00" }];
    await coffee().morning();
    expect((await surprises()).at(-1)).toMatchObject({ day: "2026-12-18", kind: "anniversary", text: "earnest.io's first commit was 4 years ago today." });
    const by = await db.pool.query(`SELECT a.name FROM ${s}.coffee_day c JOIN ${s}.agent a ON a.id = (c.lines->0->>'agentId')::uuid WHERE c.day = '2026-12-18' AND slot = 'surprise'`);
    expect(by.rows[0].name).toBe("Duuni");
  });
});
