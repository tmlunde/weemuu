// request_repo. A Weemuu asks for a repo its task can't change: one question in Needs you, linked to
// the project page where it's set. A repo in no project is added there; a project that is Off is
// given Read there; another project's repo is allowed for the task here (its yes), and from its
// next turn the task has a copy of it to work in (wire/lean.ts taskRepos). Pushing it still takes
// that project's Work or Ship.
import type pg from "pg";
import { atLeast, type Level } from "./access.ts";
import type { LeanItems } from "./items.ts";
import { WorkError, type TaskView } from "./work.ts";

export function createRepoRequests(d: { pool: pg.Pool; schema: string; items: Pick<LeanItems, "raise"> }) {
  const s = d.schema;
  const root = (t: Pick<TaskView, "ref">) => t.ref.split(".")[0]!;

  /**
   * The repos the owner said yes to for a task and its parts (any answer but No or Not now), and
   * the ones its brief's setup reads (lean/task-setup.ts: the owner's OK on the Brief card).
   */
  async function granted(t: Pick<TaskView, "ref">): Promise<string[]> {
    return (await d.pool.query<{ repo: string }>(
      `SELECT DISTINCT payload->'repoRequest'->>'repo' AS repo FROM ${s}.item
        WHERE kind = 'question' AND state = 'yes' AND payload ? 'repoRequest' AND split_part(task_ref, '.', 1) = $1
          AND coalesce(answer->>'choice', '') NOT IN ('No', 'Not now')
       UNION
       SELECT jsonb_array_elements_text(setup->'reads') FROM ${s}.task WHERE ref = $1 AND parent_id IS NULL AND jsonb_typeof(setup->'reads') = 'array'`,
      [root(t)],
    )).rows.map((r) => r.repo).filter((r): r is string => !!r);
  }

  async function request(t: TaskView, caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<{ message: string }> {
    const repo = typeof body.repo === "string" ? body.repo.trim() : "";
    const why = typeof body.why === "string" ? body.why.trim().slice(0, 600) : "";
    if (!/^[A-Za-z0-9_.-]{1,60}\/[A-Za-z0-9_.-]{1,100}$/.test(repo)) throw new WorkError("bad_input", "repo", "repo: owner/name, such as example-org/forest-api.");
    if (!why) throw new WorkError("bad_input", "why", "Send why, in a line.");
    if (!t.project) throw new WorkError("bad_state", null, "A trial works in crew-sandbox only.");
    const row = (await d.pool.query<{ full_name: string; pid: string; pname: string; access: Level }>(
      `SELECT r.full_name, p.id AS pid, p.name AS pname, p.access FROM ${s}.repo r JOIN ${s}.project p ON p.id = r.project_id WHERE lower(r.full_name) = lower($1) LIMIT 1`,
      [repo],
    )).rows[0];
    if (row?.pid === t.project.id) return { message: `${row.full_name} is one of ${t.project.name}'s repos: your repos list has your copy of it.` };
    if (row && (await granted(t)).some((g) => g.toLowerCase() === row.full_name.toLowerCase())) return { message: `${row.full_name} is yours for ${root(t)} already: your next turn has a copy of it.` };
    const open = (await d.pool.query(`SELECT 1 FROM ${s}.item WHERE state IN ('open', 'undone') AND payload ? 'repoRequest' AND lower(payload->'repoRequest'->>'repo') = lower($1) AND split_part(task_ref, '.', 1) = $2 LIMIT 1`, [repo, root(t)])).rowCount;
    if (open) return { message: "The owner has this ask already, in Needs you." };
    const name = t.agent?.name ?? "A Weemuu";
    const page = (id: string, label: string) => ({ label, href: `/project.html?id=${encodeURIComponent(id)}` });
    const ask = !row
      ? { title: `${name} wants to use ${repo} for ${t.ref}: it isn't in any project yet.`, words: `${why} Add it to ${t.project.name} on its page (Made of), then answer here.`, link: page(t.project.id, `Open ${t.project.name}`), options: ["Done, it's added", "Not now"] }
      : row.access === "off"
        ? { title: `${name} wants ${row.full_name} for ${t.ref}, but ${row.pname} is Off.`, words: `${why} Give it Read sets ${row.pname} to Read now (Undo sets it back); to push a hand-in it needs Work or Ship, on its page.`, link: page(row.pid, `Open ${row.pname}`), options: ["Give it Read", "Not now"], level: { projectId: row.pid, option: 0, to: "read" } }
        : {
            title: `Let ${name} change ${row.full_name} (${row.pname}) for ${t.ref}?`,
            words: `${why} Yes gives ${root(t)} a copy of it to work in. ${atLeast(row.access, "work") ? `${row.pname} is at ${cap(row.access)}, so a hand-in is pushed.` : `To push a hand-in, ${row.pname} needs Work or Ship (it's at ${cap(row.access)}): set it on its page.`}`,
            link: page(row.pid, `Open ${row.pname}`),
            options: ["Yes, for this task", "No"],
          };
    await d.items.raise({ kind: "question", title: ask.title, why: ask.words, agentId: caller.agentId, runId: caller.runId, chatId: t.chatId, projectId: t.project.id, taskRef: t.ref, payload: { options: ask.options, recommended: 0, link: ask.link, ...("level" in ask ? { level: ask.level } : {}), repoRequest: { repo: row?.full_name ?? repo } } });
    return { message: "Asked the owner in Needs you, with where it's set. Go on with what you can do; once they say yes, your next turn has it." };
  }

  return { granted, request };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
