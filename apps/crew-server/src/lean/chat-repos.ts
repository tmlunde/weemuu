// use_repo (docs/plans/acts.md 2): a chat's Weemuu finds the repo it needs among the ones Weemuu has
// and gets a working copy of it in the thread's own folder. It never names a folder: the copy goes
// in <chat folder>/<owner>__<name>, made by Weemuu from its own clone of the repo.
//   no repo named     the list of repos Weemuu has, with each one's project and access
//   Read or more      the copy, made once and kept; later calls give the same path
//   Off               a question in Needs you with the project's page; the copy comes on a later call
//   not Weemuu's      it says so, with the list; the owner adds a repo on a project's page
// It changes nothing on GitHub: pushing goes through `git` (acts.md 3) or hand_in.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import type { Level } from "./access.ts";
import type { LeanItems } from "./items.ts";
import { WorkError } from "./work.ts";

const REPO = /^[A-Za-z0-9_.-]{1,60}(\/[A-Za-z0-9_.-]{1,100})?$/;

export interface ChatReposDeps {
  pool: pg.Pool;
  schema: string;
  items: Pick<LeanItems, "raise">;
  /** The thread's own folder (wire/lean.ts chatWork), made if it isn't there. */
  chatFolder: (chatId: string) => Promise<string>;
  /** Makes a working copy of `repo` at `to` (a folder that isn't there yet), from Weemuu's own clone. */
  copy: (repo: string, to: string) => Promise<void>;
}

/** Where a repo's copy lives in a thread's folder: one plain name, never a path. */
export const copyName = (repo: string) => repo.toLowerCase().replace(/[^a-z0-9._-]+/g, "__");

interface RepoRow {
  full_name: string;
  pid: string;
  pname: string;
  access: Level;
}

export function createChatRepos(d: ChatReposDeps) {
  const s = d.schema;

  async function all(): Promise<RepoRow[]> {
    return (await d.pool.query<RepoRow>(
      `SELECT r.full_name, p.id AS pid, p.name AS pname, p.access FROM ${s}.repo r JOIN ${s}.project p ON p.id = r.project_id WHERE NOT p.example ORDER BY p.name, r.position`,
    )).rows;
  }

  const listLines = (rows: RepoRow[]) => (rows.length ? rows.map((r) => `- ${r.full_name} (${r.pname}, ${r.access === "off" ? "Off: asks the owner" : r.access})`).join("\n") : "(none yet)");

  /** The one repo `name` means: owner/name exactly, or a name only one repo has. */
  function find(rows: RepoRow[], name: string): RepoRow | RepoRow[] | null {
    const n = name.toLowerCase();
    const exact = rows.find((r) => r.full_name.toLowerCase() === n);
    if (exact) return exact;
    if (n.includes("/")) return null;
    const by = rows.filter((r) => r.full_name.toLowerCase().split("/")[1] === n);
    return by.length === 1 ? by[0]! : by.length ? by : null;
  }

  async function use(caller: { runId: string; agentId: string }, ctx: { chatId: string | null; taskRef: string | null }, body: Record<string, unknown>): Promise<{ message: string; shown: string; itemId?: string; path?: string }> {
    if (!ctx.chatId || ctx.taskRef) throw new WorkError("bad_state", null, "use_repo is for a conversation. A task works in its own repos (your repos list); ask for another with request_repo.");
    const raw = body.repo === undefined || body.repo === null ? "" : typeof body.repo === "string" ? body.repo.trim() : null;
    if (raw === null || (raw && (!REPO.test(raw) || raw.split("/").some((p) => /^\.+$/.test(p))))) throw new WorkError("bad_input", "repo", "repo: owner/name (such as example-org/forest-api), or its name alone, or nothing for the list.");
    const rows = await all();
    if (!raw) return { shown: `${rows.length} repos`, message: `The repos Weemuu has:\n${listLines(rows)}\nCall use_repo with one of them to get a copy to work in.` };
    const got = find(rows, raw);
    if (!got) return { shown: `${raw}: not one of Weemuu's`, message: `Weemuu doesn't have ${raw}. The repos it has:\n${listLines(rows)}\nIf you need another, tell the owner in one line which one and why: they add it to a project on its page.` };
    if (Array.isArray(got)) return { shown: `${raw}: which one?`, message: `More than one repo is called ${raw}: ${got.map((r) => r.full_name).sort().join(", ")}. Call use_repo with owner/name.` };
    if (got.access === "off") {
      const open = (await d.pool.query(`SELECT 1 FROM ${s}.item WHERE state IN ('open', 'undone') AND chat_id = $1 AND payload ? 'repoRequest' AND lower(payload->'repoRequest'->>'repo') = lower($2) LIMIT 1`, [ctx.chatId, got.full_name])).rowCount;
      if (open) return { shown: `${got.full_name}: waits for the owner`, message: `The owner has this ask already, in Needs you. End your turn: Weemuu brings you back here with their answer.` };
      const who = (await d.pool.query<{ name: string }>(`SELECT name FROM ${s}.agent WHERE id = $1`, [caller.agentId])).rows[0]?.name ?? "A Weemuu";
      const why = typeof body.why === "string" && body.why.trim() ? body.why.trim().slice(0, 600) : "";
      const item = await d.items.raise({
        kind: "question",
        title: `${who} wants to use ${got.full_name} here, but ${got.pname} is Off.`,
        why: `${why ? `${why} ` : ""}Give it Read sets ${got.pname} to Read now (Undo sets it back); to push it needs Work or Ship, on its page.`,
        agentId: caller.agentId,
        runId: caller.runId,
        chatId: ctx.chatId,
        projectId: got.pid,
        payload: { options: ["Give it Read", "Not now"], recommended: 0, level: { projectId: got.pid, option: 0, to: "read" }, link: { label: `Open ${got.pname}`, href: `/project.html?id=${encodeURIComponent(got.pid)}` }, repoRequest: { repo: got.full_name } },
      });
      return { itemId: item.id, shown: `${got.full_name}: asked you`, message: `${got.pname} is Off, so Weemuu asked the owner in Needs you to give it Read. End your turn: Weemuu brings you back here with their answer; then call use_repo again.` };
    }
    const folder = await d.chatFolder(ctx.chatId);
    const path = join(folder, copyName(got.full_name));
    if (!existsSync(join(path, ".git"))) {
      try {
        await d.copy(got.full_name, path);
      } catch (e) {
        return { shown: `${got.full_name}: couldn't copy`, message: `Weemuu couldn't copy ${got.full_name}: ${(e as Error).message.slice(0, 200)}. Its GitHub connection may not reach it; tell the owner in one line.` };
      }
      return { path, shown: `${got.full_name} at ${copyName(got.full_name)}`, message: `Your copy of ${got.full_name} (${got.pname}) is at ${path}, on its default branch, with GitHub's newest commits (every branch as origin/*). Work in it freely: branch, edit, commit, test. To push or open a pull request, use the git tool.` };
    }
    return { path, shown: `${got.full_name} at ${copyName(got.full_name)}`, message: `Your copy of ${got.full_name} is at ${path}, as you left it. It has GitHub's commits from when it was made, as origin/*; git fetch there can't reach GitHub.` };
  }

  return { use, list: async () => (await all()).map((r) => r.full_name) };
}

export type ChatRepos = ReturnType<typeof createChatRepos>;
