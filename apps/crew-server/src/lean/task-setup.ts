// The setup in the brief (docs/plans/process.md §The setup in the brief; EAR-1, 8 Dec: the owner
// steps in four times). At the brief, the step's holder sends the brief with what the work needs
// (propose_setup): one Brief card, one OK, and the rest of the way asks the owner only to pick the
// design, do their own part and say Ship.
//   propose  the Brief card (kind plan, payload.setup): the brief, and its lines: the new project
//            and the repo the owner makes, the repos it reads, the site, Auto, the server changes
//            it knows of. A full task's brief hands over only after this OK (gate.ts handOver).
//   ok       the owner's OK: the setup is kept on the task and the task works in Auto (its parts
//            too, made later). The repos it reads are the task's (repo-requests.ts granted).
//   cover    a plan for a task with a setup, inside it (its owner parts check the setup's repo
//            or site, nothing else): Weemuu OKs it as covered by the brief the owner OK'd, logged,
//            and the owner can Undo it. A plan outside it is the owner's, as before. A safety rule.
//   project  the owner's part saw the setup's repo ready (repo_ready): Weemuu makes the project
//            from it (projects.create, at Ship, in the brief's main project), logged as the
//            owner's OK in the brief, and moves the task and its parts there. A safety rule.
import { stackPage } from "../spaces/stack-doc.ts";
import type pg from "pg";
import { appendInTransaction } from "../tasklog/store.ts";
import type { ItemView, LeanItems } from "./items.ts";
import { checkOf } from "./owner-checks.ts";
import { readParts, WorkError, type PlannedPart, type TaskView } from "./work.ts";

export interface TaskSetup {
  /** What done means and who does which step, in the holder's words. */
  brief: string;
  /** The new project Weemuu makes once its repo is ready, in this main project (brand) by name. */
  project: { name: string; brand: string | null } | null;
  /** The repo the owner makes (owner/name), the new project's. */
  repo: string | null;
  /** Other projects' repos the task reads and works in (owner/name). */
  reads: string[];
  /** Where it goes live, and on what. */
  site: { url: string; host: string } | null;
  /** The server changes it already knows of, in words (each still asked when it runs). */
  servers: string[];
  /** Set once Weemuu made the project. */
  projectId?: string;
}

const REPO = /^[A-Za-z0-9_.-]{1,60}\/[A-Za-z0-9_.-]{1,100}$/;
export const SETUP_MAX = { brief: 4000, reads: 12, servers: 10, line: 300 } as const;

const line = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const bad = (field: string, words: string) => new WorkError("bad_input", field, words);

/** propose_setup's input, checked; throws in words the Weemuu can act on. */
export function readSetup(body: Record<string, unknown>): TaskSetup {
  const brief = typeof body.brief === "string" ? body.brief.trim() : "";
  if (!brief || brief.length > SETUP_MAX.brief) throw bad("brief", `brief: what done means and who does which step, at most ${SETUP_MAX.brief} characters.`);
  const p = body.project && typeof body.project === "object" ? (body.project as Record<string, unknown>) : null;
  const project = p ? { name: line(p.name, 80), brand: line(p.brand, 80) } : null;
  if (p && !project?.name) throw bad("project", 'project: {"name": "earnest.io web", "brand": "earnest.io"}, the main project it goes in.');
  const repo = body.repo === undefined || body.repo === null || body.repo === "" ? null : String(body.repo).trim();
  if (repo !== null && !REPO.test(repo)) throw bad("repo", "repo: the new repo the owner makes, owner/name, such as example-org/earnestio-web.");
  if (!!project !== !!repo) throw bad(project ? "repo" : "project", "A new project comes with its new repo: send both project and repo, or neither.");
  const rawReads = body.reads === undefined ? [] : body.reads;
  if (!Array.isArray(rawReads) || rawReads.length > SETUP_MAX.reads || rawReads.some((r) => typeof r !== "string" || !REPO.test(r.trim()))) throw bad("reads", `reads: up to ${SETUP_MAX.reads} repos of other projects it reads, each owner/name.`);
  const reads = [...new Set(rawReads.map((r: string) => r.trim()))];
  const si = body.site && typeof body.site === "object" ? (body.site as Record<string, unknown>) : null;
  let site: TaskSetup["site"] = null;
  if (si) {
    const url = URL.canParse(String(si.url ?? "")) ? new URL(String(si.url)) : null;
    if (!url || url.protocol !== "https:" || url.username || url.password) throw bad("site", 'site: {"url": "https://app.earnest.io", "host": "AWS Amplify"}.');
    site = { url: url.toString(), host: line(si.host, 60) ?? "its host" };
  }
  const rawServers = body.servers === undefined ? [] : body.servers;
  if (!Array.isArray(rawServers) || rawServers.length > SETUP_MAX.servers) throw bad("servers", `servers: up to ${SETUP_MAX.servers} server changes it knows of, one line each.`);
  const servers = rawServers.map((x) => line(x, SETUP_MAX.line)).filter((x): x is string => !!x);
  return { brief, project: project as TaskSetup["project"], repo, reads, site, servers };
}

