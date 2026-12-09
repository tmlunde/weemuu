// Boards (docs/plans/boards.md): what a Weemuu makes, seen where it's talked about. A board has an ID
// in its project's own numbers, shared with tasks (lean/work.ts nextNumber), the thread it came from,
// its maker and its versions; its files live under <data>/boards/<board id>/v<n>/, written here by
// crew-server, never by an agent. The shapes are checked in board-shape.ts. show_board (agent tool,
// lean/task-tools.ts) calls create and addVersion; the routes (board-routes.ts) read.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { BOARD_LIMITS, FILE_TYPES, fileName, readAsks, readFrames, readPrototype, type Ask, type BoardKind, type Flow, type Frames, BOARD_KINDS } from "./board-shape.ts";
import { nextNumber, projectKey } from "./work.ts";

export class BoardError extends Error {
  readonly code: "not_found" | "bad_input" | "no_project" | "not_yours";
  readonly field: string | null;
  constructor(code: BoardError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "BoardError";
    this.code = code;
    this.field = field;
  }
}

export interface BoardFile {
  name: string;
  size: number;
  type: string;
  show: "image" | "pdf" | "text" | "download" | "screen";
  /** The tool (kit) that made it, when Weemuu knows. */
  tool: string | null;
}
export interface BoardView {
  ref: string;
  /** Under its task: "EAR-1 · design" (the version follows); null for a project's own board. */
  label: string | null;
  kind: BoardKind;
  title: string;
  about: string | null;
  project: { id: string; name: string };
  chat: { id: string; title: string } | null;
  by: { id: string; name: string } | null;
  version: number;
  versions: { v: number; note: string | null; at: string }[];
  frames: Frames | null;
  flow: Flow | null;
  files: BoardFile[];
  asks: Ask[];
  answers: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}
