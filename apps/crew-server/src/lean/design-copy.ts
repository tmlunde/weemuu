// The design a part builds, beside its folder (8 Dec: Pemi built EAR-1.5 without its sketch, since
// the picked board's files live only in Weemuu's board store). Before each task turn of a part
// whose spec names a board ("EAR-1-B1 v1, screen 3"), that board version's files are copied to
// <data>/work/files/_designs/<part ref>/<REF>-v<n>/, fresh each time, and the run reads them
// (read only, in its shared list: runconfig allows read copies only under work/files; "_designs"
// is no GitHub owner's name, so it never meets a repo's read copy there). Only a board of the same project or of the part's own task (a task moved to its new project keeps its boards); the copy holds files Weemuu stored, nothing else.
import { randomBytes } from "node:crypto";
import { cp, mkdir, rename, rm, chmod } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Pool } from "pg";
import { designOf } from "./task-screens.ts";

export interface DesignCopy {
  dir: string;
  line: string;
}

export async function designCopy(d: { pool: Pool; schema: string; dataDir: string }, t: { ref: string; project: { id: string } | null; spec?: { design?: unknown } | null }): Promise<DesignCopy | null> {
  const want = designOf(t.spec?.design);
  if (!want || !t.project) return null;
  const b = (await d.pool.query<{ id: string; version: number; files: { name: string; show: string }[] | null; v: number }>(
    `SELECT b.id, b.version, v.files, v.v FROM ${d.schema}.board b JOIN ${d.schema}.board_version v ON v.board_id = b.id
      WHERE b.ref = $1 AND v.v = LEAST(COALESCE($3::int, b.version), b.version)
        AND (b.project_id = $2 OR b.task_id IN (SELECT id FROM ${d.schema}.task WHERE ref IN ($4, split_part($4, '.', 1))))`,
    [want.ref, t.project.id, want.v, t.ref],
  )).rows[0];
  if (!b) return null;
  const from = join(d.dataDir, "boards", b.id, `v${b.v}`);
  if (!existsSync(from)) return null;
  // Its own folder per part (two parts of one task start at once: 9 Dec, EAR-1.4 got none), made
  // aside and swapped in whole, so a run never sees half a copy.
  const root = join(d.dataDir, "work", "files", "_designs", t.ref.toLowerCase());
  const dir = join(root, `${want.ref}-v${b.v}`);
  const fresh = `${dir}.new-${randomBytes(4).toString("hex")}`;
  await mkdir(root, { recursive: true, mode: 0o750 });
  await chmod(root, 0o750).catch(() => undefined);
  try {
    await cp(from, fresh, { recursive: true });
    await rm(dir, { recursive: true, force: true });
    await rename(fresh, dir);
  } finally {
    await rm(fresh, { recursive: true, force: true }).catch(() => undefined);
  }
  const names = (b.files ?? []).map((f) => f.name);
  const screen = want.screen ? names.find((n) => n === `screen-${want.screen}.html`) : null;
  const line = `- The design you build, ${want.ref} v${b.v}${screen ? `, ${screen}` : ""}: ${dir}, read only (the picked board's own files: open them, take pictures of them with look, and build to match)`;
  return { dir, line };
}
