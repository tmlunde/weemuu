// Company's numbers (docs/plans/company.md; the canvas page "Simple"): pure SQL over the tables
// that exist (task, item, agent, owner), no new counters. Owner only (company-routes.ts).
// Windows are 28 days ending now; "before" is the 28 days before that. The six bars are the same
// 28-day numbers taken at each of the last six week ends, so the last bar is the headline.
//   shipped      a task (not a trial) that ended done, by ended_at
//   asks         items of ASK_KINDS raised in the window, unless the Tech Lead answered them:
//                the times the team needed the owner. Not the hand-in (ship, result_to_review:
//                the final yes) and not the owner's own comment.
//   headline     asks ÷ shipped
//   guards       sent back: hand-ins (ship, result_to_review) answered No ÷ hand-ins answered,
//                by answered_at
//                fix-ups: tasks shipped in the 28 days ending 14 days ago whose ref appears in a
//                later task's title or goal within 14 days of shipping ÷ those tasks
//                after hours: asks the owner answered outside their hours (Mon–Fri,
//                owner.hours_start to hours_end, in owner.time_zone, else the server's) ÷ asks
//                the owner answered
//   trips        TRIP below: enough cases now and before, above the floor, worse by the margin
//   ready        3 tasks shipped, ever; before that Company shows day one
//   acts         where each Weemuu acts on the culture map, from its last 28 days (actsAt below)
//   a Weemuu     its way's own number over four 28-day periods (agent below); 3 shipped first
//   week         Your week: the last 7 days in the owner's zone, shipped, asks per day (open
//                outside hours), the worst tripped guard; the same week on Telegram, Monday 08:00
//   noticed      at most one card: the worst tripped guard; else a team of one way whose ideas
//                ran past what it shipped. Dismissed per kind and week (owner.company_dismissed).
import type pg from "pg";
import { roleById } from "../roles.ts";
import { CompanyError } from "./company.ts";
import { isWay, tidyStyles, type Style, type Way } from "./culture.ts";

export const DAY = 86_400_000;
export const WINDOW_DAYS = 28;
/** Fix-ups look this far after a ship, so their window ends this many days ago. */
export const FIX_DAYS = 14;
/** Days to ready: this many tasks shipped, ever. */
export const READY_AFTER = 3;
/** The kinds of ask that pull the owner in (lean/items.ts ITEM_KINDS). */
export const ASK_KINDS = ["question", "plan", "design_plan", "design_pick", "access", "change", "stuck"] as const;
/** A hand-in's ask: Ship's yes, or a result to review (lean/ship.ts raiseReview). */
export const HAND_IN_KINDS = ["ship", "result_to_review"] as const;

/**
 * When a guard trips: at least `min` cases now and in the 28 days before (else there's nothing
 * to compare), the rate now at least `floor`, and at least `margin` worse than before.
 * 4 of 10 sent back after 1 of 9: 40 % ≥ 20 %, 29 points worse: trips. 2 of 10 after 0 of 10:
 * 20 % is the floor but only 20 points worse: trips. 1 of 10 after 0 of 10: under the floor.
 */
export const TRIP = { min: 5, floor: 0.2, margin: 0.15 } as const;

export interface Rate {
  /** The cases that count against it (sent back, fixed up, after hours). */
  n: number;
  /** Out of. */
  of: number;
}
export type GuardId = "sent_back" | "fix_ups" | "after_hours";
export interface Guard {
  id: GuardId;
  now: Rate;
  before: Rate;
  tripped: boolean;
}
export interface Person {
  id: string;
  name: string;
  role: string;
}
export interface TeamFace extends Person {
  way: Way | null;
}
export type Noticed =
  | { key: string; kind: "guard"; guard: GuardId; now: Rate; before: Rate; skeptic: boolean }
  | { key: string; kind: "one_way"; way: Way; size: number; ideas: { now: number; before: number }; shipped: { now: number; before: number } };

