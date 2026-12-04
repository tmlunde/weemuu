// Made of (lean spec §1 project.html): a project's architecture (with where it runs, which
// absorbs map.html's "What runs where"), its data, and its design library, over the lean tables
// part, part_link, flag, view, design_item. The scan reads the repo with Weemuu's own readers
// (spaces/architecture.ts, spaces/design-read.ts: no agent, nothing spent), from the one clone
// per repo (lean/repo-files.ts), and only while the project is at Read or more.
import type pg from "pg";
import { scanRepo, readInsideBytes, type ArchScan } from "../spaces/architecture.ts";
import type { Hosting, Outside } from "../spaces/static-site.ts";
import type { Explained } from "./architecture-note.ts";
import { readDesignFiles, repoLabel, type DesignRead } from "../spaces/design-read.ts";
import { designFiles } from "../spaces/design-files.ts";
import { READ_MAX_BYTES, READ_TYPES, readType } from "../spaces/pictures.ts";
import { repoFiles } from "../connections/repo-files.ts";
import { buildMap, type Declared, type MapServer, type ProjectMap } from "../servermap/map.ts";
import type { Snapshot } from "../servermap/snapshot.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { atLeast, type Access, type Level } from "./access.ts";
import type { CheckBy } from "./checks.ts";
import { withRepoFiles } from "./repo-files.ts";
import { WEEMUU_BRAND, weemuuLibrary, type BrandLibrary } from "./library.ts";

export const VIEW_KINDS = ["architecture", "data", "designs"] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class MadeOfError extends Error {
  readonly code: "not_found" | "no_view" | "no_repo" | "access_off";
  constructor(code: MadeOfError["code"], message?: string) {
    super(message ?? code);
    this.name = "MadeOfError";
    this.code = code;
  }
}

type Person = { id: string; name: string; role: string | null };
type Fact = { label: string; value: string };
/** One item as every view draws it (the web's projects-view.ts DesignItem / LibItem). */
export interface ViewItem {
  id: string;
  state: "real" | "progress" | "retired";
  kind: string;
  title: string;
  about: string | null;
  from: "project" | "brand";
  by: Person | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  url: null;
  tasks: [];
  replaces: null;
  replacedBy: null;
  waitingForYou: boolean;
  facts: Fact[];
  versions: [];
  fromRepo: boolean;
  picture?: boolean;
  pasted?: boolean;
  links?: { to: string | null; name: string; how: "needs" | "sends" | "uses"; why: string; outside: boolean }[];
  projectId?: string | null;
  section?: string | null;
  overrides?: string | null;
  unknown?: string[];
  preview?: Record<string, unknown> | null;
  origin?: string | null;
}

export interface ViewDetail {
  project: { id: string; name: string; brand: { id: string; name: string } | null };
  kind: ViewKind;
  keeper: Person | null;
  checkedAt: string | null;
  refreshing: boolean;
  otherViews: string[];
  items: ViewItem[];
  differs: { id: string; itemId: string | null; sentence: string; raisedAt: string; source: "repo" | "keeper" }[];
  sources?: { files: string[]; partial: boolean };
  /** The architecture view's codebases, main first, each with who keeps it (lean/keeps.ts). */
  repos?: { id: string; fullName: string; keeper: { id: string; name: string } | null; checkBy: CheckBy; checkCmd: string | null }[];
  synced?: { at: string; after: string | null } | null;
  designer: Person | null;
  /** Architecture only: where each part runs, from the latest checks of the project's servers. */
  runs?: ProjectMap & { servers: { id: string; label: string; checkedAt: string | null }[] };
  /** Architecture only: how the repo is published, as its files say (spaces/static-site.ts), and the branch it publishes from. */
  site?: { hosting: (Hosting & { branch: string | null }) | null; services: Outside[] } | null;
  /** Architecture only: the owner's own words on how it runs, and the keeper's explanation (lean/architecture-note.ts). */
  note?: { text: string | null; at: string | null; explained: Explained | null; explaining: boolean; who?: { id: string; name: string } | null };
  access: Level;
  /** Designs of a project under Weemuu's own brand (the example, migration 111): that library, from code. */
  home?: BrandLibrary;
}

