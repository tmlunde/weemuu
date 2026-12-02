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

export function createKnows(d: { pool: pg.Pool; schema: string; company: Pick<Company, "forRun">; lessons: Pick<LeanLessons, "forRun"> }) {
  const { pool, schema: s } = d;

  /** The project whose design system they get: their latest project chat's, else the newest project with a brand. */
  async function projectOf(agentId: string): Promise<{ id: string; name: string } | null> {
    const r = await pool.query<{ id: string; name: string }>(
      `(SELECT p.id, p.name FROM ${s}.chat c JOIN ${s}.chat_member m ON m.chat_id = c.id JOIN ${s}.project p ON p.id = c.project_id
         WHERE m.agent_id = $1 AND p.brand_id IS NOT NULL ORDER BY c.last_activity_at DESC LIMIT 1)
       UNION ALL
       (SELECT id, name FROM ${s}.project WHERE brand_id IS NOT NULL ORDER BY created_at DESC, id LIMIT 1)`,
      [agentId],
    );
    return r.rows[0] ?? null;
  }

  return {
    async forAgent(agentId: string): Promise<Knows> {
      if (!UUID.test(agentId)) throw new KnowsError();
      const a = (await pool.query<{ id: string; name: string; personality: string; values: string }>(`SELECT id, name, personality, "values" FROM ${s}.agent WHERE id = $1 AND stage <> 'gone'`, [agentId])).rows[0];
      if (!a) throw new KnowsError();
      const project = await projectOf(a.id);
      const [co, lessons] = await Promise.all([d.company.forRun(a.id, project?.id ?? null).catch(() => null), d.lessons.forRun(project?.id ?? null).catch(() => [] as string[])]);
      const p = promptParts(undefined, a, lessons, co ?? {});
      const who = [p.who, p.values, p.way, p.culture, p.keeps].filter(Boolean).join("\n\n");
      return {
        agent: { id: a.id, name: a.name },
        parts: [
          { id: "who", title: `Who ${a.name} is`, text: who || null },
          { id: "design", title: "Your design system", text: p.design || null },
          { id: "lessons", title: "The team's lessons", text: p.lessons || null },
          { id: "house", title: "The house rule", text: p.house },
          { id: "honest", title: "Honest by default", text: p.honest },
        ],
        project: p.design ? project : null,
        lessons: lessons.filter((l) => l.trim()).length,
      };
    },
  };
}

export type LeanKnows = ReturnType<typeof createKnows>;