export interface CompanyOverview {
  ready: boolean;
  /** Tasks shipped, ever (day one counts up to READY_AFTER). */
  shippedEver: number;
  /** Day one: who shipped the first ones, oldest first, and who works on the next. */
  firstShipped: (Person | null)[];
  onIt: Person | null;
  /** The 28 days to now and the 28 before. */
  headline: { asks: number; shipped: number; before: { asks: number; shipped: number } };
  /** The 28 days ending at each of the last six week ends, oldest first; the last is the headline's. */
  weeks: { asks: number; shipped: number }[];
  guards: Guard[];
  noticed: Noticed | null;
  culture: Style[];
  team: TeamFace[];
  /** The last 7 local days (as Your week), for the Your week row. */
  week: { shipped: number };
}

export interface OwnerSettings {
  hours: { start: number; end: number };
  /** The zone the numbers use: the saved one, else the server's. */
  timeZone: string;
  /** Whether the owner saved one. */
  timeZoneSaved: boolean;
  weekTelegram: boolean;
}

/** Where a Weemuu acts on the culture map, in percent like lean/culture.ts STYLE_WORDS.at; null under MIN_TASKS. */
export interface Act extends TeamFace {
  tasks: number;
  at: { x: number; y: number } | null;
  /** The signals, for "How is this measured?". */
  signals: { together: number; planned: number; options: number | null };
}
/** A face shows on the map from this many tasks in the last 28 days. */
export const MIN_TASKS = 3;

/**
 * Where a Weemuu acts, a rough estimate from its last 28 days (its tasks opened or ended then,
 * not dropped, not trials). Both axes run 10 to 90 so a face never sits on the frame.
 *   x, on their own (10) ↔ together (90): 10 + 80 × together, where together is the share of its
 *     tasks whose thread asked another Weemuu (an ask_agent thread under the task's thread).
 *   y, flexible (10) ↔ stable (90): 10 + 80 × stable, where stable is the share of its tasks with
 *     a plan in steps; when it offered design picks, half of it is instead how few options it
 *     brought: 1 − clamp((options per pick − 1) ÷ 3, 0, 1) (one option: stable; four or more: flexible).
 */
export function actsAt(s: { together: number; planned: number; options: number | null }): { x: number; y: number } {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const stable = s.options === null ? clamp(s.planned) : 0.5 * clamp(s.planned) + 0.5 * (1 - clamp((s.options - 1) / 3));
  return { x: Math.round(10 + 80 * clamp(s.together)), y: Math.round(10 + 80 * stable) };
}

/** One 28-day period of a Weemuu's number: a rate (n of `of`), or a value over n samples. */
export interface Period {
  value: number | null;
  n: number;
  of: number;
}
export type MeasureId = "options" | "days" | "first_ok" | "checked" | "shipped";
/** Which number a way is judged by. */
export const MEASURE: Record<Way, MeasureId> = { explorer: "options", maker: "days", finisher: "first_ok", skeptic: "checked" };
export interface AgentNumbers extends TeamFace {
  ready: boolean;
  measure: MeasureId;
  /** Four 28-day periods, oldest first; the last ends now. */
  periods: Period[];
  /** The last 28 days, for "More numbers". */
  more: { shipped: number; sentBack: Rate; asks: number };
}

export interface WeekView {
  /** The 7 local days, the owner's zone: from and to, YYYY-MM-DD. */
  from: string;
  to: string;
  days: { date: string; inside: number; outside: number }[];
  shipped: { ref: string; title: string }[];
  needed: number;
  outside: number;
  guard: { guard: GuardId; now: Rate; before: Rate } | null;
  hours: { start: number; end: number };
  timeZone: string;
}

/** YYYY-MM-DD of `t` in the zone. */
export const localDate = (t: number, zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
/** The weekday (1 Monday … 7 Sunday) and hour of `t` in the zone. */
export function localClock(t: number, zone: string): { dow: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(t);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  return { dow: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(wd) + 1, hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0) };
}
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

const GUARD_LINE: Record<GuardId, (r: Rate) => string> = {
  sent_back: (r) => `${r.n} of ${r.of} hand-ins came back.`,
  fix_ups: (r) => `${r.n} of ${r.of} shipped tasks needed a fix.`,
  after_hours: (r) => `${r.n} of ${r.of} answers came outside your hours.`,
};