export type DesignRow = {
  id: string;
  brand_id: string | null;
  project_id: string | null;
  section: string | null;
  kind: string;
  title: string;
  about: string | null;
  facts: Fact[];
  preview: Record<string, unknown> | null;
  state: ViewItem["state"];
  origin: string;
  overrides: string | null;
  unknown: string[];
  source_key: string | null;
  approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
  picture: boolean;
  by_id: string | null;
  by_name: string | null;
  by_role: string | null;
};
export const DESIGN_SELECT = (s: string) => `SELECT d.id, d.brand_id, d.project_id, d.section, d.kind, d.title, d.about, d.facts, d.preview, d.state, d.origin, d.overrides, d.unknown,
         d.source_key, d.approved_at, d.created_at, d.updated_at, EXISTS (SELECT 1 FROM ${s}.design_picture p WHERE p.item_id = d.id) AS picture,
         a.id AS by_id, a.name AS by_name, a.role AS by_role
    FROM ${s}.design_item d LEFT JOIN ${s}.agent a ON a.id = d.by_agent_id`;

export function designItem(r: DesignRow): ViewItem {
  return {
    id: r.id,
    state: r.state,
    kind: r.kind,
    title: r.title,
    about: r.about,
    from: r.project_id ? "project" : "brand",
    by: r.by_id ? { id: r.by_id, name: r.by_name!, role: r.by_role } : null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    approvedAt: r.approved_at?.toISOString() ?? null,
    url: null,
    tasks: [],
    replaces: null,
    replacedBy: null,
    waitingForYou: false,
    facts: r.facts,
    versions: [],
    fromRepo: r.origin === "read",
    picture: r.picture,
    pasted: false,
    projectId: r.project_id,
    section: r.section,
    overrides: r.overrides,
    unknown: r.unknown,
    preview: r.preview,
    origin: r.origin,
  };
}

/** view.site as the architecture read stores it (migration 123). */
export type SiteRow = { hosting: Hosting | null; services: Outside[] };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export interface MadeOfDeps {
  pool: pg.Pool;
  schema: string;
  access: Access;
  now?: () => number;
  /** Reads a clone's files (lean/repo-files.ts withRepoFiles); tests pass a plain folder. */
  withFiles?: <T>(dir: string, f: (root: string) => Promise<T>) => Promise<T>;
}

