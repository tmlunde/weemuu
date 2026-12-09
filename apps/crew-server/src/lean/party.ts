// The release party (party.html): when a task goes live, the owner and the Weemuus who made it
// get a party. Live is a whole task (not a part, not a trial) that is done with a site in its OK'd
// setup: done after the live check (gate.ts wentLive), or done at the merge when no one could hold
// the live check (ship.ts mergeOnce). Nothing new is raised: the party reads facts that exist (the
// task, its parts, its runs and hand-ins, the owner's touches, the Ship card), and keeps one more:
// when the owner watched it (task.party_seen_at, 147), so Needs you shows it once.
// Places: the web is the site's address; the App Store and Google Play are "not yet" until stores
// are built (Phase A: placeholders only).
import type pg from "pg";
import { roleById } from "../roles.ts";
import { WorkError, type Face, type LeanWork, type TaskView } from "./work.ts";

/** How long a live task's party waits in Needs you for the owner to watch it. */
export const PARTY_WAITS_DAYS = 14;
/** The most Weemuus a party names (the stage holds eight; the credits say how many more). */
export const PARTY_TEAM_MAX = 12;

export type PlaceId = "web" | "app_store" | "google_play";
export interface PartyPlace {
  id: PlaceId;
  name: string;
  /** live: there now; not_yet: a placeholder (stores come later). */
  state: "live" | "not_yet";
  /** The address it is live at (the web only). */
  url: string | null;
  /** Who serves it ("AWS Amplify"), as the brief named it. */
  host: string | null;
}
export interface PartyWeemuu {
  id: string;
  name: string;
  /** Its role in words ("Tech Lead"). */
  role: string;
  face: Face;
  /** Gone from the team since (let go): still in the credits. */
  gone: boolean;
}
export interface PartyView {
  ref: string;
  title: string;
  project: { id: string; name: string } | null;
  /** When it went live (the task's end). */
  liveAt: string;
  places: PartyPlace[];
  /** Who worked on it, first in first. */
  team: PartyWeemuu[];
  /** More Weemuus than the team names. */
  more: number;
  /** Who asked the owner to Ship it (the Ship card's Weemuu), else the task's holder. */
  askedBy: string | null;
  /** The times the owner stepped in (work.ts touches). */
  touches: number;
  /** Its parts, but dropped ones. */
  parts: number;
  /** When the owner watched it; null until then. */
  seenAt: string | null;
}
export interface PartyWaiting {
  ref: string;
  title: string;
  project: string | null;
  liveAt: string;
  url: string;
}

export class PartyError extends Error {
  readonly code: "not_found" | "not_live";
  constructor(code: PartyError["code"]) {
    super(code);
    this.name = "PartyError";
    this.code = code;
  }
}

/** A task is live, and has a party: a whole task, not a trial, done, with a site. */
export function isLive(t: Pick<TaskView, "parent" | "trial" | "state" | "setup">): boolean {
  return !t.parent && !t.trial && t.state === "done" && !!t.setup?.site;
}

/** Where it lives: the web at its address; the stores not yet. */
export function placesOf(site: { url: string; host: string }): PartyPlace[] {
  return [
    { id: "web", name: "Web", state: "live", url: site.url, host: site.host },
    { id: "app_store", name: "App Store", state: "not_yet", url: null, host: null },
    { id: "google_play", name: "Google Play", state: "not_yet", url: null, host: null },
  ];
}

