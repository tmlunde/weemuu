// Built screens in Designs (9 Dec, the owner: the design library kept true as the team codes):
// when a part built from a picked design passes verify, the picture its tester showed of it (the
// part's newest "images" board version, gate.ts picturesShown) becomes the project's screen item
// for that part, beside the sketch it was built from. One item per part (source_key built:<ref>),
// brought up to date when the part passes again; origin keeper, by the tester, logged as theirs.
// The picture is read from Weemuu's own board folder, a PNG, JPEG or WebP at most 4 MB.
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type pg from "pg";
import { appendInTransaction } from "../tasklog/store.ts";
import { designOf } from "./task-screens.ts";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const MAX_BYTES = 4 * 1024 * 1024;
type BoardFile = { name: string; show?: string; type?: string };

/** The picture to keep: a phone picture first, never the sketch it was set beside. */
export function builtPicture(files: readonly BoardFile[]): string | null {
  const pics = files.filter((f) => f.show === "image" && TYPES[f.name.split(".").at(-1)?.toLowerCase() ?? ""] && !/sketch|design|before/i.test(f.name));
  return (pics.find((f) => /phone/i.test(f.name)) ?? pics[0])?.name ?? null;
}

export async function builtScreen(d: { pool: pg.Pool; schema: string; dataDir: string }, t: { ref: string; title: string; project: { id: string } | null; spec?: { design?: unknown } | null; agent: { id: string } | null }): Promise<"added" | "updated" | "none"> {
  const { pool, schema: s } = d;
  const design = designOf(t.spec?.design);
  if (!design || !t.project) return "none";
  const v = (
    await pool.query<{ id: string; ref: string; v: number; files: BoardFile[] }>(
      `SELECT b.id, b.ref, bv.v, bv.files FROM ${s}.board b JOIN ${s}.board_version bv ON bv.board_id = b.id
        WHERE b.task_id = (SELECT id FROM ${s}.task WHERE ref = $1) AND b.kind = 'images' ORDER BY bv.created_at DESC LIMIT 5`,
      [t.ref],
    )
  ).rows.find((r) => builtPicture(Array.isArray(r.files) ? r.files : []));
  if (!v) return "none";
  const name = builtPicture(v.files)!;
  const path = join(d.dataDir, "boards", v.id, `v${v.v}`, name);
  const st = await stat(path).catch(() => null);
  if (!st?.isFile() || st.size > MAX_BYTES) return "none";
  const bytes = await readFile(path);
  const sketch = `${design.ref}${design.v ? ` v${design.v}` : ""}${design.screen ? `, screen ${design.screen}` : ""}`;
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = (
      await c.query<{ id: string; fresh: boolean }>(
        `INSERT INTO ${s}.design_item (project_id, section, kind, title, about, facts, state, origin, source_key, by_agent_id)
         VALUES ($1, 'screens', 'screen', $2, $3, $4, 'real', 'keeper', $5, $6)
         ON CONFLICT (project_id, source_key) WHERE project_id IS NOT NULL AND source_key IS NOT NULL
         DO UPDATE SET title = EXCLUDED.title, about = EXCLUDED.about, facts = EXCLUDED.facts, state = 'real', by_agent_id = EXCLUDED.by_agent_id, updated_at = now()
         RETURNING id, (xmax = 0) AS fresh`,
        [t.project.id, `${t.title} (built)`.slice(0, 300), `As built in ${t.ref} and checked at verify, beside its sketch.`, JSON.stringify([{ label: "Sketch", value: sketch }, { label: "Built in", value: t.ref }, { label: "Picture", value: `${v.ref} v${v.v}, ${name}` }]), `built:${t.ref}`, t.agent?.id ?? null],
      )
    ).rows[0]!;
    await c.query(`INSERT INTO ${s}.design_picture (item_id, type, bytes) VALUES ($1, $2, $3) ON CONFLICT (item_id) DO UPDATE SET type = EXCLUDED.type, bytes = EXCLUDED.bytes, updated_at = now()`, [r.id, TYPES[name.split(".").at(-1)!.toLowerCase()], bytes]);
    await appendInTransaction(c, [
      {
        at: new Date().toISOString(),
        actorType: t.agent ? "agent" : "system",
        actorId: t.agent?.id ?? null,
        agentId: t.agent?.id ?? null,
        runId: null,
        taskId: null,
        action: "library.built_screen",
        targetType: "design_item",
        targetId: r.id,
        summary: `${t.ref} as built went into the project's design library, beside ${sketch}`.slice(0, 300),
        details: { ref: t.ref, board: v.ref, v: v.v, file: name },
        decision: null,
        source: "crew",
        sourceId: null,
      },
    ]);
    await c.query("COMMIT");
    return r.fresh ? "added" : "updated";
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