export function createMadeOf(d: MadeOfDeps) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;
  const withFiles = d.withFiles ?? withRepoFiles;

  async function tx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const out = await f(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  const entry = (action: string, projectId: string, summary: string, details: Record<string, unknown>): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "system",
    actorId: "crew",
    agentId: null,
    runId: null,
    taskId: null,
    action,
    targetType: "project",
    targetId: projectId,
    summary: clip(summary, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });

  async function project(projectId: string) {
    if (!UUID.test(projectId)) throw new MadeOfError("not_found");
    const p = (
      await pool.query<{ id: string; name: string; access: Level; brand_id: string | null; brand: string | null; brand_shared: string | null; builtin: string | null }>(
        `SELECT p.id, p.name, p.access, p.brand_id, b.name AS brand, b.shared AS brand_shared, b.builtin FROM ${s}.project p LEFT JOIN ${s}.brand b ON b.id = p.brand_id WHERE p.id = $1`,
        [projectId],
      )
    ).rows[0];
    if (!p) throw new MadeOfError("not_found");
    return p;
  }

  async function repos(projectId: string) {
    return (await pool.query<{ full_name: string; dir: string | null }>(`SELECT full_name, dir FROM ${s}.repo WHERE project_id = $1 ORDER BY position`, [projectId])).rows;
  }

  /** The main repo's default branch, which a site with no deploy workflow publishes from. */
  async function mainBranch(projectId: string): Promise<string | null> {
    return (await pool.query<{ b: string | null }>(`SELECT default_branch AS b FROM ${s}.repo WHERE project_id = $1 ORDER BY position LIMIT 1`, [projectId])).rows[0]?.b ?? null;
  }

  // ---- Where it runs (map.html, folded in) --------------------------------------------------

  /** Compose services and systemd units as the architecture read found them. */
  async function declared(projectId: string): Promise<Declared[]> {
    const rows = (await pool.query<{ title: string; facts: Fact[] }>(`SELECT title, facts FROM ${s}.part WHERE project_id = $1 AND view = 'architecture' AND kind = 'service' AND state <> 'retired'`, [projectId])).rows;
    const out: Declared[] = [];
    for (const r of rows) {
      const runsAs = r.facts.find((f) => f.label === "Runs as")?.value ?? "";
      const file = r.facts.find((f) => f.label === "File")?.value ?? null;
      const image = r.facts.find((f) => f.label === "Image")?.value ?? null;
      if (runsAs.startsWith("Docker")) out.push({ kind: "compose", name: r.title, containerName: null, image, declaredIn: file ?? "" });
      else if (runsAs === "systemd") out.push({ kind: "systemd", name: r.title.replace(/\.service$/, ""), containerName: null, image: null, declaredIn: file ?? "" });
    }
    return out;
  }

  async function whereItRuns(projectId: string): Promise<NonNullable<ViewDetail["runs"]>> {
    const linked = (
      await pool.query<{ id: string; label: string; snapshot: Snapshot | null; at: Date | null; deploy_dirs: string[] }>(
        `SELECT c.id, c.label, sc.snapshot, sc.at, ps.deploy_dirs FROM ${s}.project_server ps JOIN ${s}.connection c ON c.id = ps.server_id
           LEFT JOIN LATERAL (SELECT snapshot, at FROM ${s}.server_check WHERE server_id = c.id AND kind = 'check' ORDER BY at DESC, id DESC LIMIT 1) sc ON true
          WHERE ps.project_id = $1 AND ps.checks ORDER BY c.label`,
        [projectId],
      )
    ).rows;
    const others = (await pool.query<{ server_id: string; project_id: string }>(`SELECT server_id, project_id FROM ${s}.project_server WHERE project_id <> $1 AND server_id = ANY($2::uuid[])`, [projectId, linked.map((l) => l.id)])).rows;
    const otherDeclared = new Map<string, Declared[]>();
    for (const o of others) otherDeclared.set(o.server_id, [...(otherDeclared.get(o.server_id) ?? []), ...(await declared(o.project_id))]);
    const servers: MapServer[] = linked.map((l) => ({
      id: l.id,
      label: l.label,
      snapshot: l.snapshot && typeof l.snapshot === "object" ? l.snapshot : null,
      // How far each deploy is behind main comes with the work clone's fetch (part 7); not counted yet.
      deploys: (l.deploy_dirs ?? []).map((p) => ({ path: p, commit: null, behindMain: null })),
      othersDeclare: otherDeclared.get(l.id) ?? [],
    }));
    const map = buildMap(projectId, await declared(projectId), servers);
    return { ...map, servers: linked.map((l) => ({ id: l.id, label: l.label, checkedAt: l.at?.toISOString() ?? null })) };
  }

  // ---- Reading the view ---------------------------------------------------------------------

  async function keptRepos(projectId: string): Promise<NonNullable<ViewDetail["repos"]>> {
    const r = await pool.query<{ id: string; full_name: string; kid: string | null; kname: string | null; check_by: CheckBy; check_cmd: string | null }>(
      `SELECT r.id, r.full_name, a.id AS kid, a.name AS kname, r.check_by, r.check_cmd FROM ${s}.repo r LEFT JOIN ${s}.agent a ON a.id = r.keeper_id AND a.stage = 'live' WHERE r.project_id = $1 ORDER BY r.position`,
      [projectId],
    );
    return r.rows.map((x) => ({ id: x.id, fullName: x.full_name, keeper: x.kid && x.kname ? { id: x.kid, name: x.kname } : null, checkBy: x.check_by, checkCmd: x.check_cmd }));
  }

  async function view(projectId: string, kind: ViewKind): Promise<ViewDetail> {
    const p = await project(projectId);
    const views = (
      await pool.query<{ kind: ViewKind; keeper_id: string | null; checked_at: Date | null; sources: string[]; partial: boolean; synced_at: Date | null; synced_after: string | null; name: string | null; role: string | null; site: SiteRow | null; owner_note: string | null; note_at: Date | null; explained: Explained | null }>(
        `SELECT v.kind, v.keeper_id, v.checked_at, v.sources, v.partial, v.synced_at, v.synced_after, a.name, a.role, v.site, v.owner_note, v.note_at, v.explained FROM ${s}.view v LEFT JOIN ${s}.agent a ON a.id = v.keeper_id WHERE v.project_id = $1`,
        [projectId],
      )
    ).rows;
    const v = views.find((x) => x.kind === kind);
    if (!v) {
      // Every project has these two (New project makes them); one made by Map my servers before
      // 3 Dec didn't, and its pages said "doesn't have this view". Made here, once.
      if (kind === "architecture" || kind === "designs") {
        // Both, so the other's tab shows too.
        const made = await pool.query(`INSERT INTO ${s}.view (project_id, kind) SELECT $1, k FROM unnest($2::text[]) AS k ON CONFLICT DO NOTHING`, [projectId, ["architecture", "designs"]]);
        if (made.rowCount) return view(projectId, kind);
      }
      throw new MadeOfError("no_view");
    }
    const flags = (
      await pool.query<{ id: string; part_id: string | null; design_item_id: string | null; sentence: string; raised_at: Date; source: "repo" | "keeper" }>(
        `SELECT id, part_id, design_item_id, sentence, raised_at, source FROM ${s}.flag WHERE project_id = $1 AND view = $2 AND cleared_at IS NULL ORDER BY raised_at, id`,
        [projectId, kind],
      )
    ).rows;
    let items: ViewItem[];
    if (kind === "designs") {
      const rows = (await pool.query<DesignRow>(`${DESIGN_SELECT(s)} WHERE (d.project_id = $1 OR d.brand_id = $2) ORDER BY d.section NULLS LAST, d.created_at, d.id`, [projectId, p.brand_id])).rows;
      items = rows.map(designItem);
    } else {
      const parts = (
        await pool.query<{ id: string; kind: string; title: string; about: string | null; facts: Fact[]; state: ViewItem["state"]; source_key: string | null; created_at: Date; updated_at: Date; by_id: string | null; by_name: string | null; by_role: string | null }>(
          `SELECT p.id, p.kind, p.title, p.about, p.facts, p.state, p.source_key, p.created_at, p.updated_at, a.id AS by_id, a.name AS by_name, a.role AS by_role
             FROM ${s}.part p LEFT JOIN ${s}.agent a ON a.id = p.by_agent_id WHERE p.project_id = $1 AND p.view = $2 ORDER BY p.created_at, p.title, p.id`,
          [projectId, kind],
        )
      ).rows;
      const links = (
        await pool.query<{ from_id: string; to_id: string | null; outside: string | null; name: string; how: "needs" | "sends" | "uses"; why: string }>(
          `SELECT l.from_id, l.to_id, l.outside, l.name, l.how, l.why FROM ${s}.part_link l JOIN ${s}.part p ON p.id = l.from_id WHERE p.project_id = $1 AND p.view = $2 ORDER BY l.from_id, l.position, l.id`,
          [projectId, kind],
        )
      ).rows;
      items = parts.map((r) => ({
        id: r.id,
        state: r.state,
        kind: r.kind,
        title: r.title,
        about: r.about,
        from: "project",
        by: r.by_id ? { id: r.by_id, name: r.by_name!, role: r.by_role } : null,
        createdAt: r.created_at.toISOString(),
        updatedAt: r.updated_at.toISOString(),
        approvedAt: null,
        url: null,
        tasks: [],
        replaces: null,
        replacedBy: null,
        waitingForYou: false,
        facts: r.facts,
        versions: [],
        fromRepo: r.source_key !== null,
        links: links.filter((l) => l.from_id === r.id).map((l) => ({ to: l.to_id, name: l.name, how: l.how, why: l.why, outside: l.to_id === null })),
      }));
    }
    const designer = (await pool.query<{ id: string; name: string; role: string }>(`SELECT id, name, role FROM ${s}.agent WHERE role = 'designer' AND stage = 'live' ORDER BY created_at LIMIT 1`)).rows[0] ?? null;
    return {
      project: { id: p.id, name: p.name, brand: p.brand_id && p.brand ? { id: p.brand_id, name: p.brand } : null },
      kind,
      keeper: v.keeper_id ? { id: v.keeper_id, name: v.name!, role: v.role } : null,
      checkedAt: v.checked_at?.toISOString() ?? null,
      refreshing: false,
      otherViews: VIEW_KINDS.filter((k) => k !== kind && views.some((x) => x.kind === k)),
      items,
      differs: flags.map((f) => ({ id: f.id, itemId: f.part_id ?? f.design_item_id, sentence: f.sentence, raisedAt: f.raised_at.toISOString(), source: f.source })),
      ...(kind === "architecture"
        ? {
            sources: { files: v.sources, partial: v.partial },
            runs: await whereItRuns(projectId),
            repos: await keptRepos(projectId),
            site: v.site ? { hosting: v.site.hosting ? { ...v.site.hosting, branch: v.site.hosting.branch ?? (await mainBranch(projectId)) } : null, services: v.site.services } : null,
            note: { text: v.owner_note, at: v.note_at?.toISOString() ?? null, explained: v.explained, explaining: false },
          }
        : {}),
      ...(kind === "designs" ? { synced: v.synced_at ? { at: v.synced_at.toISOString(), after: v.synced_after } : null } : {}),
      ...(kind === "designs" && p.builtin === WEEMUU_BRAND && p.brand_id && p.brand ? { home: weemuuLibrary({ id: p.brand_id, name: p.brand, shared: p.brand_shared }) } : {}),
      designer,
      access: p.access,
    };
  }

  // ---- Reading the repo ---------------------------------------------------------------------

  async function readable(projectId: string) {
    const p = await project(projectId);
    // Reading the repo needs Read or more: Off means nobody reads it, Weemuu's own readers too.
    if (!atLeast(await d.access.levelOf(projectId), "read")) throw new MadeOfError("access_off", `${p.name} is Off: nobody reads it.`);
    const rs = (await repos(projectId)).filter((r): r is { full_name: string; dir: string } => !!r.dir);
    if (!rs.length) throw new MadeOfError("no_repo", "Weemuu has no copy of the repo yet.");
    return { p, repos: rs };
  }

  /** Re-reads the architecture from the main repo: parts, links and the repo's flags. */
  async function scan(projectId: string): Promise<{ items: number; retired: number; differs: number; files: string[]; partial: boolean; hosting: { name: string; domain: string | null } | null }> {
    const { p, repos: rs } = await readable(projectId);
    let sc: ArchScan;
    try {
      sc = await withFiles(rs[0]!.dir, (root) => scanRepo(root));
    } catch (e) {
      throw new MadeOfError("no_repo", `Weemuu can't read the repo: ${clip(e instanceof Error ? e.message : String(e), 300)}`);
    }
    return tx(async (c) => {
      await c.query(`INSERT INTO ${s}.view (project_id, kind) VALUES ($1, 'architecture') ON CONFLICT DO NOTHING`, [projectId]);
      await c.query(`SELECT 1 FROM ${s}.view WHERE project_id = $1 AND kind = 'architecture' FOR UPDATE`, [projectId]);
      const ids = new Map<string, string>();
      for (const it of sc.items) {
        const r = await c.query<{ id: string }>(
          `INSERT INTO ${s}.part (project_id, view, kind, title, about, facts, state, source_key) VALUES ($1, 'architecture', $2, $3, $4, $5, 'real', $6)
           ON CONFLICT (project_id, view, source_key) WHERE source_key IS NOT NULL
           DO UPDATE SET kind = EXCLUDED.kind, title = EXCLUDED.title, about = EXCLUDED.about, facts = EXCLUDED.facts, state = 'real',
             updated_at = CASE WHEN part.facts = EXCLUDED.facts AND part.title = EXCLUDED.title AND part.state = 'real' AND part.about IS NOT DISTINCT FROM EXCLUDED.about THEN part.updated_at ELSE now() END
           RETURNING id`,
          [projectId, it.kind, clip(it.title, 300), it.about ? clip(it.about, 4000) : null, JSON.stringify(it.facts), clip(it.key, 500)],
        );
        ids.set(it.key, r.rows[0]!.id);
      }
      for (const it of sc.items) {
        const from = ids.get(it.key)!;
        await c.query(`DELETE FROM ${s}.part_link WHERE from_id = $1`, [from]);
        for (const [n, l] of it.links.entries()) {
          const to = l.outside ? null : (ids.get(l.to) ?? null);
          if (!l.outside && !to) continue;
          await c.query(`INSERT INTO ${s}.part_link (from_id, to_id, outside, name, how, why, position) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
            from,
            to,
            l.outside ? clip(l.outside, 200) : null,
            clip(l.outside ?? sc.items.find((x) => x.key === l.to)?.title ?? l.to, 200),
            l.how,
            clip(l.why, 300),
            n,
          ]);
        }
      }
      const gone = sc.partial
        ? { rowCount: 0 }
        : await c.query(`UPDATE ${s}.part SET state = 'retired', updated_at = now() WHERE project_id = $1 AND view = 'architecture' AND source_key IS NOT NULL AND state <> 'retired' AND NOT (source_key = ANY($2::text[]))`, [projectId, sc.items.map((i) => clip(i.key, 500))]);
      await c.query(`UPDATE ${s}.flag SET cleared_at = now() WHERE project_id = $1 AND view = 'architecture' AND cleared_at IS NULL AND source = 'repo'`, [projectId]);
      for (const f of sc.differs) await c.query(`INSERT INTO ${s}.flag (project_id, view, part_id, sentence, source) VALUES ($1, 'architecture', $2, $3, 'repo')`, [projectId, f.key ? (ids.get(f.key) ?? null) : null, clip(f.sentence, 500)]);
      await c.query(`UPDATE ${s}.view SET checked_at = $2, sources = $3, partial = $4, site = $5 WHERE project_id = $1 AND kind = 'architecture'`, [projectId, new Date(now()), JSON.stringify(sc.files), sc.partial, JSON.stringify({ hosting: sc.hosting, services: sc.services } satisfies SiteRow)]);
      await appendInTransaction(c, [
        entry("view.scanned", projectId, `Weemuu read ${plural(sc.files.length, "file")} of ${p.name}'s repo: ${plural(sc.items.length, "part")}, ${plural(sc.differs.length, "difference")}`, { projectId, files: sc.files.length, items: sc.items.length, retired: gone.rowCount ?? 0, differs: sc.differs.length, partial: sc.partial }),
      ]);
      return { items: sc.items.length, retired: gone.rowCount ?? 0, differs: sc.differs.length, files: sc.files, partial: sc.partial, hosting: sc.hosting ? { name: sc.hosting.name, domain: sc.hosting.domain } : null };
    });
  }

  /**
   * Reads the design library from the project's repos into its brand's library (or the project's
   * own, with no brand). Items keep their ids across reads; what left the repo retires.
   */
  async function readDesign(projectId: string, o: { after?: string | null } = {}): Promise<{ items: number; retired: number; files: string[]; partial: boolean; designFiles: number }> {
    const { p, repos: rs } = await readable(projectId);
    const reads: { repo: string; read: DesignRead; pictures: Map<string, Buffer>; designFiles: number }[] = [];
    for (const r of rs) {
      try {
        reads.push(
          await withFiles(r.dir, async (root) => {
            const files = await repoFiles(root);
            const read = await readDesignFiles(r.full_name, files);
            const pictures = new Map<string, Buffer>();
            for (const it of read.items) {
              const ext = it.picture?.split(".").at(-1)?.toLowerCase() ?? "";
              const bytes = it.picture && READ_TYPES[ext] ? await readInsideBytes(root, it.picture, READ_MAX_BYTES).catch(() => null) : null;
              if (bytes && readType(READ_TYPES[ext]!, bytes)) pictures.set(it.key, bytes);
            }
            return { repo: r.full_name, read, pictures, designFiles: designFiles(files.map((f) => f.path)).count };
          }),
        );
      } catch (e) {
        throw new MadeOfError("no_repo", `Weemuu can't read the repo: ${clip(e instanceof Error ? e.message : String(e), 300)}`);
      }
    }
    const owner = p.brand_id ? { col: "brand_id", id: p.brand_id } : { col: "project_id", id: projectId };
    return tx(async (c) => {
      await c.query(`INSERT INTO ${s}.view (project_id, kind) VALUES ($1, 'designs') ON CONFLICT DO NOTHING`, [projectId]);
      await c.query(`SELECT 1 FROM ${s}.view WHERE project_id = $1 AND kind = 'designs' FOR UPDATE`, [projectId]);
      let items = 0;
      let retired = 0;
      let partial = false;
      const files: string[] = [];
      for (const { repo, read, pictures } of reads) {
        const label = repoLabel(repo);
        files.push(...read.files.map((f) => (reads.length > 1 ? `${label}/${f}` : f)));
        partial ||= read.partial;
        for (const [n, it] of read.items.entries()) {
          const row = (
            await c.query<{ id: string }>(
              `INSERT INTO ${s}.design_item (${owner.col}, section, kind, title, facts, preview, state, origin, source_key, created_at) VALUES ($1, $2, $3, $4, $5, $6, 'real', 'read', $7, $8)
               ON CONFLICT (${owner.col}, source_key) WHERE ${owner.col} IS NOT NULL AND source_key IS NOT NULL
               DO UPDATE SET title = EXCLUDED.title, facts = EXCLUDED.facts, section = EXCLUDED.section, preview = EXCLUDED.preview, state = 'real',
                 updated_at = CASE WHEN design_item.facts = EXCLUDED.facts AND design_item.title = EXCLUDED.title AND design_item.state = 'real' AND design_item.preview IS NOT DISTINCT FROM EXCLUDED.preview THEN design_item.updated_at ELSE now() END
               WHERE design_item.origin = 'read'
               RETURNING id`,
              [owner.id, it.section, it.section, clip(it.title, 300), JSON.stringify(it.facts), it.preview ? JSON.stringify(it.preview) : null, clip(it.key, 500), new Date(now() + n)],
            )
          ).rows[0];
          if (!row) continue;
          items++;
          const bytes = pictures.get(it.key);
          const ext = it.picture?.split(".").at(-1)?.toLowerCase() ?? "";
          if (bytes) await c.query(`INSERT INTO ${s}.design_picture (item_id, type, bytes) VALUES ($1, $2, $3) ON CONFLICT (item_id) DO UPDATE SET type = EXCLUDED.type, bytes = EXCLUDED.bytes, updated_at = now() WHERE design_picture.bytes <> EXCLUDED.bytes`, [row.id, READ_TYPES[ext], bytes]);
        }
        if (!read.partial) {
          const gone = await c.query(
            `UPDATE ${s}.design_item SET state = 'retired', updated_at = now() WHERE ${owner.col} = $1 AND origin = 'read' AND source_key LIKE $2 ESCAPE '\\' AND state <> 'retired' AND NOT (source_key = ANY($3::text[]))`,
            [owner.id, `read:${repo.replace(/[\\%_]/g, "\\$&")}:%`, read.items.map((i) => clip(i.key, 500))],
          );
          retired += gone.rowCount ?? 0;
        }
      }
      await c.query(`UPDATE ${s}.view SET synced_at = $2, synced_after = $3 WHERE project_id = $1 AND kind = 'designs'`, [projectId, new Date(now()), o.after ? clip(o.after, 80) : null]);
      await appendInTransaction(c, [entry("view.design_read", projectId, `Weemuu read ${p.name}'s design library from ${plural(files.length, "file")}: ${plural(items, "item")}${retired ? `, ${retired} gone` : ""}`, { projectId, files: files.length, items, retired, partial })]);
      return { items, retired, files, partial, designFiles: reads.reduce((n, r) => n + r.designFiles, 0) };
    });
  }

  return { view, scan, readDesign, whereItRuns, project };
}

export type MadeOf = ReturnType<typeof createMadeOf>;
