// The people on a project (migration 110 project_person): the owner and admins put
// team members (lean.member, not Weemuus) on a project and take them off. A member or admin then
// sees that project, its tasks on Work and the threads of both (who-may.ts projectWhere,
// threadWhere). Who may change the list is who-may.ts's (admin and up); who may see a project's
// list is whoever may open the project.
import type pg from "pg";
import { projectWhere, type Who } from "./who-may.ts";

export class PeopleError extends Error {
  readonly code: "not_found" | "bad_input";
  constructor(code: PeopleError["code"], message?: string) {
    super(message ?? code);
    this.name = "PeopleError";
    this.code = code;
  }
}

export interface ProjectPerson {
  id: string;
  name: string;
  role: "admin" | "member";
  addedAt: string;
}
export interface ProjectPeople {
  people: ProjectPerson[];
  /** Team members not on it yet, to add (for whoever may change the list; empty for anyone else). */
  team: { id: string; name: string; role: "admin" | "member" }[];
  /** Whoever asks may add and take off people here. */
  canEdit: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createProjectPeople(d: { pool: pg.Pool; schema: string }) {
  const s = d.schema;
  const q = <R extends pg.QueryResultRow>(sql: string, args: unknown[] = []) => d.pool.query<R>(sql, args).then((r) => r.rows);

  /** The projects `who` is on; null: every project (the owner). */
  async function projectsOf(who: Who): Promise<Set<string> | null> {
    if (who.role === "owner") return null;
    const args: unknown[] = [];
    return new Set((await q<{ id: string }>(`SELECT p.id FROM ${s}.project p WHERE ${projectWhere(who, args, { schema: s, id: "p.id" })}`, args)).map((r) => r.id));
  }

  /** Whether `who` may open this project (a project they aren't on answers not_found). */
  async function mayOpen(who: Who, projectId: string): Promise<boolean> {
    if (!UUID.test(projectId)) return false;
    const args: unknown[] = [projectId];
    return (await q(`SELECT 1 FROM ${s}.project p WHERE p.id = $1 AND ${projectWhere(who, args, { schema: s, id: "p.id" })}`, args)).length > 0;
  }

  async function list(projectId: string, who: Who): Promise<ProjectPeople> {
    if (!(await mayOpen(who, projectId))) throw new PeopleError("not_found");
    const people = await q<{ id: string; name: string; role: "admin" | "member"; added_at: Date }>(
      `SELECT m.id, m.name, m.role, pp.added_at FROM ${s}.project_person pp JOIN ${s}.member m ON m.id = pp.member_id
        WHERE pp.project_id = $1 AND m.removed_at IS NULL ORDER BY pp.added_at, m.name`,
      [projectId],
    );
    const canEdit = who.role !== "member";
    const team = canEdit
      ? await q<{ id: string; name: string; role: "admin" | "member" }>(
          `SELECT m.id, m.name, m.role FROM ${s}.member m
            WHERE m.removed_at IS NULL AND m.role <> 'owner' AND NOT EXISTS (SELECT 1 FROM ${s}.project_person pp WHERE pp.project_id = $1 AND pp.member_id = m.id)
            ORDER BY lower(m.name), m.id`,
          [projectId],
        )
      : [];
    return { people: people.map((p) => ({ id: p.id, name: p.name, role: p.role, addedAt: p.added_at.toISOString() })), team, canEdit };
  }

  /** Puts a team member on the project (again: no change). The owner is on every project already. */
  async function add(projectId: string, memberId: string, by: Who): Promise<ProjectPeople> {
    if (!(await mayOpen(by, projectId))) throw new PeopleError("not_found");
    if (!UUID.test(memberId)) throw new PeopleError("bad_input");
    const m = (await q<{ role: string }>(`SELECT role FROM ${s}.member WHERE id = $1 AND removed_at IS NULL`, [memberId]))[0];
    if (!m || m.role === "owner") throw new PeopleError("bad_input", "Only a member or an admin of the team can be put on a project.");
    await q(`INSERT INTO ${s}.project_person (project_id, member_id, added_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [projectId, memberId, by.memberId]);
    return list(projectId, by);
  }

  /** Takes someone off the project: its threads and tasks are no longer theirs to see (their own threads stay). */
  async function remove(projectId: string, memberId: string, by: Who): Promise<ProjectPeople> {
    if (!(await mayOpen(by, projectId))) throw new PeopleError("not_found");
    if (!UUID.test(memberId)) throw new PeopleError("bad_input");
    await q(`DELETE FROM ${s}.project_person WHERE project_id = $1 AND member_id = $2`, [projectId, memberId]);
    return list(projectId, by);
  }

  return { projectsOf, mayOpen, list, add, remove };
}

export type LeanPeople = ReturnType<typeof createProjectPeople>;
