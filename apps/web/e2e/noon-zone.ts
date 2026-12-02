// Midday, whatever the hour: record.e2e.ts and journeys.e2e.ts check that a time from today
// prints as "HH:MM", but the shared fixtures stamp their times from the real clock ("now minus N
// minutes" when a module loads, "today at 9:04"), so just after midnight those times fall on
// yesterday and print as a date. Those fixtures can't take a fixed clock (other specs share them,
// and a worker keeps a module it has loaded once), so instead the time zone moves: these specs run,
// browser and Node alike, in the whole-hour zone where it is now about noon. Every instant stays
// what it was; only the local day around it is wide enough for both kinds of fixture time.
import { test } from "@playwright/test";

const ORIGINAL_TZ = process.env.TZ;

/** The Etc zone where it is between 11:30 and 12:30 right now (Etc/GMT-3 is UTC+3). */
export function noonZone(now = new Date()): string {
  const offset = Math.round(12 - now.getUTCHours() - now.getUTCMinutes() / 60);
  return offset === 0 ? "Etc/UTC" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

const setTZ = (zone: string | undefined) => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
};

// In a worker, before the fixtures this module is imported ahead of build their "today at 9:04".
if (process.env.TEST_WORKER_INDEX !== undefined) setTZ(noonZone());

/** Call at the top of a spec: its pages and its Node side at noon, then the zone put back. */
export function atNoon(): void {
  const zone = noonZone();
  test.use({ timezoneId: zone });
  test.beforeAll(() => setTZ(zone));
  test.afterAll(() => setTZ(ORIGINAL_TZ));
}
