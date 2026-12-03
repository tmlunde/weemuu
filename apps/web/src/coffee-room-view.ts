// The coffee room (coffee-room.html; docs/plans/coffee.md C4; the canvas's Room and Ways boards),
// kept apart from the DOM: GET /api/coffee/room's shape, the light (the sun's real elevation from
// earnest.io, else the clock), the weather in the window, who comes in and when (by the day's
// activity, then by way: the finisher first, the explorer drifting in), and the timing of what's
// said (typing in proportion to the line, a short pause, a second voice sooner).
import { coffeeOf, paletteOf, weatherOf, weatherWords, type Coffee, type HomeWeather } from "./coffee-view.ts";

export type Way = "explorer" | "maker" | "finisher" | "skeptic";

export interface RoomMember {
  id: string;
  name: string;
  role: string;
  way: Way | null;
  asleep: boolean;
  arrivedAt: string | null;
}

export interface Room {
  day: string;
  open: boolean;
  team: RoomMember[];
  coffee: Coffee | null;
  weather: HomeWeather | null;
  /** The last palette the explorer made (C6): its mug is painted in it. */
  palette: string[] | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const WAYS: readonly string[] = ["explorer", "maker", "finisher", "skeptic"];

/** GET /api/coffee/room's answer, or null. Members that don't fit are left out. */
export function roomOf(v: unknown): Room | null {
  if (!isObj(v) || typeof v.day !== "string" || typeof v.open !== "boolean" || !Array.isArray(v.team)) return null;
  const team: RoomMember[] = [];
  for (const m of v.team as unknown[]) {
    if (!isObj(m) || typeof m.id !== "string" || typeof m.name !== "string" || !m.name.trim() || typeof m.asleep !== "boolean") continue;
    team.push({
      id: m.id,
      name: m.name.trim().slice(0, 100),
      role: typeof m.role === "string" ? m.role.slice(0, 100) : "",
      way: WAYS.includes(m.way as string) ? (m.way as Way) : null,
      asleep: m.asleep,
      arrivedAt: typeof m.arrivedAt === "string" && !Number.isNaN(Date.parse(m.arrivedAt)) ? m.arrivedAt : null,
    });
  }
  return { day: v.day, open: v.open, team, coffee: coffeeOf(v.coffee), weather: weatherOf(v.weather), palette: paletteOf(v.palette) };
}

export type Light = "dark" | "dawn" | "golden" | "day" | "dusk";

/** The room's light: the sun's real elevation when earnest.io gave it, else the clock's hour. */
export function lightOf(sunElevation: number | null, hour: number): Light {
  const morning = hour < 13;
  if (sunElevation !== null) {
    if (sunElevation < -6) return "dark";
    if (sunElevation < 0) return morning ? "dawn" : "dusk";
    if (sunElevation < 10) return "golden";
    return "day";
  }
  if (hour < 6 || hour >= 20) return "dark";
  if (hour < 8) return "dawn";
  if (hour >= 17) return "dusk";
  return "day";
}

export type WindowWeather = "rain" | "snow" | "fog" | "sun" | "plain";

/** What the window shows: fine slow streaks for rain, a few flakes for snow, a haze, a warm wash, or nothing. */
export function windowWeather(w: HomeWeather | null, light: Light): WindowWeather {
  if (!w) return "plain";
  const p = w.precip ?? "";
  if (/snow|sleet/.test(p)) return "snow";
  if (/rain|drizzle|shower/.test(p)) return "rain";
  if (w.fog) return "fog";
  if (light === "day" || light === "golden") return "sun";
  return "plain";
}

const LIGHT_WORDS: Record<Light, string> = { dark: "dark outside", dawn: "first light", golden: "low sun", day: "daylight", dusk: "dusk" };
const WEATHER_WORDS: Record<WindowWeather, string> = { rain: "fine rain", snow: "a few flakes", fog: "fog", sun: "a warm wash of sun", plain: "" };

/** The pill on the window ("Bergen, 6° and rain"), and what the window shows, for screen readers. */
export function windowWords(w: HomeWeather | null, light: Light): { pill: string | null; label: string } {
  const ww = windowWeather(w, light);
  const label = `The window: ${LIGHT_WORDS[light]}${WEATHER_WORDS[ww] ? `, ${WEATHER_WORDS[ww]}` : ""}`;
  return { pill: w ? weatherWords(w) : null, label };
}

/** How long after opening each comes in, in ms (reduced motion: all at once). */
const WAY_DELAY: Record<Way | "none", number> = { finisher: 0, skeptic: 0, maker: 1200, explorer: 2600, none: 600 };
const WAY_RANK: Record<Way | "none", number> = { finisher: 0, skeptic: 1, none: 2, maker: 3, explorer: 4 };

/**
 * Who stands at the counter (awake, at most `max`), in the order they came in: today's first run
 * first, then by way (the finisher in first, the skeptic already there, the explorer drifting in
 * last); each with its delay. Asleep ones (Bob, paused) are in the corner.
 */
export function arrivals(team: readonly RoomMember[], reduced: boolean, max = 4): { counter: (RoomMember & { delay: number })[]; corner: RoomMember[] } {
  const awake = team.filter((m) => !m.asleep);
  const key = (m: RoomMember) => (m.arrivedAt ? Date.parse(m.arrivedAt) : Number.MAX_SAFE_INTEGER);
  const order = [...awake].sort((a, b) => key(a) - key(b) || WAY_RANK[a.way ?? "none"] - WAY_RANK[b.way ?? "none"] || a.name.localeCompare(b.name)).slice(0, max);
  return {
    counter: order.map((m, i) => ({ ...m, delay: reduced ? 0 : Math.max(WAY_DELAY[m.way ?? "none"], i * 700) })),
    corner: team.filter((m) => m.asleep),
  };
}

/** Typing shows in proportion to the line, between 0.7 and 2.6 seconds. */
export const typingMs = (text: string) => Math.min(2600, Math.max(700, text.length * 22));

/**
 * When each line is typed and said, after everyone is in: a pause, typing, the line; the next
 * voice after a short pause. Reduced motion: every line at once, no typing.
 */
export function script<L extends { agentId: string; name: string; text: string }>(lines: readonly L[], start: number, reduced: boolean): (L & { typeAt: number; sayAt: number })[] {
  let t = start;
  return lines.map((l, i) => {
    if (reduced) return { ...l, typeAt: 0, sayAt: 0 };
    const typeAt = t + (i === 0 ? 900 : 1400);
    const sayAt = typeAt + typingMs(l.text);
    t = sayAt;
    return { ...l, typeAt, sayAt };
  });
}

/** The quiet room's one line: nothing said yet, or the machine is closed (evening, weekend, off). */
export const quietWords = (r: Room): string => (r.open ? "Nothing said yet today. They're just here." : "The machine is quiet now: it speaks on your work days, within your hours.");

// ---- Talking in the room (the composer, C3 in the room): the coffee chat's messages as moments.

/** What the room plays for one new message of its coffee chat: a line, a face, a pass, or a quiet note. */
export type Moment =
  | { kind: "line"; agentId: string; name: string; text: string }
  | { kind: "face"; agentId: string; name: string; state: "happy" | "surprised"; words: string }
  | { kind: "pass"; agentId: string; name: string; words: string }
  | { kind: "note"; text: string };

type ChatMessage = { id: string; author: string; kind: string; text: string; agent: { id: string; name: string } | null };

/**
 * The messages not played yet, as moments, in order. The owner's own lines are already in the room
 * (said as they're sent), so they're marked seen and skipped; stop lines and asks aren't small talk.
 */
export function momentsOf(messages: readonly ChatMessage[], seen: Set<string>): Moment[] {
  const out: Moment[] = [];
  for (const m of messages) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    if (m.author === "agent" && m.agent) {
      if (m.kind === "reaction") out.push({ kind: "face", agentId: m.agent.id, name: m.agent.name, state: m.text === "surprised" ? "surprised" : "happy", words: m.text === "surprised" ? `${m.agent.name} looks surprised` : m.text === "nod" ? `${m.agent.name} nods` : `${m.agent.name} boings: happy` });
      else if (m.kind === "pass") out.push({ kind: "pass", agentId: m.agent.id, name: m.agent.name, words: `${m.agent.name} passes, and sips` });
      else if (m.kind === "text" && m.text.trim()) out.push({ kind: "line", agentId: m.agent.id, name: m.agent.name, text: m.text });
    } else if (m.author === "weemuu" && m.kind === "note" && m.text.trim()) out.push({ kind: "note", text: m.text });
  }
  return out;
}

/** The room keeps listening while a reply may still come: a few quiet looks after the last change, at most a minute and a half. */
export const LISTEN = { everyMs: 1200, quietLooks: 4, maxMs: 90_000 } as const;