/** Your week on Telegram: three lines, the last a link (or where to look). No task names: bots aren't end-to-end encrypted. */
export function weekMessage(w: Pick<WeekView, "shipped" | "needed" | "outside" | "guard">, base: string | null): string {
  const shipped = w.shipped.length;
  const first = `Your week: ${shipped} ${shipped === 1 ? "thing" : "things"} shipped, you were needed ${w.needed === 1 ? "once" : `${w.needed} times`}.`;
  const second = w.guard ? GUARD_LINE[w.guard.guard](w.guard.now) : w.outside ? `${w.outside} ${w.outside === 1 ? "ask" : "asks"} came outside your hours.` : "Quality held.";
  const link = base && /^https?:\/\//.test(base) ? `${base.replace(/\/+$/, "")}/company.html#week` : "Open Company in Weemuu to see it.";
  return [first, second, link].join("\n");
}

/** The rule above, on its own (company-numbers.test.ts). */
export function trips(now: Rate, before: Rate): boolean {
  if (now.of < TRIP.min || before.of < TRIP.min) return false;
  const c = now.n / now.of;
  const p = before.n / before.of;
  return c >= TRIP.floor - 1e-9 && c - p >= TRIP.margin - 1e-9;
}

/** How bad a tripped guard is, to pick the one card: points worse than before. */
const worse = (g: Guard) => g.now.n / Math.max(1, g.now.of) - g.before.n / Math.max(1, g.before.of);