export interface BoardInput {
  kind: unknown;
  title: unknown;
  about?: unknown;
  note?: unknown;
  frames?: unknown;
  screens?: unknown;
  taps?: unknown;
  asks?: unknown;
  /** Files the tool handler read from the run's own folder (never a path the agent chose to write to). */
  files?: { path: string; bytes: Buffer; tool?: string | null }[];
}
export interface BoardContext {
  projectId: string | null;
  chatId: string | null;
  agentId: string | null;
  runId?: string | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
/** A board's ref: the project's number (EAR-7), or under the task it was made for (EAR-1-B1, a part's EAR-1.2-B1; migration 133). */
export const BOARD_REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(?:(?:\.[0-9]{1,2})?-B[0-9]{1,2})?$/;
const REF = BOARD_REF;

const logEntry = (ctx: BoardContext, action: string, ref: string, summary: string, details: Record<string, unknown>): NewEntry => ({
  at: new Date().toISOString(),
  actorType: ctx.agentId ? "agent" : "owner",
  actorId: null,
  agentId: ctx.agentId,
  runId: ctx.runId ?? null,
  taskId: null,
  action,
  targetType: "board",
  targetId: ref,
  summary: summary.slice(0, 300),
  details,
  decision: null,
  source: "crew",
  sourceId: null,
});

export function createBoards(d: {
  pool: pg.Pool;
  schema: string;
  dataDir: string;
  /** A board's questions as Needs you cards (lean/board-asks.ts): told when shown and when answered on the board. */
  asks?: { shown(b: BoardView, ctx: BoardContext): Promise<void>; answered(b: BoardView, askId: string, answer: string): Promise<void> } | null;
}) {
  const asked = async (b: BoardView, ctx: BoardContext): Promise<BoardView> => {
    if (b.asks.length && d.asks) await d.asks.shown(b, ctx).catch((e: unknown) => console.error(`crew-server: ${b.ref}'s questions weren't put in Needs you: ${(e as Error).message}`));
    return b;
  };
  const { pool, schema: s } = d;
  const dirOf = (boardId: string, v: number) => join(d.dataDir, "boards", boardId, `v${v}`);

  /** The version's content from the tool's input, checked; files ready to write. */
  function content(kind: BoardKind, raw: BoardInput): { frames: Frames | null; flow: Flow | null; writes: { name: string; bytes: Buffer; file: BoardFile }[] } {
    const bad = (why: string): never => {
      throw new BoardError("bad_input", "board", why);
    };
    let frames: Frames | null = null;
    let flow: Flow | null = null;
    const writes: { name: string; bytes: Buffer; file: BoardFile }[] = [];
    if (kind === "library") {
      const f = readFrames(raw.frames);
      if (!f.ok) bad(f.why);
      else frames = f.value;
    }
    if (kind === "prototype") {
      const p = readPrototype({ screens: raw.screens, taps: raw.taps });
      if (!p.ok) bad(p.why);
      else {
        flow = p.value.flow;
        p.value.html.forEach((h, i) => {
          const bytes = Buffer.from(h);
          writes.push({ name: `screen-${i + 1}.html`, bytes, file: { name: `screen-${i + 1}.html`, size: bytes.length, type: "text/html", show: "screen", tool: null } });
        });
      }
    }
    const files = raw.files ?? [];
    if (files.length > BOARD_LIMITS.files) bad(`At most ${BOARD_LIMITS.files} files on a board.`);
    let total = writes.reduce((n, w) => n + w.bytes.length, 0);
    for (const f of files) {
      const n = fileName(f.path);
      if (!n) bad(`${f.path.split(/[\\/]/).pop()} isn't a file a board takes (images, pdf, csv, md, txt, json, xlsx, docx, pptx, zip, mp4, mp3).`);
      if (f.bytes.length > BOARD_LIMITS.fileBytes) bad(`${n!.name} is over 10 MB.`);
      total += f.bytes.length;
      if (writes.some((w) => w.name === n!.name)) bad(`Two files are called ${n!.name}.`);
      const t = FILE_TYPES[n!.ext]!;
      writes.push({ name: n!.name, bytes: f.bytes, file: { name: n!.name, size: f.bytes.length, type: t.type, show: t.show, tool: f.tool ?? null } });
    }
    if (total > BOARD_LIMITS.versionBytes) bad("All of it is over 40 MB.");
    if (kind === "images" && (!writes.length || writes.some((w) => w.file.show !== "image"))) bad("An images board takes 1 to 24 images (png, jpg, webp, gif).");
    if (kind === "pdf" && (writes.length !== 1 || writes[0]!.file.show !== "pdf")) bad("A pdf board takes one PDF.");
    if (kind === "file" && writes.length !== 1) bad("A file board takes one file.");
    return { frames, flow, writes };
  }

  async function store(boardId: string, v: number, writes: { name: string; bytes: Buffer }[]): Promise<void> {
    const dir = dirOf(boardId, v);
    await mkdir(dir, { recursive: true, mode: 0o750 });
    for (const w of writes) await writeFile(join(dir, w.name), w.bytes, { mode: 0o640 });
  }

  async function view(where: string, args: unknown[]): Promise<BoardView[]> {
    const rows = (
      await pool.query<{ id: string; ref: string; kind: BoardKind; title: string; about: string | null; project_id: string; project_name: string; chat_id: string | null; chat_title: string | null; agent_id: string | null; agent_name: string | null; version: number; asks: Ask[]; created_at: Date; updated_at: Date; label: string | null }>(
        `SELECT b.id, b.ref, b.label, b.kind, b.title, b.about, b.project_id, p.name AS project_name, b.chat_id, c.title AS chat_title, b.agent_id, a.name AS agent_name, b.version, b.asks, b.created_at, b.updated_at
           FROM ${s}.board b JOIN ${s}.project p ON p.id = b.project_id LEFT JOIN ${s}.chat c ON c.id = b.chat_id LEFT JOIN ${s}.agent a ON a.id = b.agent_id
          WHERE ${where} ORDER BY b.created_at DESC LIMIT 200`,
        args,
      )
    ).rows;
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const versions = (await pool.query<{ board_id: string; v: number; note: string | null; frames: Frames | null; flow: Flow | null; files: BoardFile[]; created_at: Date }>(`SELECT board_id, v, note, frames, flow, files, created_at FROM ${s}.board_version WHERE board_id = ANY($1::uuid[]) ORDER BY v DESC`, [ids])).rows;
    const answers = (await pool.query<{ board_id: string; ask_id: string; answer: string }>(`SELECT board_id, ask_id, answer FROM ${s}.board_answer WHERE board_id = ANY($1::uuid[])`, [ids])).rows;
    return rows.map((r) => {
      const mine = versions.filter((x) => x.board_id === r.id);
      const cur = mine.find((x) => x.v === r.version) ?? mine[0];
      return {
        ref: r.ref,
        label: r.label,
        kind: r.kind,
        title: r.title,
        about: r.about,
        project: { id: r.project_id, name: r.project_name },
        chat: r.chat_id ? { id: r.chat_id, title: r.chat_title ?? "" } : null,
        by: r.agent_id ? { id: r.agent_id, name: r.agent_name ?? "" } : null,
        version: r.version,
        versions: mine.map((x) => ({ v: x.v, note: x.note, at: x.created_at.toISOString() })),
        frames: cur?.frames ?? null,
        flow: cur?.flow ?? null,
        files: cur?.files ?? [],
        asks: r.asks,
        answers: Object.fromEntries(answers.filter((x) => x.board_id === r.id).map((x) => [x.ask_id, x.answer])),
        createdAt: r.created_at.toISOString(),
        updatedAt: r.updated_at.toISOString(),
      };
    });
  }

  async function get(ref: string): Promise<BoardView> {
    const r = typeof ref === "string" ? ref.toUpperCase() : "";
    if (!REF.test(r)) throw new BoardError("not_found");
    // A board renamed under its task (migration 133) still opens by its old number: EAR-2 is EAR-1-B1.
    const v = (await view("b.ref = $1 OR (b.task_id IS NOT NULL AND b.n IS NOT NULL AND p.key || '-' || b.n = $1)", [r]))[0];
    if (!v) throw new BoardError("not_found");
    return v;
  }

  return {
    get,
    /** A project's boards, newest first. */
    list: (projectId: string) => view("b.project_id = $1", [projectId]),
    /** Whether a ref is a board's (the record and the @ list ask). */
    async isBoard(ref: string): Promise<boolean> {
      return REF.test(ref.toUpperCase()) && !!(await pool.query(`SELECT 1 FROM ${s}.board WHERE ref = $1`, [ref.toUpperCase()])).rowCount;
    },

    /** A new board, version 1, and its card in the thread it came from. */
    async create(raw: BoardInput, ctx: BoardContext): Promise<BoardView> {
      if (!isObj(raw)) throw new BoardError("bad_input", "board");
      const kind = BOARD_KINDS.find((k) => k === raw.kind);
      if (!kind) throw new BoardError("bad_input", "kind", `kind is one of ${BOARD_KINDS.join(", ")}.`);
      const title = line(raw.title, BOARD_LIMITS.title);
      if (!title) throw new BoardError("bad_input", "title", "A board needs a title.");
      if (!ctx.projectId) throw new BoardError("no_project", "project", "Add a project to this conversation first: a board belongs to a project.");
      const asks = readAsks(raw.asks);
      if (!asks.ok) throw new BoardError("bad_input", "asks", asks.why);
      const c = content(kind, raw);
      const client = await pool.connect();
      let boardId = "";
      try {
        await client.query("BEGIN");
        const key = await projectKey(client, s, ctx.projectId).catch((e: Error) => {
          throw new BoardError("no_project", "project", e.message);
        });
        // Made for a task (its thread is the task's): named under it, "EAR-1 · design". Elsewhere: the project's next number.
        const task = ctx.chatId ? (await client.query<{ id: string; ref: string; step: string | null }>(`SELECT id, ref, step FROM ${s}.task WHERE chat_id = $1 AND project_id = $2 LIMIT 1`, [ctx.chatId, ctx.projectId])).rows[0] : undefined;
        let ref: string;
        let n: number | null = null;
        let label: string | null = null;
        if (task) {
          await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lean.board:${task.id}`]);
          const had = (await client.query<{ total: number; same: number }>(`SELECT count(*)::int AS total, count(*) FILTER (WHERE label = $2 OR label LIKE $2 || ' %')::int AS same FROM ${s}.board WHERE task_id = $1`, [task.id, `${task.ref} · ${task.step ?? "design"}`])).rows[0]!;
          if (had.total >= 99) throw new BoardError("bad_input", "board", `${task.ref} has 99 boards already: add a version to one of them instead.`);
          ref = `${task.ref}-B${had.total + 1}`;
          label = `${task.ref} · ${task.step ?? "design"}${had.same ? ` ${had.same + 1}` : ""}`;
        } else {
          n = await nextNumber(client, s, ctx.projectId);
          ref = `${key}-${n}`;
        }
        boardId = (
          await client.query<{ id: string }>(
            `INSERT INTO ${s}.board (ref, project_id, n, kind, title, about, chat_id, agent_id, asks, task_id, label) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
            [ref, ctx.projectId, n, kind, title, line(raw.about, BOARD_LIMITS.about), ctx.chatId, ctx.agentId, JSON.stringify(asks.value), task?.id ?? null, label],
          )
        ).rows[0]!.id;
        await client.query(`INSERT INTO ${s}.board_version (board_id, v, note, frames, flow, files, run_id) VALUES ($1, 1, $2, $3, $4, $5, $6)`, [
          boardId,
          line(raw.note, BOARD_LIMITS.note),
          c.frames ? JSON.stringify(c.frames) : null,
          c.flow ? JSON.stringify(c.flow) : null,
          JSON.stringify(c.writes.map((w) => w.file)),
          ctx.runId ?? null,
        ]);
        await store(boardId, 1, c.writes);
        if (ctx.chatId) await client.query(`INSERT INTO ${s}.message (chat_id, author, agent_id, kind, body, board_id) VALUES ($1, 'agent', $2, 'board', $3, $4)`, [ctx.chatId, ctx.agentId, `${ref} · ${title}`, boardId]);
        await appendInTransaction(client, [logEntry(ctx, "board.created", ref, `${ref} made: ${title} (${kind})`, { kind, projectId: ctx.projectId, files: c.writes.length })]);
        await client.query("COMMIT");
        return await asked(await get(ref), ctx);
      } catch (e) {
        await client.query("ROLLBACK").catch(() => undefined);
        if (boardId) await rm(join(d.dataDir, "boards", boardId), { recursive: true, force: true }).catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },

    /** A new version of a board: its maker's, or any Weemuu's when it has none. */
    async addVersion(ref: string, raw: Partial<BoardInput>, ctx: BoardContext): Promise<BoardView> {
      const b = await get(ref);
      if (b.by && ctx.agentId && b.by.id !== ctx.agentId) throw new BoardError("not_yours", "board", `${b.ref} is ${b.by.name}'s board. Ask ${b.by.name}, or make a new one.`);
      const c = content(b.kind, { ...raw, kind: b.kind, title: b.title });
      const asks = raw.asks === undefined ? { ok: true as const, value: b.asks } : readAsks(raw.asks);
      if (!asks.ok) throw new BoardError("bad_input", "asks", asks.why);
      const client = await pool.connect();
      const v = b.version + 1;
      const id = (await pool.query<{ id: string }>(`SELECT id FROM ${s}.board WHERE ref = $1`, [b.ref])).rows[0]!.id;
      try {
        await client.query("BEGIN");
        await client.query(`INSERT INTO ${s}.board_version (board_id, v, note, frames, flow, files, run_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [id, v, line(raw.note, BOARD_LIMITS.note), c.frames ? JSON.stringify(c.frames) : null, c.flow ? JSON.stringify(c.flow) : null, JSON.stringify(c.writes.map((w) => w.file)), ctx.runId ?? null]);
        // New questions start unanswered.
        if (raw.asks !== undefined) await client.query(`DELETE FROM ${s}.board_answer WHERE board_id = $1`, [id]);
        await client.query(`UPDATE ${s}.board SET version = $2, asks = $3, updated_at = now() WHERE id = $1`, [id, v, JSON.stringify(asks.value)]);
        await store(id, v, c.writes);
        const chat = ctx.chatId ?? b.chat?.id ?? null;
        if (chat) await client.query(`INSERT INTO ${s}.message (chat_id, author, agent_id, kind, body, board_id) VALUES ($1, 'agent', $2, 'board', $3, $4)`, [chat, ctx.agentId, `${b.ref} · v${v} · ${b.title}`, id]);
        await appendInTransaction(client, [logEntry(ctx, "board.version", b.ref, `${b.ref} v${v}`, { files: c.writes.length })]);
        await client.query("COMMIT");
        return await asked(await get(b.ref), ctx);
      } catch (e) {
        await client.query("ROLLBACK").catch(() => undefined);
        await rm(dirOf(id, v), { recursive: true, force: true }).catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },

    /** Where one of a version's files is on disk, and how it is shown; null when it isn't the board's. */
    async file(ref: string, v: number, name: string): Promise<{ path: string; file: BoardFile } | null> {
      const b = await get(ref).catch(() => null);
      if (!b || !Number.isInteger(v) || v < 1 || v > b.version) return null;
      const id = (await pool.query<{ id: string }>(`SELECT id FROM ${s}.board WHERE ref = $1`, [b.ref])).rows[0]!.id;
      const files = (await pool.query<{ files: BoardFile[] }>(`SELECT files FROM ${s}.board_version WHERE board_id = $1 AND v = $2`, [id, v])).rows[0]?.files ?? [];
      const f = files.find((x) => x.name === name);
      return f ? { path: join(dirOf(id, v), f.name), file: f } : null;
    },

    /**
     * The cards of the boards made in these threads (a task's, its parts'), newest first: what a
     * task's record shows as what it made. The same card a thread draws (chats.ts BoardCard).
     */
    async cardsIn(chatIds: readonly string[]): Promise<{ ref: string; label: string | null; kind: string; title: string; version: number; colours: { name: string; value: string }[]; files: { name: string; show: string; size: number }[]; screens: number; asks: number; answered: number }[]> {
      if (!chatIds.length) return [];
      const r = await pool.query<{ ref: string; label: string | null; kind: string; title: string; version: number; asks: number; answered: number; files: BoardFile[] | null; frames: { sections?: { kind: string; items?: { name?: string; value?: string }[] }[] } | null; flow: { screens?: unknown[] } | null }>(
        `SELECT b.ref, b.label, b.kind, b.title, b.version, jsonb_array_length(b.asks) AS asks,
                (SELECT count(*)::int FROM ${s}.board_answer ba WHERE ba.board_id = b.id) AS answered, bv.files, bv.frames, bv.flow
           FROM ${s}.board b LEFT JOIN ${s}.board_version bv ON bv.board_id = b.id AND bv.v = b.version
          WHERE b.chat_id = ANY($1::uuid[]) ORDER BY b.created_at DESC LIMIT 12`,
        [chatIds],
      );
      return r.rows.map((b) => ({
        ref: b.ref,
        label: b.label,
        kind: b.kind,
        title: b.title,
        version: b.version,
        colours: (b.frames?.sections?.find((x) => x.kind === "colours")?.items ?? []).slice(0, 6).map((x) => ({ name: x.name ?? "", value: x.value ?? "" })),
        files: (b.files ?? []).slice(0, 8).map((f) => ({ name: f.name, show: f.show, size: f.size })),
        screens: b.flow?.screens?.length ?? 0,
        asks: b.asks,
        answered: b.answered,
      }));
    },

    /** The owner's answer to one of a board's questions. */
    async answer(ref: string, askId: unknown, answer: unknown): Promise<BoardView> {
      const b = await get(ref);
      const ask = b.asks.find((a) => a.id === askId);
      if (!ask) throw new BoardError("bad_input", "askId");
      if (typeof answer !== "string" || !ask.options.includes(answer)) throw new BoardError("bad_input", "answer");
      const id = (await pool.query<{ id: string }>(`SELECT id FROM ${s}.board WHERE ref = $1`, [b.ref])).rows[0]!.id;
      await pool.query(`INSERT INTO ${s}.board_answer (board_id, ask_id, answer) VALUES ($1, $2, $3) ON CONFLICT (board_id, ask_id) DO UPDATE SET answer = EXCLUDED.answer, at = now()`, [id, ask.id, answer]);
      const after = await get(b.ref);
      await d.asks?.answered(after, ask.id, answer).catch((e: unknown) => console.error(`crew-server: ${b.ref}'s question card wasn't closed: ${(e as Error).message}`));
      return after;
    },
  };
}

export type Boards = ReturnType<typeof createBoards>;
