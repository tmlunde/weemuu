// Boards (docs/plans/boards.md §6): what a Weemuu made, as its card in the thread and its own page
// (board.html). Pure: the shapes from crew-server (lean/boards.ts, lean/chats.ts BoardCard), checked
// before use, and the words. chat.ts draws the card; board.ts the page.

export type BoardKind = "library" | "prototype" | "images" | "pdf" | "file";
export type Show = "image" | "pdf" | "text" | "download" | "screen";

/** A board's card in a thread (crew-server lean/chats.ts BoardCard). */
export interface BoardCard {
  ref: string;
  /** Under its task: "EAR-1 · design" (crew-server migration 133); null for a project's own board. */
  label?: string | null;
  kind: string;
  title: string;
  version: number;
  colours: { name: string; value: string }[];
  files: { name: string; show: string; size: number }[];
  screens: number;
  asks: number;
  answered: number;
}

export interface BoardFile {
  name: string;
  size: number;
  type: string;
  show: Show;
  tool: string | null;
}
export type Section =
  | { id: string; title: string; kind: "colours"; items: { name: string; value: string; where: string | null }[] }
  | { id: string; title: string; kind: "type"; items: { family: string; role: string; where: string | null }[] }
  | { id: string; title: string; kind: "list"; items: string[] }
  | { id: string; title: string; kind: "text"; text: string };
export interface Board {
  ref: string;
  label?: string | null;
  kind: BoardKind;
  title: string;
  about: string | null;
  project: { id: string; name: string };
  chat: { id: string; title: string } | null;
  by: { id: string; name: string } | null;
  version: number;
  versions: { v: number; note: string | null; at: string }[];
  frames: { sections: Section[] } | null;
  flow: { screens: { title: string; note: string | null }[]; taps: { from: number; label: string; to: number }[] } | null;
  files: BoardFile[];
  asks: { id: string; text: string; options: string[] }[];
  answers: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const KINDS: readonly string[] = ["library", "prototype", "images", "pdf", "file"];

export const isBoardCard = (v: unknown): v is BoardCard =>
  isObj(v) && isStr(v.ref) && isStr(v.kind) && isStr(v.title) && typeof v.version === "number" && Array.isArray(v.colours) && Array.isArray(v.files) && typeof v.screens === "number" && typeof v.asks === "number" && typeof v.answered === "number";

export const isBoard = (v: unknown): v is Board =>
  isObj(v) &&
  isStr(v.ref) &&
  KINDS.includes(v.kind as string) &&
  isStr(v.title) &&
  isObj(v.project) &&
  isStr(v.project.id) &&
  typeof v.version === "number" &&
  Array.isArray(v.versions) &&
  Array.isArray(v.files) &&
  Array.isArray(v.asks) &&
  isObj(v.answers);

/** A colour the page may paint: a value crew-server checked (#hex or rgb()), else nothing. */
export const safeColour = (v: string): string | null => (/^(#[0-9a-fA-F]{3,8}|rgba?\([0-9., %]{5,40}\))$/.test(v.trim()) ? v.trim() : null);

/** A board's ID: the project's number (HAR-7), or under its task (EAR-1-B1, a part's EAR-1.2-B1; crew-server boards.ts BOARD_REF). */
export const BOARD_REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(?:(?:\.[0-9]{1,2})?-B[0-9]{1,2})?$/;

/** A board's name: under its task with the version ("EAR-1 · design v1"), else its own ref. */
export const boardName = (b: { ref: string; label?: string | null; version: number }): string => (b.label ? `${b.label} v${b.version}` : b.ref);

/** A file of a board's version, by its URL (crew-server board-files.ts). */
export const fileHref = (ref: string, v: number, name: string) => `/api/boards/${encodeURIComponent(ref)}/v/${v}/${encodeURIComponent(name)}`;
/** A board's own page. */
export const boardHref = (ref: string) => `/board.html?ref=${encodeURIComponent(ref)}`;

export const KIND_WORDS: Record<BoardKind, string> = { library: "design library", prototype: "prototype", images: "images", pdf: "PDF", file: "file" };

/** "18 KB", "2.4 MB". */
export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The card's one quiet line: what's on it. */
export function cardMeta(c: BoardCard): string {
  const parts: string[] = [];
  if (c.kind === "prototype") parts.push(`${c.screens} screen${c.screens === 1 ? "" : "s"}`);
  else if (c.kind === "images") parts.push(`${c.files.length} image${c.files.length === 1 ? "" : "s"}`);
  else if ((c.kind === "pdf" || c.kind === "file") && c.files[0]) parts.push(`${c.files[0].name} · ${sizeText(c.files[0].size)}`);
  else if (c.kind === "library" && c.colours.length) parts.push(`${c.colours.length}${c.colours.length === 6 ? "+" : ""} colours`);
  const open = c.asks - c.answered;
  if (open > 0) parts.push(`${open} question${open === 1 ? "" : "s"} for you`);
  return parts.join(" · ");
}

/** The card's one action: your answers while questions wait (your turn), else what fits the kind. */
export function cardAction(c: BoardCard): { label: string; href: string; yours: boolean } {
  const open = c.asks - c.answered;
  if (open > 0) return { label: `Answer ${open} question${open === 1 ? "" : "s"}`, href: `${boardHref(c.ref)}#questions`, yours: true };
  if (c.kind === "prototype") return { label: "Click through it", href: boardHref(c.ref), yours: false };
  if (c.kind === "pdf") return { label: "Read it", href: boardHref(c.ref), yours: false };
  return { label: "Open", href: boardHref(c.ref), yours: false };
}

/** The taps a prototype's screen has, as the player's buttons. */
export const tapsFrom = (b: Pick<Board, "flow">, screen: number) => (b.flow?.taps ?? []).filter((t) => t.from === screen);

/** A CSV's first rows as cells, for the preview (drawn with textContent). Quoted fields kept whole. */
export function csvRows(text: string, max = 30): string[][] {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") {
        cells.push(cur);
        cur = "";
      } else cur += ch;
    }
    cells.push(cur);
    rows.push(cells);
    if (rows.length >= max) break;
  }
  return rows;
}

/** Why a board can't be shown, in one sentence. */
export function boardError(status: number): string {
  if (status === 404) return "There's no board by that ID.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (status === 0) return "Weemuu can't reach its server right now. Try again in a moment.";
  return "Weemuu couldn't load the board. Try again.";
}
