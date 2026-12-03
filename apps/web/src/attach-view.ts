// Attachments in every chat (docs/plans/attachments.md): what the composer takes and how a sent file
// is shown. Pure: the kinds mirror crew-server's lean/chat-files.ts (which checks again, by bytes);
// attach.ts draws the chips and uploads, chat.ts draws a message's files.

export type Show = "image" | "video" | "pdf" | "text" | "office" | "file";

/** A sent file, as a message carries it (crew-server chat-files.ts Attachment). */
export interface Attachment {
  id: string;
  name: string;
  type: string;
  size: number;
  show: Show;
}

export const MAX_FILES = 10;
export const MAX_BYTES = 25 * 1024 * 1024;

const IMAGE = ["png", "jpg", "jpeg", "gif", "webp"];
const VIDEO = ["mp4", "m4v", "mov", "webm"];
const OFFICE = ["docx", "xlsx", "pptx"];
const TEXT = ["txt", "md", "csv", "tsv", "json", "yaml", "yml", "toml", "xml", "html", "htm", "css", "svg", "log", "ini", "sql", "sh", "py", "js", "mjs", "ts", "tsx", "jsx", "go", "rs", "rb", "java", "kt", "swift", "c", "h", "cpp", "cs", "php", "ipynb"];

/** The file picker's accept list. */
export const ACCEPT = [...IMAGE, "pdf", ...VIDEO, ...OFFICE, ...TEXT].map((e) => `.${e}`).join(",");

const extOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1] ?? "";

/** How a file will show, from its name (or a pasted picture's type). */
export function showOf(name: string, type = ""): Show | null {
  const ext = extOf(name);
  if (IMAGE.includes(ext) || (!ext && /^image\/(png|jpeg|gif|webp)$/.test(type))) return "image";
  if (ext === "pdf") return "pdf";
  if (VIDEO.includes(ext)) return "video";
  if (OFFICE.includes(ext)) return "office";
  if (TEXT.includes(ext) || /^(dockerfile|makefile)$/i.test(name)) return "text";
  return null;
}

/** Why a file can't be added, in words; null when it can. */
export function refusal(f: { name: string; size: number; type: string }, already: number): string | null {
  if (already >= MAX_FILES) return `Up to ${MAX_FILES} files a message.`;
  if (!showOf(f.name, f.type)) return `${f.name || "That file"} isn't a file a Weemuu can read: pictures, PDFs, videos, text and code, Word, Excel and PowerPoint.`;
  if (f.size > MAX_BYTES) return `${f.name} is over 25 MB.`;
  if (!f.size) return `${f.name} is empty.`;
  return null;
}

/** "340 KB", "2.4 MB". */
export function sizeWords(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** What kind it is, in a word, for a chip: "PDF", "Video", "Word file". */
export function kindWord(a: Pick<Attachment, "name" | "show">): string {
  const ext = extOf(a.name);
  if (a.show === "image") return "Picture";
  if (a.show === "video") return "Video";
  if (a.show === "pdf") return "PDF";
  if (a.show === "office") return ext === "xlsx" ? "Excel file" : ext === "pptx" ? "PowerPoint" : "Word file";
  if (a.show === "text") return ext ? ext.toUpperCase() : "Text";
  return "File";
}

/** A sent file's address (crew-server chat-routes.ts). */
export const fileHref = (chatId: string, a: Pick<Attachment, "id" | "name">) => `/api/chats/${encodeURIComponent(chatId)}/files/${encodeURIComponent(a.id)}/${encodeURIComponent(a.name)}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const SHOWS: readonly string[] = ["image", "video", "pdf", "text", "office", "file"];
export const isAttachment = (v: unknown): v is Attachment => isObj(v) && typeof v.id === "string" && typeof v.name === "string" && typeof v.type === "string" && typeof v.size === "number" && SHOWS.includes(v.show as string);

/** A message's files, checked; none from an older server. */
export const attachmentsOf = (m: { attachments?: unknown }): Attachment[] => (Array.isArray(m.attachments) ? m.attachments.filter(isAttachment) : []);

/** A paste's files: pictures copied from a screenshot or a page, named when they come with none. */
export function pastedFiles(items: readonly { kind: string; type: string; getAsFile: () => File | null }[], now: Date): File[] {
  const out: File[] = [];
  for (const it of items) {
    if (it.kind !== "file") continue;
    const f = it.getAsFile();
    if (!f) continue;
    if (f.name && f.name !== "image.png") out.push(f);
    else {
      const ext = f.type === "image/jpeg" ? "jpg" : (f.type.split("/")[1] ?? "png");
      const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}.${String(now.getMinutes()).padStart(2, "0")}.${String(now.getSeconds()).padStart(2, "0")}`;
      out.push(new File([f], `Pasted ${stamp}${out.length ? ` (${out.length + 1})` : ""}.${ext}`, { type: f.type }));
    }
  }
  return out;
}
