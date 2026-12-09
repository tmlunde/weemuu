// Show (lean spec §1 show.html): the project as four slides and the About text. GET
// /api/projects/:id/show is one read (project, team, view counts, status, description), and the
// description is the Tech Lead's one no-tools call through the one Claude runner (run kind
// describe, so budgets count it, the budget is checked first, a sign-in refusal is noticed).
// It is written from facts Weemuu gathers itself (describe/template.ts, describe/repo-read.ts);
// only their fingerprint is kept with the text, and the facts are gathered again to draw links.
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { readRepo, type RepoRead } from "../describe/repo-read.ts";
import { jsonOf, promptInput, readDescription, SYSTEM, type DescriptionText, type Facts } from "../describe/template.ts";
import { PAUSED, type RunResult, type RunSpec } from "../runs/runner.ts";
import type { RunStore } from "../runs/store.ts";
import { atLeast, type Access } from "./access.ts";
import { architectureSummary, type Explained } from "./architecture-note.ts";
import type { SiteRow } from "./made-of.ts";
import type { LeanProjects, ProjectDetail } from "./projects.ts";
import { withRepoFiles } from "./repo-files.ts";
import { urlIn } from "../spaces/stack-doc.ts";

export class ShowError extends Error {
  readonly code: "not_found" | "busy" | "no_lead" | "access_off";
  constructor(code: ShowError["code"]) {
    super(code);
    this.name = "ShowError";
    this.code = code;
  }
}

export interface DescriptionState {
  description: { text: DescriptionText; facts: Facts; writtenAt: string; readAt: string | null; writer: { id: string; name: string }; model: string | null; trigger: string | null } | null;
  writing: boolean;
  error: string | null;
  writer: { id: string; name: string } | null;
  off: "no_lead" | null;
}

export interface ProjectStatus {
  doing: { taskId: string; title: string; agent: string | null; since: string }[];
  waiting: { count: number; first: { itemId: string; title: string } | null };
  lastDone: null;
  month: { runs: number; limit: number } | null;
}

export interface ShowDeps {
  pool: pg.Pool;
  schema: string;
  access: Access;
  projects: Pick<LeanProjects, "detail">;
  /** runs/runner.ts runClaude, and the store to read the run's output back. */
  runClaude: ((spec: RunSpec) => Promise<RunResult>) | null;
  runs: Pick<RunStore, "log"> | null;
  model: string;
  timeoutMs: number;
  withFiles?: <T>(dir: string, f: (root: string) => Promise<T>) => Promise<T>;
  readRepo?: (root: string, o: { readme: boolean }) => Promise<RepoRead>;
  log?: (line: string) => void;
  now?: () => number;
}

/** About is written again after a merge at most this often per project. */
export const REFRESH_MS = 24 * 60 * 60 * 1000;
const FACT_LIMITS = { parts: 30, servers: 10, apis: 8, dbs: 6 } as const;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const gh = (repo: string, branch: string | null, kind: "blob" | "tree", path: string) => `https://github.com/${repo}/${kind}/${encodeURIComponent(branch ?? "HEAD")}${path ? `/${path.split("/").map(encodeURIComponent).join("/")}` : ""}`;
export const fingerprint = (f: Facts): string => createHash("sha256").update(JSON.stringify({ ...f, read: { files: f.read.files } })).digest("hex").slice(0, 32);

/** The result message's text from a run's stream-json output. */
export function resultText(stdout: string): string | null {
  let out: string | null = null;
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    try {
      const m = JSON.parse(line) as { type?: unknown; result?: unknown };
      if (m.type === "result" && typeof m.result === "string") out = m.result;
    } catch {
      /* not a message */
    }
  }
  return out;
}

