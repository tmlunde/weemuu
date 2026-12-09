// A Weemuu can see the board (docs/plans/stuck-work.md §5). On photon, "how is @EAR-3.3 going" got
// "I can't see it": no run had a tool that shows tasks. Two ways in, both read only:
//   task_status   an agent tool in every thread and task run: a task (its own when none is named)
//                 and its parts, each with its state, step, holder, whether it runs now, its branch
//                 and last commit, what waits for the owner, and its Weemuu's last words
//   notesFor()    a turn whose words name tasks (EAR-3.3) is told their state before the words
//                 (lean/chats.ts reply), so the answer is about now, not about three days ago
// A task in an Off project is shown only to a run in that same project.
import type pg from "pg";
import type { TaskView } from "./work.ts";

/** A task's ref as people write it: EAR-1, EAR-3.3. */
export const REF = /\b([A-Z][A-Z0-9]{1,5}-\d{1,6}(?:\.\d{1,3})?)\b/g;
/** Tasks one turn's words are told about. */
const MAX_NOTED = 3;

export interface TaskStatusDeps {
  pool: pg.Pool;
  schema: string;
  work: { get(ref: string): Promise<TaskView> };
  now?: () => number;
}

export type StatusTool = { ref?: unknown };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function createTaskStatus(d: TaskStatusDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const ago = (iso: string | null) => {
    if (!iso) return "";
    const m = Math.max(0, Math.round((now() - Date.parse(iso)) / 60_000));
    return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  };

  async function find(ref: string): Promise<TaskView | null> {
    return d.work.get(ref).catch(() => null);
  }

  /** What waits for the owner on these tasks, and each one's Weemuu's last words. */
  async function around(refs: string[]): Promise<{ asks: Map<string, string[]>; said: Map<string, { body: string; at: string; name: string }> }> {
    const asks = new Map<string, string[]>();
    for (const r of (await d.pool.query<{ task_ref: string; title: string }>(`SELECT task_ref, title FROM ${s}.item WHERE task_ref = ANY($1) AND state = 'open' ORDER BY created_at`, [refs])).rows) {
      asks.set(r.task_ref, [...(asks.get(r.task_ref) ?? []), r.title]);
    }
    const said = new Map<string, { body: string; at: string; name: string }>();
    for (const r of (await d.pool.query<{ task_ref: string; body: string; at: Date; name: string }>(
      `SELECT DISTINCT ON (c.task_ref) c.task_ref, m.body, m.created_at AS at, a.name
         FROM ${s}.message m JOIN ${s}.chat c ON c.id = m.chat_id JOIN ${s}.agent a ON a.id = m.agent_id
        WHERE c.task_ref = ANY($1) AND m.author = 'agent' AND m.kind = 'text'
        ORDER BY c.task_ref, m.created_at DESC`,
      [refs],
    )).rows) {
      said.set(r.task_ref, { body: r.body, at: r.at.toISOString(), name: r.name });
    }
    return { asks, said };
  }

  function line(t: Pick<TaskView, "ref" | "title" | "state" | "step" | "running" | "stepAt"> & { agent: string | null }, asks: string[], said: { body: string; at: string; name: string } | undefined, handIn: TaskView["handIn"] | null, long: boolean): string {
    const bits = [
      `${t.ref} "${t.title}": ${t.state}`,
      t.state === "done" || t.state === "dropped" ? null : `at ${t.step} since ${ago(t.stepAt)}`,
      t.agent ? `with ${t.agent}` : "nobody has it",
      t.running ? "running now" : null,
    ].filter(Boolean);
    const out = [`- ${bits.join(", ")}`];
    if (handIn) out.push(`  handed in: ${handIn.branch ?? "no branch"}${handIn.commit ? ` at ${handIn.commit.slice(0, 9)}` : ""}${handIn.pr ? `, PR #${handIn.pr.number}` : handIn.pushedBranch ? `, pushed as ${handIn.pushedBranch}` : ", not pushed"}`);
    for (const a of asks.slice(0, 3)) out.push(`  waits for the owner: ${clip(oneLine(a), 160)}`);
    if (asks.length > 3) out.push(`  and ${asks.length - 3} more asks`);
    if (said) out.push(`  ${said.name}'s last words (${ago(said.at)}): "${clip(oneLine(said.body), long ? 400 : 200)}"`);
    return out.join("\n");
  }

  /** One task and its parts as words a Weemuu reads; null when it can't be shown to this run. */
  async function words(ref: string, viewer: { projectId: string | null }, long = true): Promise<string | null> {
    const t = await find(ref);
    if (!t || t.trial) return null;
    if (t.project && t.project.access === "off" && t.project.id !== viewer.projectId) return null;
    const refs = [t.ref, ...t.parts.map((p) => p.ref)];
    const { asks, said } = await around(refs);
    const head = line({ ...t, agent: t.agent?.name ?? null }, asks.get(t.ref) ?? [], said.get(t.ref), t.handIn, long);
    const parts: string[] = [];
    for (const p of t.parts) {
      const pv = long ? await find(p.ref) : null;
      parts.push(line({ ref: p.ref, title: p.title, state: p.state, step: p.step, running: pv?.running ?? false, stepAt: pv?.stepAt ?? t.stepAt, agent: p.agent }, asks.get(p.ref) ?? [], said.get(p.ref), pv?.handIn ?? null, long));
    }
    const top = [
      t.parent ? `(${t.ref} is a part of ${t.parent.ref} "${t.parent.title}".)` : null,
      t.project ? `Project: ${t.project.name}.` : null,
      t.waitsFor ? `It starts when ${t.waitsFor.ref} is handed in (${t.waitsFor.state}).` : null,
    ].filter(Boolean);
    return [...top, head, ...(parts.length ? [`Its parts:`, ...parts] : [])].join("\n");
  }

  return {
    /** The task_status tool (lean/task-tools.ts): the named task, or the run's own. */
    async tool(body: StatusTool, ctx: { taskRef: string | null; projectId: string | null }): Promise<{ shown: string; message: string }> {
      const raw = typeof body.ref === "string" ? body.ref.trim().toUpperCase() : "";
      const ref = raw || ctx.taskRef;
      if (!ref) return { shown: "No task named", message: "Name a task, such as EAR-1 or EAR-3.3." };
      const w = await words(ref, ctx);
      if (!w) return { shown: `No ${ref}`, message: `There is no task ${ref} you can see. Don't guess its state: say you couldn't find it.` };
      return { shown: `Looked at ${ref}`, message: `${w}\n(Weemuu's board as of now. Say it as it is: what is done, what runs, what waits for whom.)` };
    },
    /** For a turn whose words name tasks: their state now, said before the words; null when none. */
    async notesFor(text: string, viewer: { projectId: string | null; taskRef?: string | null }): Promise<string | null> {
      const refs = [...new Set([...text.matchAll(REF)].map((m) => m[1]!))].filter((r) => r !== viewer.taskRef).slice(0, MAX_NOTED);
      if (!refs.length) return null;
      const got = (await Promise.all(refs.map((r) => words(r, viewer, false)))).filter((x): x is string => !!x);
      if (!got.length) return null;
      return `(Weemuu: the tasks named below, as they are now. For more, use task_status.\n${got.join("\n")}\n)`;
    },
  };
}

export type TaskStatus = ReturnType<typeof createTaskStatus>;
