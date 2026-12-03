// What a Weemuu always knows (H3; hire.html's Hired screen and weemuu.html): the parts of every
// run's system prompt (runs/skills.ts promptParts), read-only, from the same functions the runner
// uses (company.forRun, lessons.forRun), so the page never says something the run doesn't.
//   who      who they are, what they value, how they think, the culture, what they keep
//   design   the design system of the project they last talked in (else the newest with one), or none
//   lessons  the lessons in use, and how many
//   house    the house rule
//   honest   honest by default
import type pg from "pg";
import { promptParts } from "../runs/skills.ts";
import type { Company } from "./company.ts";
import type { LeanLessons } from "./lessons.ts";

export interface KnowsPart {
  id: "who" | "design" | "lessons" | "house" | "honest";
  /** The row's words: "Who Isa is". */
  title: string;
  /** The words the run reads; null when there are none yet (no design system). */
  text: string | null;
}
export interface Knows {
  agent: { id: string; name: string };
  parts: KnowsPart[];
  /** The project the design system comes from; null when none has one. */
  project: { id: string; name: string } | null;
  /** How many design systems they work under (one per main project with one). */
  designs: number;
  lessons: number;
}

export class KnowsError extends Error {
  readonly code = "not_found" as const;
  constructor() {
    super("not_found");
    this.name = "KnowsError";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAX_SYSTEMS = 6;
const DESIGN_HEAD = "Each run uses its own project's design system (use it; don't invent new colours, type or components). Yours:";

export function createKnows(d: { pool: pg.Pool; schema: string; company: Pick<Company, "forRun">; lessons: Pick<LeanLessons, "forRun"> }) {
  const { pool, schema: s } = d;

  /**
   * The design systems they work under: one project per main project, the ones they talked in first, then the rest;
   * a run gets the one of its own project (company.forRun). At most MAX_SYSTEMS.
   */
  async function projectsOf(agentId: string): Promise<{ id: string; name: string; brand: string; projects: string[] }[]> {
    const r = await pool.query<{ id: string; name: string; brand: string; projects: string[] }>(
      `WITH talked AS (
         SELECT c.project_id, max(c.last_activity_at) AS t FROM ${s}.chat c JOIN ${s}.chat_member m ON m.chat_id = c.id WHERE m.agent_id = $1 AND c.project_id IS NOT NULL GROUP BY c.project_id
       ), pick AS (
         SELECT DISTINCT ON (p.brand_id) p.id, p.name, p.brand_id, t.t FROM ${s}.project p LEFT JOIN talked t ON t.project_id = p.id
          WHERE p.brand_id IS NOT NULL ORDER BY p.brand_id, t.t DESC NULLS LAST, p.created_at DESC, p.id
       )
       SELECT pick.id, pick.name, b.name AS brand, (SELECT array_agg(x.name ORDER BY x.name) FROM ${s}.project x WHERE x.brand_id = pick.brand_id) AS projects
         FROM pick JOIN ${s}.brand b ON b.id = pick.brand_id ORDER BY pick.t DESC NULLS LAST, b.name LIMIT $2`,
      [agentId, MAX_SYSTEMS],
    );
    return r.rows;
  }

  return {
    async forAgent(agentId: string): Promise<Knows> {
      if (!UUID.test(agentId)) throw new KnowsError();
      const a = (await pool.query<{ id: string; name: string; personality: string; values: string }>(`SELECT id, name, personality, "values" FROM ${s}.agent WHERE id = $1 AND stage <> 'gone'`, [agentId])).rows[0];
      if (!a) throw new KnowsError();
      const systems = await projectsOf(a.id);
      const project = systems[0] ? { id: systems[0].id, name: systems[0].name } : null;
      const [co, lessons, others] = await Promise.all([
        d.company.forRun(a.id, project?.id ?? null).catch(() => null),
        d.lessons.forRun(project?.id ?? null).catch(() => [] as string[]),
        Promise.all(systems.map((x) => d.company.forRun(a.id, x.id).then((c) => ({ x, design: c.design ?? null })).catch(() => ({ x, design: null })))),
      ]);
      const p = promptParts(undefined, a, lessons, co ?? {});
      const found = others.filter((o): o is { x: (typeof systems)[number]; design: string } => !!o.design);
      // One design system: as the run reads it. Several: each with the projects it is for.
      const design =
        found.length > 1
          ? [DESIGN_HEAD, ...found.map((o) => `${o.x.brand} (${o.x.projects.join(", ")}):\n${o.design.split("\n").slice(1).join("\n")}`)].join("\n\n")
          : (p.design ?? null);
      const who = [p.who, p.values, p.way, p.culture, p.keeps].filter(Boolean).join("\n\n");
      return {
        agent: { id: a.id, name: a.name },
        parts: [
          { id: "who", title: `Who ${a.name} is`, text: who || null },
          { id: "design", title: found.length > 1 ? "Your design systems" : "Your design system", text: design || null },
          { id: "lessons", title: "The team's lessons", text: p.lessons || null },
          { id: "house", title: "The house rule", text: p.house },
          { id: "honest", title: "Honest by default", text: p.honest },
        ],
        project: design ? project : null,
        designs: found.length,
        lessons: lessons.filter((l) => l.trim()).length,
      };
    },
  };
}

export type LeanKnows = ReturnType<typeof createKnows>;