/** The setup kept on a card or a task, or null when it isn't one. */
export function setupOf(v: unknown): TaskSetup | null {
  if (!v || typeof v !== "object") return null;
  try {
    const s = readSetup(v as Record<string, unknown>);
    const id = (v as { projectId?: unknown }).projectId;
    return typeof id === "string" ? { ...s, projectId: id } : s;
  } catch {
    return null;
  }
}

/** What the Brief card lists: what the owner's one OK covers. */
export function setupLines(s: TaskSetup): string[] {
  return [
    ...(s.project && s.repo ? [`A new project, ${s.project.name}${s.project.brand ? ` in ${s.project.brand}` : ""}, from a new repo you make: ${s.repo}. Weemuu makes the project once the repo is ready, at Ship.`] : []),
    ...(s.reads.length ? [`It reads and works in: ${s.reads.join(", ")}.`] : []),
    ...(s.site ? [`It goes live at ${s.site.url}, on ${s.site.host}.`] : []),
    "The team works in Auto on this task: no Allow cards. Pushes, server changes and Ship still ask you.",
    ...s.servers.map((x) => `A server change it knows of: ${x}`),
    "A plan that stays inside this is OK'd for you, and you can undo it; anything outside it asks you.",
  ];
}

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
};

/** Null when a plan stays inside the setup; else why it doesn't, in a line. Pure. */
export function outsideSetup(setup: TaskSetup, parts: readonly PlannedPart[]): string | null {
  for (const p of parts) {
    if (p.who !== "owner") continue;
    const c = p.check ?? null;
    if (!c) return `${p.title} asks you to do something Weemuu can't check.`;
    if (c.kind === "repo_ready" && c.repo.toLowerCase() !== (setup.repo ?? "").toLowerCase()) return `${p.title} needs a repo the brief didn't name: ${c.repo}.`;
    if (c.kind === "site_up" && (!setup.site || hostOf(c.url) !== hostOf(setup.site.url))) return `${p.title} needs a site the brief didn't name: ${c.url}.`;
  }
  return null;
}

export interface TaskSetupDeps {
  pool: pg.Pool;
  schema: string;
  items: Pick<LeanItems, "raise" | "answer">;
  now?: () => number;
}