export function createShow(d: ShowDeps) {
  const { pool, schema: s } = d;
  const withFiles = d.withFiles ?? withRepoFiles;
  const read = d.readRepo ?? readRepo;
  const writing = new Map<string, Promise<void>>();
  const errors = new Map<string, string>();
  const factsCache = new Map<string, { key: string; facts: Facts }>();

  async function lead(): Promise<{ id: string; name: string; mode: string; model: string | null } | null> {
    return (
      (
        await pool.query<{ id: string; name: string; mode: string; model: string | null }>(
          `SELECT id, name, mode, model FROM ${s}.agent WHERE role = 'tech_lead' AND stage <> 'gone' ORDER BY (stage = 'live') DESC, created_at LIMIT 1`,
        )
      ).rows[0] ?? null
    );
  }

  /** The facts for one project: from the lean tables, and the clones when it is at Read or more. */
  async function facts(projectId: string): Promise<Facts> {
    const p = (await pool.query<{ name: string; about: string | null; brand: string | null; access: string; checked: Date | null; sources: unknown[] | null; site: SiteRow | null; owner_note: string | null; explained: Explained | null }>(
      `SELECT p.name, p.about, b.name AS brand, p.access, v.checked_at AS checked, v.sources, v.site, v.owner_note, v.explained FROM ${s}.project p LEFT JOIN ${s}.brand b ON b.id = p.brand_id
         LEFT JOIN ${s}.view v ON v.project_id = p.id AND v.kind = 'architecture' WHERE p.id = $1`,
      [projectId],
    )).rows[0];
    if (!p) throw new ShowError("not_found");
    const key = `${p.checked?.toISOString() ?? "-"}:${p.access}:${p.name}:${p.about ?? ""}:${p.owner_note ?? ""}:${p.explained?.at ?? ""}`;
    const cached = factsCache.get(projectId);
    if (cached?.key === key) return cached.facts;
    const [repos, parts, servers] = await Promise.all([
      pool.query<{ full_name: string; default_branch: string | null; dir: string | null }>(`SELECT full_name, default_branch, dir FROM ${s}.repo WHERE project_id = $1 ORDER BY position`, [projectId]),
      pool.query<{ kind: string; title: string; about: string | null; facts: { label: string; value: string }[] }>(`SELECT kind, title, about, facts FROM ${s}.part WHERE project_id = $1 AND view = 'architecture' AND state <> 'retired' ORDER BY kind, title LIMIT $2`, [projectId, FACT_LIMITS.parts]),
      pool.query<{ label: string }>(`SELECT c.label FROM ${s}.project_server ps JOIN ${s}.connection c ON c.id = ps.server_id WHERE ps.project_id = $1 ORDER BY c.label LIMIT $2`, [projectId, FACT_LIMITS.servers]),
    ]);
    const apis: Facts["apis"] = [];
    const databases: Facts["databases"] = [];
    let readme: string | null = null;
    // The repo is read only at Read or more (lean/access.ts): Off means nobody reads it.
    if (atLeast(p.access as never, "read")) {
      for (const r of repos.rows) {
        if (!r.dir) continue;
        const got = await withFiles(r.dir, (root) => read(root, { readme: readme === null })).catch(() => null);
        if (!got) continue;
        readme ??= got.readme;
        for (const a of got.apis) if (apis.length < FACT_LIMITS.apis) apis.push({ id: `a${apis.length + 1}`, title: clip(a.title, 80), repo: r.full_name, file: a.file, docs: a.spec ? { url: gh(r.full_name, r.default_branch, "blob", a.spec), from: "spec" } : null, docsPath: a.docsPath });
        for (const db of got.dbs) if (databases.length < FACT_LIMITS.dbs) databases.push({ id: `d${databases.length + 1}`, kind: db.kind, repo: r.full_name, file: db.file ?? "", url: db.file === null ? null : gh(r.full_name, r.default_branch, db.file.endsWith(".prisma") ? "blob" : "tree", db.file), tables: db.tables });
      }
    }
    const f: Facts = {
      project: { id: projectId, name: p.name, about: p.about, brand: p.brand },
      readme,
      howItRuns: atLeast(p.access as never, "read") ? architectureSummary({ site: p.site, owner_note: p.owner_note, explained: p.explained, branch: repos.rows[0]?.default_branch ?? null }) : null,
      repos: repos.rows.map((r, i) => ({ id: `r${i + 1}`, repo: r.full_name, url: `https://github.com/${r.full_name}`, branch: r.default_branch })),
      servers: servers.rows.map((x, i) => ({ id: `s${i + 1}`, label: x.label, runs: [] })),
      // The address the read found (a CNAME, say): the only web address Weemuu saw itself.
      // The address the read found (a CNAME, say), and the runs lines of the team's stack page
      // (spaces/stack-doc.ts): the web addresses the repo itself gives.
      sites: [...new Set([...(p.site?.hosting?.domain ? [`https://${p.site.hosting.domain}`] : []), ...parts.rows.flatMap((x) => (Array.isArray(x.facts) ? x.facts : []).filter((f) => f.label === "Runs at").map((f) => urlIn(f.value)).filter((u): u is string => !!u))])]
        .slice(0, 4)
        .map((url, i) => ({ id: `w${i + 1}`, url })),
      parts: parts.rows.map((x) => ({ kind: x.kind, title: clip(x.title, 80), about: x.about ? clip(x.about, 120) : null })),
      apis,
      databases,
      read: { at: p.checked?.toISOString() ?? null, files: Array.isArray(p.sources) ? p.sources.length : 0 },
    };
    factsCache.set(projectId, { key, facts: f });
    return f;
  }

  async function description(projectId: string): Promise<DescriptionState> {
    const l = await lead();
    const r = (await pool.query<{ text: DescriptionText | null; written_at: Date | null; read_at: Date | null; model: string | null; trigger: string | null; writer_id: string | null; run_id: string | null; name: string | null; error: string | null; example: boolean }>(
      `SELECT pd.text, pd.written_at, pd.read_at, pd.model, pd.trigger, pd.writer_id, pd.run_id, a.name, pd.error, p.example FROM ${s}.project_description pd JOIN ${s}.project p ON p.id = pd.project_id LEFT JOIN ${s}.agent a ON a.id = pd.writer_id WHERE pd.project_id = $1`,
      [projectId],
    )).rows[0];
    const text = r?.text && r.written_at ? { text: r.text, facts: await facts(projectId), writtenAt: r.written_at.toISOString(), readAt: r.read_at?.toISOString() ?? null, writer: { id: r.writer_id ?? "", name: r.name ?? (r.example && !r.writer_id && !r.run_id ? "Weemuu" : "The Tech Lead") }, model: r.model, trigger: r.trigger } : null;
    return { description: text, writing: writing.has(projectId), error: errors.get(projectId) ?? r?.error ?? null, writer: l ? { id: l.id, name: l.name } : null, off: l ? null : "no_lead" };
  }

  async function write(projectId: string, l: NonNullable<Awaited<ReturnType<typeof lead>>>, f: Facts, trigger: "owner" | "read" = "owner"): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "weemuu-describe-"));
    let why: string | null = null;
    let runId: string | null = null;
    try {
      // One more try when the answer leaves the template (three sentences where two fit, say):
      // the Tech Lead is told what was wrong, and the answer is still read strictly, never trimmed.
      let refused: string | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await d.runClaude!({
          agent: { id: l.id, mode: "plan", model: d.model },
          kind: "describe",
          prompt: refused ? `${promptInput(f)}\n\nYour last answer was refused: ${refused}. Answer again, within the template.` : promptInput(f),
          system: SYSTEM,
          cwd: dir,
          tools: [],
          profile: { args: ["--tools", "", "--setting-sources", ""] },
          limits: { timeoutMs: d.timeoutMs },
          mode: "plan",
        });
        runId = r.runId;
        if (r.status !== "done") {
          why = r.exitReason === PAUSED ? `${l.name} is paused. Resume them on their page.` : r.signedOut ? (r.signedOutAs === "team" ? "The team's Claude sign-in has run out. Sign in for the team in Setup." : "Claude is signed out. Sign in again in Setup.") : `It didn't finish (${r.exitReason}).`;
          return;
        }
        let out = "";
        for (let after = -1; ; ) {
          const chunks = await d.runs!.log(r.runId, after, 5000);
          if (!chunks.length) break;
          out += chunks.map((c) => c.chunk).join("");
          after = chunks.at(-1)!.seq;
        }
        const got = readDescription(jsonOf(resultText(out) ?? ""), f);
        if (!got.ok) {
          refused = got.why;
          if (attempt === 0) continue;
          why = `${l.name} couldn't write it in the short form twice (${got.why}). Try Write it again.`;
          return;
        }
        await pool.query(
          `INSERT INTO ${s}.project_description (project_id, text, fingerprint, written_at, read_at, writer_id, model, trigger, run_id, error)
           VALUES ($1, $2, $3, now(), $4, $5, $6, $8, $7, NULL)
           ON CONFLICT (project_id) DO UPDATE SET text = EXCLUDED.text, fingerprint = EXCLUDED.fingerprint, written_at = EXCLUDED.written_at, read_at = EXCLUDED.read_at,
             writer_id = EXCLUDED.writer_id, model = EXCLUDED.model, trigger = EXCLUDED.trigger, run_id = EXCLUDED.run_id, error = NULL`,
          [projectId, JSON.stringify(got.text), fingerprint(f), f.read.at, l.id, d.model, r.runId, trigger],
        );
        return;
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
      if (why) {
        errors.set(projectId, clip(why, 500));
        await pool
          .query(`INSERT INTO ${s}.project_description (project_id, error, run_id) VALUES ($1, $2, $3) ON CONFLICT (project_id) DO UPDATE SET error = EXCLUDED.error, run_id = EXCLUDED.run_id`, [projectId, clip(why, 500), runId])
          .catch(() => undefined);
      } else errors.delete(projectId);
    }
  }

  return {
    facts,
    description,
    /** Write it again: one at a time per project, through the runner. */
    async describe(projectId: string): Promise<void> {
      await d.projects.detail(projectId);
      if (writing.has(projectId)) throw new ShowError("busy");
      const l = await lead();
      if (!l || !d.runClaude || !d.runs) throw new ShowError("no_lead");
      const f = await facts(projectId);
      errors.delete(projectId);
      const job = write(projectId, l, f)
        .catch((e: unknown) => {
          errors.set(projectId, "It didn't work. Try again.");
          d.log?.(`describe ${projectId}: ${e instanceof Error ? e.message : String(e)}`);
        })
        .finally(() => writing.delete(projectId));
      writing.set(projectId, job);
    },
    /**
     * After a merge (lean/ship.ts afterMerge, with the views read again): About is written again
     * when what it was written from changed, at most once a day per project, never over one being
     * written, and only by a live Tech Lead. One no-tools run, counted like every run. Answers
     * whether it started one.
     */
    async refresh(projectId: string): Promise<boolean> {
      if (writing.has(projectId) || !d.runClaude || !d.runs) return false;
      const l = await lead();
      if (!l) return false;
      const r = (await pool.query<{ fingerprint: string | null; written_at: Date | null; example: boolean; access: string }>(`SELECT pd.fingerprint, pd.written_at, p.example, p.access FROM ${s}.project p LEFT JOIN ${s}.project_description pd ON pd.project_id = p.id WHERE p.id = $1`, [projectId])).rows[0];
      if (!r || r.example || !atLeast(r.access as never, "read")) return false;
      if (r.written_at && (d.now?.() ?? Date.now()) - r.written_at.getTime() < REFRESH_MS) return false;
      factsCache.delete(projectId);
      const f = await facts(projectId);
      if (r.fingerprint === fingerprint(f)) return false;
      const job = write(projectId, l, f, "read")
        .catch((e: unknown) => d.log?.(`describe ${projectId} after a merge: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => writing.delete(projectId));
      writing.set(projectId, job);
      return true;
    },
    settled: (projectId: string) => writing.get(projectId) ?? Promise.resolve(),
    async status(projectId: string): Promise<ProjectStatus> {
      const w = (await pool.query<{ id: string; title: string; n: string }>(`SELECT id, title, count(*) OVER ()::text AS n FROM ${s}.item WHERE project_id = $1 AND state IN ('open', 'undone') ORDER BY created_at LIMIT 1`, [projectId])).rows[0];
      // Tasks (doing, last done) come with Work (part 7). No budget.
      return { doing: [], waiting: { count: w ? Number(w.n) : 0, first: w ? { itemId: w.id, title: w.title } : null }, lastDone: null, month: null };
    },
    /** GET /api/projects/:id/show: everything the four slides and About need, in one answer. */
    async show(projectId: string): Promise<{ project: ProjectDetail; status: ProjectStatus; description: DescriptionState }> {
      const project = await d.projects.detail(projectId);
      const [status, desc] = await Promise.all([this.status(projectId), description(projectId)]);
      return { project, status, description: desc };
    },
  };
}

export type Show = ReturnType<typeof createShow>;
