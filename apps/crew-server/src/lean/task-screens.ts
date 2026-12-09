// A task's screens (the task page, part 7): for each part built from the picked design, its sketch
// beside the newest build, with every built version to look back at; and each of the task's boards
// marked by what it is now: the design being built, an archived design (not picked), an option
// still to pick from, or a build's pictures. Read only: GET /api/tasks/:ref/screens (owner).
//   picked   a board (and version) a part's spec names as the design it builds, as "EAR-1-B1 v3
//            screen 2"; the version is the board's newest when the spec names none
//   design   the picked board's screen (a prototype's screen-N.html) or picture for that part
//   built    the part's own newest prototype or images board: each version's first screen or picture
import type { Pool } from "pg";

export type Picture = { ref: string; v: number; file: string; show: "image" | "screen" };
export type BoardMark = "building" | "archived" | "option" | "build";

export interface TaskScreen {
  part: { ref: string; title: string; step: string; state: string; agent: string | null };
  design: (Picture & { title: string | null }) | null;
  built: { ref: string; versions: (Picture & { at: string; note: string | null })[] } | null;
}

export interface MarkedBoard {
  ref: string;
  label: string | null;
  title: string;
  kind: string;
  version: number;
  mark: BoardMark;
  /** The version being built, on the picked board; the others on it are archived. */
  picked: number | null;
  /** The part whose pictures these are, on a build's board. */
  part: string | null;
}

export interface TaskScreens {
  screens: TaskScreen[];
  boards: MarkedBoard[];
}

type FileRow = { name: string; show: string };
const DESIGN = /\b([A-Z][A-Z0-9]{1,5}-\d{1,6}(?:\.\d{1,2})?-B\d{1,2})\b(?:\s*v(\d{1,3}))?(?:\D{0,12}?(\d{1,2}))?/;

/** The board, version and screen a part's design line names ("EAR-1-B1 v3, screens 1–3"). */
export function designOf(line: unknown): { ref: string; v: number | null; screen: number | null } | null {
  if (typeof line !== "string") return null;
  const m = DESIGN.exec(line);
  return m ? { ref: m[1]!, v: m[2] ? Number(m[2]) : null, screen: m[3] ? Number(m[3]) : null } : null;
}

/** The file a version shows first, or its Nth screen (1-based) when it has one. */
export function pictureOf(files: readonly FileRow[], screen: number | null): { file: string; show: "image" | "screen" } | null {
  const screens = files.filter((f) => f.show === "screen");
  if (screens.length) {
    const want = screen ? screens.find((f) => f.name === `screen-${screen}.html`) : null;
    return { file: (want ?? screens[0]!).name, show: "screen" };
  }
  const img = files.find((f) => f.show === "image");
  return img ? { file: img.name, show: "image" } : null;
}

export class TaskScreensError extends Error {
  readonly code = "not_found";
}

export function createTaskScreens(d: { pool: Pool; schema: string }) {
  const s = d.schema;
  return {
    async of(ref: string): Promise<TaskScreens> {
      const whole = (await d.pool.query<{ id: string; parent_id: string | null }>(`SELECT id, parent_id FROM ${s}.task WHERE ref = $1`, [ref])).rows[0];
      if (!whole) throw new TaskScreensError("not_found");
      // A part's page shows its own screen; the whole task's shows all of its parts.
      const top = whole.parent_id ?? whole.id;
      const parts = (
        await d.pool.query<{ id: string; ref: string; title: string; step: string | null; state: string; agent: string | null; spec: { design?: unknown } | null; for_owner: boolean }>(
          `SELECT t.id, t.ref, t.title, t.step, t.state, a.name AS agent, t.spec, t.for_owner
             FROM ${s}.task t LEFT JOIN ${s}.agent a ON a.id = t.agent_id
            WHERE t.parent_id = $1 ORDER BY t.part_n`,
          [top],
        )
      ).rows.filter((p) => !p.for_owner && p.spec);
      const ids = [top, ...parts.map((p) => p.id)];
      const boards = (
        await d.pool.query<{ id: string; ref: string; label: string | null; title: string; kind: string; version: number; task_id: string; updated_at: Date }>(
          `SELECT id, ref, label, title, kind, version, task_id, updated_at FROM ${s}.board WHERE task_id = ANY($1::uuid[]) ORDER BY created_at`,
          [ids],
        )
      ).rows;
      const versions = boards.length
        ? (
            await d.pool.query<{ board_id: string; v: number; note: string | null; files: FileRow[]; created_at: Date }>(
              `SELECT board_id, v, note, files, created_at FROM ${s}.board_version WHERE board_id = ANY($1::uuid[]) ORDER BY v`,
              [boards.map((b) => b.id)],
            )
          ).rows
        : [];
      const byRef = new Map(boards.map((b) => [b.ref, b]));
      const filesOf = (boardId: string, v: number) => versions.find((x) => x.board_id === boardId && x.v === v)?.files ?? [];
      // The picked design: the boards (and versions) the parts' specs name.
      const picked = new Map<string, number>();
      const screens: TaskScreen[] = parts.map((p) => {
        const want = designOf(p.spec?.design);
        const board = want ? byRef.get(want.ref) : undefined;
        let design: TaskScreen["design"] = null;
        if (want && board) {
          const v = want.v && want.v <= board.version ? want.v : board.version;
          picked.set(board.ref, v);
          const pic = pictureOf(filesOf(board.id, v), want.screen);
          if (pic) design = { ref: board.ref, v, ...pic, title: want.screen ? `Screen ${want.screen}` : null };
        }
        const own = boards.filter((b) => b.task_id === p.id && (b.kind === "images" || b.kind === "prototype")).sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime())[0];
        const built: TaskScreen["built"] = own
          ? {
              ref: own.ref,
              versions: versions
                .filter((x) => x.board_id === own.id)
                .flatMap((x) => {
                  const pic = pictureOf(x.files ?? [], null);
                  return pic ? [{ ref: own.ref, v: x.v, ...pic, at: x.created_at.toISOString(), note: x.note }] : [];
                }),
            }
          : null;
        return { part: { ref: p.ref, title: p.title, step: p.step ?? "build", state: p.state, agent: p.agent }, design, built: built?.versions.length ? built : null };
      });
      const partOf = new Map(parts.map((p) => [p.id, p.ref]));
      const marked: MarkedBoard[] = boards.map((b) => {
        const part = partOf.get(b.task_id) ?? null;
        const v = picked.get(b.ref) ?? null;
        const mark: BoardMark = v !== null ? "building" : part ? "build" : picked.size ? "archived" : "option";
        return { ref: b.ref, label: b.label, title: b.title, kind: b.kind, version: b.version, mark, picked: v, part };
      });
      return { screens: whole.parent_id ? screens.filter((x) => x.part.ref === ref) : screens, boards: marked };
    },
  };
}

export type TaskScreensService = ReturnType<typeof createTaskScreens>;