export function createTaskSetup(d: TaskSetupDeps) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;
  const log = (c: pg.PoolClient, action: string, t: { id: string; ref: string }, summary: string, details: Record<string, unknown>, who: { actorType: "owner" | "system" }) =>
    appendInTransaction(c, [{
      at: new Date(now()).toISOString(),
      actorType: who.actorType,
      actorId: who.actorType === "system" ? "weemuu" : null,
      agentId: null,
      runId: null,
      taskId: null,
      action,
      targetType: "task",
      targetId: t.ref,
      summary: summary.slice(0, 300),
      details: { taskId: t.id, ...details },
      decision: null,
      source: "crew",
      sourceId: null,
    }]);
  const tx = async <T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };

  return {
    /** propose_setup: the Brief card. Only at the brief of a whole task, by its holder. */
    async propose(t: TaskView, caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<{ item: ItemView; message: string }> {
      if (t.trial) throw new WorkError("bad_state", null, "A trial needs no setup: do it and hand it in.");
      if (t.parent) throw new WorkError("bad_state", null, `${t.ref} is a part: its setup is ${t.parent.ref}'s.`);
      if (t.state !== "doing" || t.step !== "brief") throw new WorkError("bad_state", null, `propose_setup is for the brief; ${t.ref} is at ${t.step}.`);
      if (t.setup) throw new WorkError("bad_state", null, "The owner OK'd this brief already: hand_over to design.");
      const setup = readSetup(body);
      const open = (await pool.query(`SELECT 1 FROM ${s}.item WHERE task_ref = $1 AND kind = 'plan' AND payload ? 'setup' AND state IN ('open', 'undone') LIMIT 1`, [t.ref])).rowCount;
      if (open) throw new WorkError("bad_state", null, "The owner has this brief already, in Needs you: wait for the OK.");
      const item = await d.items.raise({ kind: "plan", title: `Brief for ${t.ref}: ${t.title}`.slice(0, 300), why: setup.brief, agentId: caller.agentId, runId: caller.runId, chatId: t.chatId, projectId: t.project?.id ?? null, taskRef: t.ref, payload: { steps: setupLines(setup), setup } });
      return { item, message: `The brief for ${t.ref} is with the owner. Wait for the OK: end your turn now, and Weemuu brings you back with the answer.` };
    },

    /** The owner's OK on a Brief card: the setup is kept, and the task works in Auto. */
    async ok(item: ItemView): Promise<void> {
      const setup = setupOf(item.payload.setup);
      if (!setup || !item.taskRef) return;
      await tx(async (c) => {
        const t = (await c.query<{ id: string; ref: string }>(`UPDATE ${s}.task SET setup = $2, mode = 'auto', updated_at = $3 WHERE ref = $1 AND parent_id IS NULL AND setup IS NULL RETURNING id, ref`, [item.taskRef, JSON.stringify(setup), new Date(now())])).rows[0];
        if (!t) return;
        await log(c, "task.setup", t, `The owner OK'd the brief for ${t.ref}: ${[setup.repo ? `a new project from ${setup.repo}` : null, setup.reads.length ? `reads ${setup.reads.join(", ")}` : null, setup.site ? `live at ${setup.site.url}` : null, "in Auto"].filter(Boolean).join(", ")}`, { itemId: item.id, setup }, { actorType: "owner" });
      });
    },

    /**
     * A new plan card (items notify): true when Weemuu OK'd it as inside the task's setup. A
     * safety rule: only a plan with parts or steps for a task whose brief the owner OK'd, only
     * when outsideSetup finds nothing; answered as the owner's yes given in that brief, with the
     * brief's card named, and undone like any answer.
     */
    async cover(item: ItemView): Promise<boolean> {
      if (item.kind !== "plan" || item.state !== "open" || !item.taskRef || item.payload.setup !== undefined) return false;
      const row = (await pool.query<{ setup: unknown; brief: string | null }>(
        `SELECT t.setup, (SELECT i.id::text FROM ${s}.item i WHERE i.task_ref = t.ref AND i.kind = 'plan' AND i.payload ? 'setup' AND i.state = 'yes' ORDER BY i.answered_at DESC LIMIT 1) AS brief
           FROM ${s}.task t WHERE t.ref = $1 AND t.parent_id IS NULL`,
        [item.taskRef],
      )).rows[0];
      const setup = setupOf(row?.setup);
      if (!setup || !row?.brief) return false;
      let parts: PlannedPart[];
      try {
        parts = Array.isArray(item.payload.parts) ? readParts(item.payload.parts) : [];
      } catch {
        return false;
      }
      if (outsideSetup(setup, parts)) return false;
      await d.items.answer(item.id, { choice: "yes", note: "Inside the brief you OK'd." }, "web", { setup: { briefItemId: row.brief } });
      return true;
    },

    /** The repos a task's setup reads (repo-requests.ts granted adds them). */
    async reads(root: string): Promise<string[]> {
      return setupOf((await pool.query<{ setup: unknown }>(`SELECT setup FROM ${s}.task WHERE ref = $1 AND parent_id IS NULL`, [root])).rows[0]?.setup)?.reads ?? [];
    },

    /**
     * The owner's part saw the setup's repo ready: Weemuu makes the project from it and moves the
     * task and its parts there. Null when there is nothing to make (no new project, made already,
     * or the check was for another repo). A safety rule: only from a setup the owner OK'd, and
     * only for the repo it named, at the level the card said.
     */
    /**
     * The new repo's first commit, when it is still empty (seedFiles: a README and docs from the
     * brief): what the owner OK'd in the brief, done by Weemuu (the GitHub App), logged, and said in
     * the task's thread. A repo with a branch is left alone; no setup or no repo, nothing.
     */
    async seed(root: string, git: { seedEmpty(repo: string, files: { path: string; text: string }[], message: string): Promise<"seeded" | "not_empty"> }): Promise<"seeded" | "not_empty" | "none"> {
      const t = (await pool.query<{ id: string; ref: string; setup: unknown; chat_id: string | null }>(`SELECT id, ref, setup, chat_id FROM ${s}.task WHERE ref = $1 AND parent_id IS NULL`, [root])).rows[0];
      const setup = t ? setupOf(t.setup) : null;
      if (!t || !setup?.repo) return "none";
      const got = await git.seedEmpty(setup.repo, seedFiles(t.ref, setup), `${t.ref}: README and docs from the brief`);
      if (got !== "seeded") return got;
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        if (t.chat_id) await c.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'note', $2)`, [t.chat_id, `Weemuu made ${setup.repo}'s first commit: README.md and docs/README.md from the brief you OK'd. The team keeps both true from here.`]);
        await log(c, "task.repo_seeded", t, `Weemuu made ${setup.repo}'s first commit from ${t.ref}'s brief, as the owner OK'd it`, { repo: setup.repo, files: ["README.md", "docs/README.md"] }, { actorType: "system" });
        await c.query("COMMIT");
      } catch (e) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
      return "seeded";
    },

    async makeProject(root: string, done: ItemView, o: { create: (raw: Record<string, unknown>, by: { setup: string }) => Promise<{ projectId: string }> }): Promise<{ projectId: string; from: string | null } | null> {
      const t = (await pool.query<{ id: string; ref: string; setup: unknown; project_id: string | null; brand_id: string | null }>(
        `SELECT t.id, t.ref, t.setup, t.project_id, p.brand_id FROM ${s}.task t LEFT JOIN ${s}.project p ON p.id = t.project_id WHERE t.ref = $1 AND t.parent_id IS NULL`,
        [root],
      )).rows[0];
      const setup = setupOf(t?.setup);
      const check = checkOf(done.payload);
      if (!t || !setup?.project || !setup.repo || setup.projectId || check?.kind !== "repo_ready" || check.repo.toLowerCase() !== setup.repo.toLowerCase()) return null;
      // Through the GitHub connection the task's project uses; else the only GitHub App's.
      const conn =
        (await pool.query<{ id: string }>(`SELECT connection_id AS id FROM ${s}.repo WHERE project_id = $1 AND connection_id IS NOT NULL ORDER BY position LIMIT 1`, [t.project_id])).rows[0]?.id ??
        (await pool.query<{ id: string }>(`SELECT id FROM ${s}.connection WHERE kind = 'github_app' ORDER BY id LIMIT 1`)).rows[0]?.id;
      if (!conn) throw new Error("Weemuu has no GitHub connection to make the project through.");
      const brand = setup.project.brand ? (await pool.query<{ id: string }>(`SELECT id FROM ${s}.brand WHERE lower(name) = lower($1) LIMIT 1`, [setup.project.brand])).rows[0]?.id : undefined;
      const { projectId } = await o.create({ name: setup.project.name, repos: [setup.repo], connectionId: conn, access: "ship", brandId: brand ?? t.brand_id }, { setup: t.ref });
      await tx(async (c) => {
        const tasks = await c.query<{ chat_id: string | null }>(`UPDATE ${s}.task SET project_id = $2 WHERE id = $1 OR parent_id = $1 RETURNING chat_id`, [t.id, projectId]);
        await c.query(`UPDATE ${s}.task SET setup = setup || jsonb_build_object('projectId', $2::text) WHERE id = $1`, [t.id, projectId]);
        const chats = tasks.rows.map((r) => r.chat_id).filter((x): x is string => !!x);
        await c.query(`UPDATE ${s}.chat SET project_id = $2 WHERE id = ANY($1::uuid[]) OR parent_chat_id = ANY($1::uuid[])`, [chats, projectId]);
        await log(c, "task.moved_project", t, `${t.ref} moved to its new project ${setup.project!.name}, made from ${setup.repo} as the owner OK'd in its brief`, { projectId, from: t.project_id }, { actorType: "system" });
      });
      return { projectId, from: t.project_id };
    },
  };
}