export function createParty(d: { pool: pg.Pool; schema: string; work: Pick<LeanWork, "get" | "touches"> }) {
  const s = d.schema;

  async function liveTask(ref: string): Promise<TaskView> {
    let t: TaskView;
    try {
      t = await d.work.get(ref.toUpperCase());
    } catch (e) {
      if (e instanceof WorkError && e.code === "not_found") throw new PartyError("not_found");
      throw e;
    }
    if (!isLive(t)) throw new PartyError("not_live");
    return t;
  }

  /**
   * Who worked on it: the Weemuus of its and its parts' runs and hand-ins, first in first, and their
   * holders (counted from when they last held it: a holder may have taken it late).
   */
  async function teamOf(t: TaskView): Promise<{ team: PartyWeemuu[]; more: number }> {
    const r = await d.pool.query<{ id: string; name: string; role: string; face: Face; stage: string; n: number }>(
      `WITH tree AS (SELECT id, chat_id, agent_id, coalesce(ended_at, updated_at) AS held_at FROM ${s}.task WHERE id = $1 OR parent_id = $1),
            who AS (
              SELECT agent_id, started_at AS at FROM ${s}.run WHERE task_id IN (SELECT id FROM tree) OR chat_id IN (SELECT chat_id FROM tree WHERE chat_id IS NOT NULL)
              UNION ALL SELECT agent_id, created_at FROM ${s}.hand_in WHERE task_id IN (SELECT id FROM tree) AND agent_id IS NOT NULL
              UNION ALL SELECT agent_id, held_at FROM tree WHERE agent_id IS NOT NULL
            ),
            firsts AS (SELECT agent_id, min(at) AS at FROM who GROUP BY agent_id)
       SELECT a.id, a.name, a.role, a.face, a.stage, count(*) OVER ()::int AS n
         FROM firsts f JOIN ${s}.agent a ON a.id = f.agent_id
        ORDER BY f.at, a.id LIMIT $2`,
      [t.id, PARTY_TEAM_MAX],
    );
    const team = r.rows.map((a) => ({ id: a.id, name: a.name, role: roleById(a.role)?.label ?? a.role, face: a.face, gone: a.stage === "gone" }));
    return { team, more: Math.max(0, (r.rows[0]?.n ?? 0) - team.length) };
  }

  return {
    /** One live task's party, from what is recorded. */
    async forTask(ref: string): Promise<PartyView> {
      const t = await liveTask(ref);
      const [{ team, more }, touches, asked, seen] = await Promise.all([
        teamOf(t),
        d.work.touches(t.ref),
        d.pool.query<{ name: string }>(
          `SELECT a.name FROM ${s}.item i JOIN ${s}.agent a ON a.id = i.agent_id WHERE i.task_ref = $1 AND i.kind = 'ship' AND i.state = 'yes' ORDER BY i.answered_at DESC NULLS LAST LIMIT 1`,
          [t.ref],
        ),
        d.pool.query<{ at: Date | null }>(`SELECT party_seen_at AS at FROM ${s}.task WHERE id = $1`, [t.id]),
      ]);
      const at = seen.rows[0]?.at ?? null;
      return {
        ref: t.ref,
        title: t.title,
        project: t.project ? { id: t.project.id, name: t.project.name } : null,
        liveAt: t.endedAt ?? t.updatedAt,
        places: placesOf(t.setup!.site!),
        team,
        more,
        askedBy: asked.rows[0]?.name ?? t.agent?.name ?? null,
        touches: touches.total,
        parts: t.parts.filter((p) => p.state !== "dropped").length,
        seenAt: at ? new Date(at).toISOString() : null,
      };
    },

    /** The parties the owner hasn't watched yet: tasks live in the last PARTY_WAITS_DAYS, newest first. */
    async waiting(): Promise<PartyWaiting[]> {
      const r = await d.pool.query<{ ref: string; title: string; project: string | null; ended_at: Date; url: string }>(
        `SELECT t.ref, t.title, p.name AS project, t.ended_at, t.setup->'site'->>'url' AS url
           FROM ${s}.task t LEFT JOIN ${s}.project p ON p.id = t.project_id
          WHERE t.state = 'done' AND t.parent_id IS NULL AND NOT t.trial AND t.party_seen_at IS NULL
            AND t.setup->'site'->>'url' IS NOT NULL AND t.ended_at >= now() - make_interval(days => $1)
          ORDER BY t.ended_at DESC, t.ref LIMIT 5`,
        [PARTY_WAITS_DAYS],
      );
      return r.rows.map((x) => ({ ref: x.ref, title: x.title, project: x.project, liveAt: new Date(x.ended_at).toISOString(), url: x.url }));
    },

    /** The owner watched it: it leaves Needs you. The first time counts; again changes nothing. */
    async seen(ref: string): Promise<string> {
      const t = await liveTask(ref);
      const r = await d.pool.query<{ at: Date }>(`UPDATE ${s}.task SET party_seen_at = coalesce(party_seen_at, now()) WHERE id = $1 RETURNING party_seen_at AS at`, [t.id]);
      return new Date(r.rows[0]!.at).toISOString();
    },
  };
}
export type Party = ReturnType<typeof createParty>;