/** The Monday (UTC date) of the week `at` falls in: a dismissal holds for that week. */
export function weekOf(at: number): string {
  const d = new Date(at);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

const serverZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function createCompanyNumbers(d: { pool: pg.Pool; schema: string; now?: () => number; zone?: () => string }) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;
  const zone = d.zone ?? serverZone;
  const q = async <T extends pg.QueryResultRow>(sql: string, args: unknown[]) => (await pool.query<T>(sql, args)).rows;
  const one = async (sql: string, args: unknown[]) => Number((await q<{ n: number | string }>(sql, args))[0]?.n ?? 0);
  const at = (t: number) => new Date(t);
  const person = (r: { id: string | null; name: string | null; role: string | null }): Person | null => (r.id ? { id: r.id, name: r.name ?? "", role: roleById(r.role ?? "")?.label ?? r.role ?? "" } : null);

  async function owner(): Promise<{ culture: Style[]; start: number; end: number; zone: string | null; weekTelegram: boolean; dismissed: string | null }> {
    const r = (await q<{ culture: string[]; hours_start: number; hours_end: number; time_zone: string | null; week_telegram: boolean; company_dismissed: string | null }>(`SELECT culture, hours_start, hours_end, time_zone, week_telegram, company_dismissed FROM ${s}.owner`, []))[0];
    return { culture: tidyStyles(r?.culture ?? []), start: r?.hours_start ?? 8, end: r?.hours_end ?? 17, zone: r?.time_zone ?? null, weekTelegram: r?.week_telegram ?? true, dismissed: r?.company_dismissed ?? null };
  }

  const shipped = (a: number, b: number) => one(`SELECT count(*) AS n FROM ${s}.task WHERE state = 'done' AND NOT trial AND ended_at >= $1 AND ended_at < $2`, [at(a), at(b)]);
  const asks = (a: number, b: number) => one(`SELECT count(*) AS n FROM ${s}.item WHERE kind = ANY($3) AND created_at >= $1 AND created_at < $2 AND answered_by IS DISTINCT FROM 'lead'`, [at(a), at(b), ASK_KINDS]);

  async function sentBack(a: number, b: number): Promise<Rate> {
    const r = (await q<{ n: number; of: number }>(`SELECT count(*) FILTER (WHERE state = 'no')::int AS n, count(*)::int AS of FROM ${s}.item WHERE kind = ANY($3) AND state IN ('yes', 'no') AND answered_at >= $1 AND answered_at < $2`, [at(a), at(b), HAND_IN_KINDS]))[0]!;
    return { n: r.n, of: r.of };
  }

  /** Tasks shipped in [a, b) and those a later task names (title or goal) within FIX_DAYS. */
  async function fixUps(a: number, b: number): Promise<Rate> {
    const r = (await q<{ n: number; of: number }>(
      `SELECT count(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM ${s}.task u
                 WHERE u.id <> t.id AND u.created_at > t.ended_at AND u.created_at <= t.ended_at + make_interval(days => $3)
                   AND (u.title ~* ('\\m' || t.ref || '\\M') OR u.goal ~* ('\\m' || t.ref || '\\M'))))::int AS n,
              count(*)::int AS of
         FROM ${s}.task t WHERE t.state = 'done' AND NOT t.trial AND t.ended_at >= $1 AND t.ended_at < $2`,
      [at(a), at(b), FIX_DAYS],
    ))[0]!;
    return { n: r.n, of: r.of };
  }

  /** Asks the owner answered in [a, b), and those outside Mon–Fri start–end in the zone. */
  async function afterHours(a: number, b: number, o: { start: number; end: number; zone: string }): Promise<Rate> {
    const r = (await q<{ n: number; of: number }>(
      `SELECT count(*) FILTER (WHERE extract(isodow FROM answered_at AT TIME ZONE $4) > 5
                               OR extract(hour FROM answered_at AT TIME ZONE $4) < $5
                               OR extract(hour FROM answered_at AT TIME ZONE $4) >= $6)::int AS n,
              count(*)::int AS of
         FROM ${s}.item WHERE kind = ANY($3) AND answered_by = 'owner' AND answered_at >= $1 AND answered_at < $2`,
      [at(a), at(b), ASK_KINDS, o.zone, o.start, o.end],
    ))[0]!;
    return { n: r.n, of: r.of };
  }

  /** Ideas: tasks opened plus proposals raised in [a, b) (the one-way card). */
  const ideas = (a: number, b: number) =>
    one(`SELECT (SELECT count(*) FROM ${s}.task WHERE NOT trial AND created_at >= $1 AND created_at < $2) + (SELECT count(*) FROM ${s}.item WHERE kind = 'proposal' AND created_at >= $1 AND created_at < $2) AS n`, [at(a), at(b)]);

  async function team(): Promise<TeamFace[]> {
    const rows = await q<{ id: string; name: string; role: string; way: string | null }>(`SELECT id, name, role, way FROM ${s}.agent WHERE stage <> 'gone' AND lower(trim(name)) <> 'bob' ORDER BY created_at, id`, []);
    return rows.map((r) => ({ ...person(r)!, way: isWay(r.way) ? r.way : null }));
  }

  async function settings(): Promise<OwnerSettings> {
    const o = await owner();
    return { hours: { start: o.start, end: o.end }, timeZone: o.zone ?? zone(), timeZoneSaved: o.zone !== null, weekTelegram: o.weekTelegram };
  }

  async function guardsAt(t: number, o: { start: number; end: number; zone: string }): Promise<Guard[]> {
    const W = WINDOW_DAYS * DAY;
    const F = FIX_DAYS * DAY;
    const [sn, sb, fn, fb, an, ab] = await Promise.all([sentBack(t - W, t), sentBack(t - 2 * W, t - W), fixUps(t - F - W, t - F), fixUps(t - F - 2 * W, t - F - W), afterHours(t - W, t, o), afterHours(t - 2 * W, t - W, o)]);
    const g = (id: GuardId, n: Rate, b: Rate): Guard => ({ id, now: n, before: b, tripped: trips(n, b) });
    return [g("sent_back", sn, sb), g("fix_ups", fn, fb), g("after_hours", an, ab)];
  }

  /** One period [a, b) of an agent's number. */
  async function period(m: MeasureId, agentId: string, a: number, b: number): Promise<Period> {
    const args = [agentId, at(a), at(b)];
    if (m === "options") {
      const r = (await q<{ v: number | null; n: number }>(`SELECT avg(jsonb_array_length(payload -> 'options'))::float AS v, count(*)::int AS n FROM ${s}.item WHERE kind = 'design_pick' AND agent_id = $1 AND created_at >= $2 AND created_at < $3 AND jsonb_typeof(payload -> 'options') = 'array'`, args))[0]!;
      return { value: r.n ? r.v : null, n: r.n, of: r.n };
    }
    if (m === "days") {
      const r = (await q<{ v: number | null; n: number }>(
        `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t.ended_at - f.first) / 86400)::float AS v, count(*)::int AS n
           FROM ${s}.task t JOIN LATERAL (SELECT min(r.started_at) AS first FROM ${s}.run r WHERE r.task_id = t.id) f ON f.first IS NOT NULL
          WHERE t.agent_id = $1 AND t.state = 'done' AND NOT t.trial AND t.ended_at >= $2 AND t.ended_at < $3`,
        args,
      ))[0]!;
      return { value: r.n ? r.v : null, n: r.n, of: r.n };
    }
    if (m === "first_ok") {
      const r = (await q<{ n: number; of: number }>(
        `SELECT count(*) FILTER (WHERE i.state = 'yes')::int AS n, count(*)::int AS of
           FROM ${s}.plan p JOIN ${s}.task t ON t.id = p.task_id JOIN ${s}.item i ON i.id = p.item_id
          WHERE p.revision = 1 AND coalesce(p.agent_id, t.agent_id) = $1 AND i.state IN ('yes', 'no') AND p.created_at >= $2 AND p.created_at < $3`,
        args,
      ))[0]!;
      return { value: r.of ? r.n / r.of : null, n: r.n, of: r.of };
    }
    if (m === "checked") {
      // Shipped tasks (anyone's) whose thread asked this Weemuu (an ask_agent thread with it as the
      // peer) before the first hand-in, or before the task ended when there was none.
      const r = (await q<{ n: number; of: number }>(
        `SELECT count(*) FILTER (WHERE EXISTS (
                  SELECT 1 FROM ${s}.chat c WHERE t.chat_id IS NOT NULL AND c.parent_chat_id = t.chat_id AND c.peer_agent_id = $1
                     AND c.created_at < coalesce((SELECT min(i.created_at) FROM ${s}.item i WHERE i.task_ref = t.ref AND i.kind = ANY($4)), t.ended_at)))::int AS n,
                count(*)::int AS of
           FROM ${s}.task t WHERE t.state = 'done' AND NOT t.trial AND t.ended_at >= $2 AND t.ended_at < $3 AND t.agent_id IS DISTINCT FROM $1`,
        [...args, HAND_IN_KINDS],
      ))[0]!;
      return { value: r.of ? r.n / r.of : null, n: r.n, of: r.of };
    }
    const n = await one(`SELECT count(*) AS n FROM ${s}.task WHERE agent_id = $1 AND state = 'done' AND NOT trial AND ended_at >= $2 AND ended_at < $3`, args);
    return { value: n, n, of: n };
  }

  async function week(o: { to?: string } = {}): Promise<WeekView> {
    const t = now();
    const own = await owner();
    const z = own.zone ?? zone();
    const to = o.to ?? localDate(t, z);
    const from = addDays(to, -6);
    const [asksRows, shippedRows, guards] = await Promise.all([
      q<{ day: string; outside: boolean; n: number }>(
        `SELECT to_char((created_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day,
                (extract(isodow FROM created_at AT TIME ZONE $1) > 5 OR extract(hour FROM created_at AT TIME ZONE $1) < $4 OR extract(hour FROM created_at AT TIME ZONE $1) >= $5) AS outside,
                count(*)::int AS n
           FROM ${s}.item WHERE kind = ANY($6) AND answered_by IS DISTINCT FROM 'lead' AND (created_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date
          GROUP BY 1, 2`,
        [z, from, to, own.start, own.end, ASK_KINDS],
      ),
      q<{ ref: string; title: string }>(`SELECT ref, title FROM ${s}.task WHERE state = 'done' AND NOT trial AND (ended_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date ORDER BY ended_at, ref`, [z, from, to]),
      guardsAt(t, { start: own.start, end: own.end, zone: z }),
    ]);
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((date) => ({
      date,
      inside: asksRows.filter((r) => r.day === date && !r.outside).reduce((a, r) => a + r.n, 0),
      outside: asksRows.filter((r) => r.day === date && r.outside).reduce((a, r) => a + r.n, 0),
    }));
    const worst = guards.filter((g) => g.tripped).sort((a, b) => worse(b) - worse(a))[0];
    return {
      from,
      to,
      days,
      shipped: shippedRows,
      needed: days.reduce((a, d) => a + d.inside + d.outside, 0),
      outside: days.reduce((a, d) => a + d.outside, 0),
      guard: worst ? { guard: worst.id, now: worst.now, before: worst.before } : null,
      hours: { start: own.start, end: own.end },
      timeZone: z,
    };
  }

  return {
    settings,
    guardsAt,
    week,

    /** A Weemuu's own number (MEASURE by its way; shipped without one), or null for no such Weemuu. */
    async agent(id: string): Promise<AgentNumbers | null> {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const r = (await q<{ id: string; name: string; role: string; way: string | null }>(`SELECT id, name, role, way FROM ${s}.agent WHERE id = $1 AND stage <> 'gone'`, [id]))[0];
      if (!r) return null;
      const way = isWay(r.way) ? r.way : null;
      const m: MeasureId = way ? MEASURE[way] : "shipped";
      const t = now();
      const W = WINDOW_DAYS * DAY;
      const [own, checked, periods, shippedNow, sentBack, asksNow] = await Promise.all([
        one(`SELECT count(*) AS n FROM ${s}.task WHERE agent_id = $1 AND state = 'done' AND NOT trial`, [id]),
        m === "checked" ? period("checked", id, 0, t).then((p) => p.n) : Promise.resolve(0),
        Promise.all([3, 2, 1, 0].map((k) => period(m, id, t - (k + 1) * W, t - k * W))),
        one(`SELECT count(*) AS n FROM ${s}.task WHERE agent_id = $1 AND state = 'done' AND NOT trial AND ended_at >= $2`, [id, at(t - W)]),
        q<{ n: number; of: number }>(`SELECT count(*) FILTER (WHERE state = 'no')::int AS n, count(*)::int AS of FROM ${s}.item WHERE agent_id = $1 AND kind = ANY($3) AND state IN ('yes', 'no') AND answered_at >= $2`, [id, at(t - W), HAND_IN_KINDS]),
        one(`SELECT count(*) AS n FROM ${s}.item WHERE agent_id = $1 AND kind = ANY($3) AND created_at >= $2 AND answered_by IS DISTINCT FROM 'lead'`, [id, at(t - W), ASK_KINDS]),
      ]);
      return { ...person(r)!, way, ready: own + checked >= READY_AFTER, measure: m, periods, more: { shipped: shippedNow, sentBack: { n: sentBack[0]!.n, of: sentBack[0]!.of }, asks: asksNow } };
    },

    /**
     * Your week on Telegram, Monday from 08:00 in the owner's zone, once that Monday: the 7 days
     * before. Nothing when the owner turned it off or Telegram isn't paired (`send` says false).
     */
    async weekly(send: (text: string) => Promise<boolean>, base: string | null): Promise<"sent" | "not_due" | "off" | "not_paired"> {
      const t = now();
      const own = await owner();
      if (!own.weekTelegram) return "off";
      const z = own.zone ?? zone();
      const c = localClock(t, z);
      const today = localDate(t, z);
      if (c.dow !== 1 || c.hour < 8) return "not_due";
      const sent = (await q<{ d: string | null }>(`SELECT to_char(week_sent_on, 'YYYY-MM-DD') AS d FROM ${s}.owner`, []))[0]?.d ?? null;
      if (sent === today) return "not_due";
      const w = await week({ to: addDays(today, -1) });
      if (!(await send(weekMessage(w, base)))) return "not_paired";
      await pool.query(`UPDATE ${s}.owner SET week_sent_on = $1::date`, [today]);
      return "sent";
    },

    /** Each live Weemuu's place on the culture map (actsAt), or null with fewer than MIN_TASKS tasks. */
    async acts(): Promise<Act[]> {
      const t = now();
      const since = at(t - WINDOW_DAYS * DAY);
      const [members, rows] = await Promise.all([
        team(),
        q<{ agent_id: string; tasks: number; together: number; planned: number; options: number | null }>(
          `WITH mine AS (
             SELECT t.id, t.agent_id, t.chat_id FROM ${s}.task t
              WHERE t.agent_id IS NOT NULL AND NOT t.trial AND t.state <> 'dropped' AND (t.created_at >= $1 OR t.ended_at >= $1))
           SELECT m.agent_id, count(*)::int AS tasks,
                  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ${s}.chat c WHERE m.chat_id IS NOT NULL AND c.parent_chat_id = m.chat_id))::int AS together,
                  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ${s}.plan p JOIN ${s}.step st ON st.plan_id = p.id WHERE p.task_id = m.id))::int AS planned,
                  (SELECT avg(jsonb_array_length(i.payload -> 'options'))::float FROM ${s}.item i
                    WHERE i.kind = 'design_pick' AND i.agent_id = m.agent_id AND i.created_at >= $1 AND jsonb_typeof(i.payload -> 'options') = 'array') AS options
             FROM mine m GROUP BY m.agent_id`,
          [since],
        ),
      ]);
      return members.map((m) => {
        const r = rows.find((x) => x.agent_id === m.id);
        const tasks = r?.tasks ?? 0;
        const signals = { together: tasks ? (r!.together / tasks) : 0, planned: tasks ? r!.planned / tasks : 0, options: r?.options ?? null };
        return { ...m, tasks, at: tasks >= MIN_TASKS ? actsAt(signals) : null, signals };
      });
    },

    async overview(): Promise<CompanyOverview> {
      const t = now();
      const W = WINDOW_DAYS * DAY;
      const o = await owner();
      const hours = { start: o.start, end: o.end, zone: o.zone ?? zone() };
      const [ever, members, first, onIt] = await Promise.all([
        one(`SELECT count(*) AS n FROM ${s}.task WHERE state = 'done' AND NOT trial`, []),
        team(),
        q<{ id: string | null; name: string | null; role: string | null }>(`SELECT a.id, a.name, a.role FROM ${s}.task t LEFT JOIN ${s}.agent a ON a.id = t.agent_id WHERE t.state = 'done' AND NOT t.trial ORDER BY t.ended_at, t.id LIMIT ${READY_AFTER}`, []),
        q<{ id: string | null; name: string | null; role: string | null }>(`SELECT a.id, a.name, a.role FROM ${s}.task t JOIN ${s}.agent a ON a.id = t.agent_id WHERE t.state IN ('doing', 'review') AND NOT t.trial ORDER BY t.updated_at DESC LIMIT 1`, []),
      ]);
      // The Your week row counts the same 7 local days as Your week itself.
      const [aNow, sNow, aBefore, sBefore, weekShipped, guards] = await Promise.all([asks(t - W, t), shipped(t - W, t), asks(t - 2 * W, t - W), shipped(t - 2 * W, t - W), week().then((w) => w.shipped.length), guardsAt(t, hours)]);
      const weeks = await Promise.all(Array.from({ length: 6 }, (_, i) => t - (5 - i) * 7 * DAY).map(async (b) => ({ asks: await asks(b - W, b), shipped: await shipped(b - W, b) })));
      const ready = ever >= READY_AFTER;
      let noticed: Noticed | null = null;
      if (ready) {
        const tripped = guards.filter((g) => g.tripped).sort((a, b) => worse(b) - worse(a))[0];
        const live = members;
        const ways = new Set(live.map((m) => m.way));
        if (tripped) noticed = { key: `${tripped.id}:${weekOf(t)}`, kind: "guard", guard: tripped.id, now: tripped.now, before: tripped.before, skeptic: live.some((m) => m.way === "skeptic") };
        else if (live.length >= 2 && ways.size === 1 && isWay(live[0]!.way)) {
          const [iNow, iBefore] = await Promise.all([ideas(t - W, t), ideas(t - 2 * W, t - W)]);
          // The story the card tells: ideas ran past what shipped, and fewer shipped than before.
          if (sBefore > 0 && sNow < sBefore && iNow >= 2 * Math.max(1, sNow)) noticed = { key: `one_way:${weekOf(t)}`, kind: "one_way", way: live[0]!.way, size: live.length, ideas: { now: iNow, before: iBefore }, shipped: { now: sNow, before: sBefore } };
        }
        if (noticed && noticed.key === o.dismissed) noticed = null;
      }
      return {
        ready,
        shippedEver: ever,
        firstShipped: first.map(person),
        onIt: person(onIt[0] ?? { id: null, name: null, role: null }),
        headline: { asks: aNow, shipped: sNow, before: { asks: aBefore, shipped: sBefore } },
        weeks,
        guards,
        noticed,
        culture: o.culture,
        team: members,
        week: { shipped: weekShipped },
      };
    },

    /** The owner closed a noticed card: it stays closed for that kind and week. */
    async dismiss(raw: unknown): Promise<{ dismissed: string }> {
      const key = raw && typeof raw === "object" ? (raw as Record<string, unknown>).key : undefined;
      if (typeof key !== "string" || !/^(sent_back|fix_ups|after_hours|one_way):\d{4}-\d{2}-\d{2}$/.test(key)) throw new CompanyError("bad_input", "key", "Send the card's key.");
      await pool.query(`INSERT INTO ${s}.owner (id) VALUES (true) ON CONFLICT (id) DO NOTHING`);
      await pool.query(`UPDATE ${s}.owner SET company_dismissed = $1, updated_at = $2`, [key, at(now())]);
      return { dismissed: key };
    },

    /** {hours: {start, end}, timeZone, weekTelegram}: any of them. */
    async setSettings(raw: unknown): Promise<OwnerSettings> {
      const b = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
      if (!b) throw new CompanyError("bad_input", null, "Send {hours, timeZone, weekTelegram}.");
      const sets: string[] = [];
      const args: unknown[] = [];
      const add = (col: string, v: unknown) => {
        args.push(v);
        sets.push(`${col} = $${args.length}`);
      };
      if (b.hours !== undefined) {
        const h = b.hours as Record<string, unknown> | null;
        const start = h?.start;
        const end = h?.end;
        if (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) < 0 || (end as number) > 24 || (start as number) >= (end as number)) throw new CompanyError("bad_input", "hours", "Hours are whole hours, start before end, 0 to 24.");
        add("hours_start", start);
        add("hours_end", end);
      }
      if (b.timeZone !== undefined) {
        const z = b.timeZone;
        if (z !== null && (typeof z !== "string" || z.length > 64 || !(await q(`SELECT 1 FROM pg_timezone_names WHERE name = $1`, [z])).length)) throw new CompanyError("bad_input", "timeZone", "That isn't a time zone Weemuu knows.");
        add("time_zone", z);
      }
      if (b.weekTelegram !== undefined) {
        if (typeof b.weekTelegram !== "boolean") throw new CompanyError("bad_input", "weekTelegram", "weekTelegram is true or false.");
        add("week_telegram", b.weekTelegram);
      }
      if (!sets.length) throw new CompanyError("bad_input", null, "Send {hours, timeZone, weekTelegram}.");
      await pool.query(`INSERT INTO ${s}.owner (id) VALUES (true) ON CONFLICT (id) DO NOTHING`);
      args.push(at(now()));
      await pool.query(`UPDATE ${s}.owner SET ${sets.join(", ")}, updated_at = $${args.length}`, args);
      return settings();
    },
  };
}

export type CompanyNumbers = ReturnType<typeof createCompanyNumbers>;