export type TaskSetups = ReturnType<typeof createTaskSetup>;

/**
 * The first commit of the new repo an OK'd brief names (8 Dec, the owner: "they should add both
 * readme and docs"): a README and docs/README.md from the brief, so the repo has its default
 * branch and the team's parts have a folder. The team keeps both true from then on.
 */
export function seedFiles(ref: string, setup: TaskSetup): { path: string; text: string }[] {
  const name = setup.project?.name ?? setup.repo ?? ref;
  const live = setup.site ? `It goes live at ${setup.site.url}${setup.site.host ? `, on ${setup.site.host}` : ""}.` : "";
  const readme = [`# ${name}`, "", setup.brief, "", live, "", ...(setup.servers.length ? ["## Server changes it needs", "", ...setup.servers.map((x) => `- ${x}`), ""] : []), "What runs, where, and how it gets there: [docs](docs/README.md).", ""].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
  // docs/README.md is the stack page (spaces/stack-doc.ts): one block per thing that runs, fixed
  // lines only. The brief's first sentence says what it is; its reads are what it needs.
  const what = setup.brief.split(/(?<=[.!?])\s/)[0]!.replace(/\s+/g, " ").trim();
  const docs = stackPage(name, [
    {
      name,
      kind: "frontend",
      what: what.length > 160 ? `${what.slice(0, 159)}…` : what,
      runs: setup.site?.url ?? null,
      deploy: setup.site?.host ? `${setup.site.host}, from the default branch` : null,
      needs: setup.reads.map((r) => r.replace(/^[^/]+\//, "")).slice(0, 12),
      config: [],
      check: setup.site?.url ?? null,
    },
  ]);
  return [{ path: "README.md", text: readme }, { path: "docs/README.md", text: docs }];
}
