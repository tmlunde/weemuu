// Attachments in every chat (docs/plans/attachments.md, migration 134): a file uploaded to its
// thread, then sent with a message. What a file is comes from its name and is proven by its first
// bytes (a picture must start like one); nothing of it is run or converted here, with Weemuu's own
// user. The bytes go under <data>/chat-files/<chat id>/<file id>/<name>, written by crew-server
// only. Access is the thread's (lean/chats.ts checks it first); this file is the store.
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type pg from "pg";

export type Show = "image" | "video" | "pdf" | "text" | "office" | "file";

/** A sent file, as a message keeps it and the thread draws it. */
export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  show: Show;
}

export class ChatFileError extends Error {
  readonly code: "bad_input" | "too_large" | "too_many" | "not_found";
  constructor(code: ChatFileError["code"], message?: string) {
    super(message ?? code);
    this.name = "ChatFileError";
    this.code = code;
  }
}

export const FILE_LIMITS = { bytes: 25 * 1024 * 1024, perMessage: 10, perHour: 40 } as const;

const KINDS: Record<string, { show: Show; type: string }> = {
  png: { show: "image", type: "image/png" },
  jpg: { show: "image", type: "image/jpeg" },
  jpeg: { show: "image", type: "image/jpeg" },
  gif: { show: "image", type: "image/gif" },
  webp: { show: "image", type: "image/webp" },
  pdf: { show: "pdf", type: "application/pdf" },
  mp4: { show: "video", type: "video/mp4" },
  m4v: { show: "video", type: "video/mp4" },
  mov: { show: "video", type: "video/quicktime" },
  webm: { show: "video", type: "video/webm" },
  docx: { show: "office", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  xlsx: { show: "office", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  pptx: { show: "office", type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
};
const TEXT = ["txt", "md", "csv", "tsv", "json", "yaml", "yml", "toml", "xml", "html", "htm", "css", "svg", "log", "ini", "env.example", "sql", "sh", "py", "js", "mjs", "ts", "tsx", "jsx", "go", "rs", "rb", "java", "kt", "swift", "c", "h", "cpp", "cs", "php", "ipynb"];

/** The pasted or picked name, made safe for a path and a header: "Skjermbilde 2026-12-03 kl. 11.24.png" stays readable. */
export function safeName(raw: unknown, type: unknown): string {
  const given = typeof raw === "string" ? raw.normalize("NFKD").replace(/[̀-ͯ]/g, "") : "";
  const base = given.split(/[\\/]/).pop() ?? "";
  let name = base.replace(/[^A-Za-z0-9._ ()-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(-100);
  if (!/\.[A-Za-z0-9]{1,8}$/.test(name)) {
    // A pasted picture often comes as "image.png" or with no name: its type names it.
    const ext = Object.entries(KINDS).find(([, k]) => k.type === type)?.[0];
    name = `${name || (ext && KINDS[ext]!.show === "image" ? "pasted-picture" : "file")}${ext ? `.${ext}` : ""}`;
  }
  return name.slice(-100) || "file";
}

const extOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1] ?? "";
const starts = (b: Buffer, at: number, bytes: number[]) => bytes.every((x, i) => b[at + i] === x);

/** What a file is, from its name, proven by its first bytes; null when it isn't one a Weemuu can take. */
export function kindOf(name: string, bytes: Buffer): { show: Show; type: string } | null {
  const ext = extOf(name);
  const k = KINDS[ext];
  if (k) {
    const ok =
      ext === "png" ? starts(bytes, 0, [0x89, 0x50, 0x4e, 0x47]) :
      ext === "jpg" || ext === "jpeg" ? starts(bytes, 0, [0xff, 0xd8, 0xff]) :
      ext === "gif" ? starts(bytes, 0, [0x47, 0x49, 0x46, 0x38]) :
      ext === "webp" ? starts(bytes, 0, [0x52, 0x49, 0x46, 0x46]) && starts(bytes, 8, [0x57, 0x45, 0x42, 0x50]) :
      ext === "pdf" ? starts(bytes, 0, [0x25, 0x50, 0x44, 0x46]) :
      ext === "webm" ? starts(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3]) :
      k.show === "video" ? starts(bytes, 4, [0x66, 0x74, 0x79, 0x70]) :
      k.show === "office" ? starts(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) : false;
    return ok ? k : null;
  }
  if (TEXT.includes(ext) || name.toLowerCase() === "dockerfile" || name.toLowerCase() === "makefile") {
    // Text: UTF-8 with no NUL byte.
    if (bytes.includes(0)) return null;
    const s = bytes.toString("utf8");
    if (s.includes("�")) return null;
    return { show: "text", type: "text/plain; charset=utf-8" };
  }
  return null;
}

/** The kinds the composer offers (its file picker's accept list). */
export const ACCEPT = [...Object.keys(KINDS), ...TEXT].map((e) => `.${e}`).join(",");

export interface ChatFilesDeps {
  pool: pg.Pool;
  schema: string;
  dataDir: string;
  now?: () => number;
}

export function createChatFiles(d: ChatFilesDeps) {
  const s = d.schema;
  const dirOf = (chatId: string, fileId: string) => join(d.dataDir, "chat-files", chatId, fileId);

  return {
    /** A file for a thread, not sent yet: checked, written, its row. `by` is the member, null for the owner. */
    async upload(chatId: string, raw: { bytes: Buffer; name: unknown; type: unknown }, by: string | null): Promise<Attachment> {
      if (!raw.bytes.length) throw new ChatFileError("bad_input", "That file is empty.");
      if (raw.bytes.length > FILE_LIMITS.bytes) throw new ChatFileError("too_large", "That file is over 25 MB.");
      const name = safeName(raw.name, raw.type);
      const kind = kindOf(name, raw.bytes);
      if (!kind) throw new ChatFileError("bad_input", `${name} isn't a file a Weemuu can read: pictures, PDFs, videos, text and code, Word, Excel and PowerPoint files.`);
      const recent = (await d.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.chat_file WHERE chat_id = $1 AND created_at > now() - interval '1 hour'`, [chatId])).rows[0]!.n;
      if (recent >= FILE_LIMITS.perHour) throw new ChatFileError("too_many", "That's 40 files in this conversation this hour. Try again in a while.");
      const sha = createHash("sha256").update(raw.bytes).digest("hex");
      const id = (await d.pool.query<{ id: string }>(`INSERT INTO ${s}.chat_file (chat_id, name, type, size, show, sha256, member_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [chatId, name, kind.type, raw.bytes.length, kind.show, sha, by])).rows[0]!.id;
      const dir = dirOf(chatId, id);
      try {
        await mkdir(dir, { recursive: true, mode: 0o750 });
        await writeFile(join(dir, name), raw.bytes, { mode: 0o640 });
      } catch (e) {
        await d.pool.query(`DELETE FROM ${s}.chat_file WHERE id = $1`, [id]);
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
        throw e;
      }
      return { id, name, type: kind.type, size: raw.bytes.length, show: kind.show };
    },

    /** One file of a thread, by id and name, for the page to show; null when there is none. */
    async file(chatId: string, fileId: string, name: string): Promise<{ path: string; file: Attachment } | null> {
      if (!/^[0-9a-f-]{36}$/i.test(fileId)) return null;
      const r = (await d.pool.query<Attachment>(`SELECT id, name, type, size, show FROM ${s}.chat_file WHERE id = $1 AND chat_id = $2 AND name = $3`, [fileId, chatId, name])).rows[0];
      return r ? { path: join(dirOf(chatId, r.id), r.name), file: r } : null;
    },

    /**
     * The files a message sends: this thread's, not sent yet, uploaded by the same person. Marked as
     * the message's, in its transaction. Throws on any other id, so nothing is sent half.
     */
    async claim(c: Pick<pg.PoolClient, "query">, chatId: string, ids: unknown, by: string | null, messageId: string): Promise<Attachment[]> {
      if (ids === undefined || ids === null) return [];
      if (!Array.isArray(ids) || ids.length > FILE_LIMITS.perMessage || !ids.every((x) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x))) throw new ChatFileError("bad_input", "Up to 10 files a message.");
      if (!ids.length) return [];
      const got = (await c.query<Attachment>(
        `UPDATE ${s}.chat_file SET message_id = $4 WHERE id = ANY($1::uuid[]) AND chat_id = $2 AND message_id IS NULL AND member_id IS NOT DISTINCT FROM $3 RETURNING id, name, type, size, show`,
        [ids, chatId, by, messageId],
      )).rows;
      if (got.length !== new Set(ids).size) throw new ChatFileError("not_found", "A file isn't there any more. Add it again.");
      return ids.map((id) => got.find((g) => g.id === id)!).filter((x, i, a) => a.indexOf(x) === i);
    },

    /**
     * What a Weemuu's turn reads: the files people sent since that Weemuu last answered in the
     * thread (at most 10), with where they are on disk.
     */
    async forTurn(chatId: string, agentId: string): Promise<(Attachment & { path: string })[]> {
      const r = (await d.pool.query<Attachment>(
        `SELECT f.id, f.name, f.type, f.size, f.show FROM ${s}.chat_file f JOIN ${s}.message m ON m.id = f.message_id
          WHERE f.chat_id = $1 AND m.created_at > coalesce((SELECT max(created_at) FROM ${s}.message WHERE chat_id = $1 AND author = 'agent' AND agent_id = $2 AND kind = 'text'), '-infinity')
          ORDER BY m.created_at DESC, f.created_at DESC LIMIT $3`,
        [chatId, agentId, FILE_LIMITS.perMessage],
      )).rows.reverse();
      return r.map((f) => ({ ...f, path: join(dirOf(chatId, f.id), f.name) }));
    },
  };
}

export type ChatFiles = ReturnType<typeof createChatFiles>;

/** The headers a file is served with: never run, never sniffed; pictures and video shown, text as text, the rest (PDFs too) a download. */
export function chatFileHeaders(f: Attachment): Record<string, string> {
  const base = { "x-content-type-options": "nosniff", "cache-control": "private, max-age=3600", "content-length": String(f.size), "cross-origin-resource-policy": "same-origin", "content-security-policy": "default-src 'none'; sandbox", "referrer-policy": "no-referrer" };
  // A PDF downloads, as a board's does (board-files.ts): the browser's viewer won't run in the sandbox.
  const inline = f.show === "image" || f.show === "video";
  if (f.show === "text") return { ...base, "content-type": "text/plain; charset=utf-8", "content-disposition": `inline; filename="${f.name}"` };
  return { ...base, "content-type": f.type, "content-disposition": `${inline ? "inline" : "attachment"}; filename="${f.name}"` };
}

/** The prompt's line for one file: what it is and whether this turn can read it (docs/plans/attachments.md). */
export function attachmentLine(f: Pick<Attachment, "name" | "show">, folder: string, task: boolean): string {
  const at = `${folder}/${f.name}`;
  switch (f.show) {
    case "image":
      return `- ${at}: a picture. Read it.`;
    case "pdf":
      return `- ${at}: a PDF. Read it.`;
    case "text":
      return `- ${at}: a text file. Read it.`;
    case "office":
      return task
        ? `- ${at}: an Office file (Word, Excel or PowerPoint). Read can't open it: with pandoc or python (your kits), convert it to text first; without them, say so and ask for a PDF.`
        : `- ${at}: an Office file (Word, Excel or PowerPoint). You can't open it in a chat: say so, and ask for a PDF or a screenshot.`;
    case "video":
      return task
        ? `- ${at}: a video. You can't watch it: with ffmpeg (your kit), take a few frames as pictures and read those; without it, say so and ask for screenshots.`
        : `- ${at}: a video. You can't watch it in a chat: say so, and ask for screenshots of what matters.`;
    default:
      return `- ${at}: a file.`;
  }
}

/** The whole note before the person's words, when the turn has files. */
export function attachmentsNote(files: readonly Pick<Attachment, "name" | "show">[], folder: string, task: boolean): string {
  return [`(Weemuu: attached to this message, in ${folder}:`, ...files.map((f) => attachmentLine(f, folder, task)), ")"].join("\n");
}
