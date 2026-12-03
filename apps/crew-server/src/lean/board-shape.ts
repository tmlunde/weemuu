// What a board may hold (docs/plans/boards.md §1, §3): the shapes a Weemuu sends with show_board,
// checked here before anything is stored. Pure, so it is tested. Words only: nothing here runs.

export const BOARD_KINDS = ["library", "prototype", "images", "pdf", "file"] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

export const BOARD_LIMITS = {
  title: 120,
  about: 2000,
  note: 1000,
  sections: 12,
  items: 60,
  text: 400,
  screens: 12,
  screenBytes: 200 * 1024,
  taps: 60,
  asks: 6,
  options: 4,
  files: 24,
  fileBytes: 10 * 1024 * 1024,
  versionBytes: 40 * 1024 * 1024,
} as const;

/** A library board's frames: sections of colours, type, a list, or plain words. */
export type Section =
  | { id: string; title: string; kind: "colours"; items: { name: string; value: string; where: string | null }[] }
  | { id: string; title: string; kind: "type"; items: { family: string; role: string; where: string | null }[] }
  | { id: string; title: string; kind: "list"; items: string[] }
  | { id: string; title: string; kind: "text"; text: string };
export interface Frames {
  sections: Section[];
}
/** A prototype's screens (their titles and notes) and the taps between them. */
export interface Flow {
  screens: { title: string; note: string | null }[];
  taps: { from: number; label: string; to: number }[];
}
export interface Ask {
  id: string;
  text: string;
  options: string[];
}

/** File types a board takes, by extension, and how each is shown. SVG and HTML files are not taken (v1). */
export const FILE_TYPES: Record<string, { type: string; show: "image" | "pdf" | "text" | "download" }> = {
  png: { type: "image/png", show: "image" },
  jpg: { type: "image/jpeg", show: "image" },
  jpeg: { type: "image/jpeg", show: "image" },
  webp: { type: "image/webp", show: "image" },
  gif: { type: "image/gif", show: "image" },
  pdf: { type: "application/pdf", show: "pdf" },
  csv: { type: "text/csv", show: "text" },
  md: { type: "text/markdown", show: "text" },
  txt: { type: "text/plain", show: "text" },
  json: { type: "application/json", show: "text" },
  xlsx: { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", show: "download" },
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", show: "download" },
  pptx: { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", show: "download" },
  zip: { type: "application/zip", show: "download" },
  mp4: { type: "video/mp4", show: "download" },
  mp3: { type: "audio/mpeg", show: "download" },
};

/** A file's name as stored: its own name only, plain characters, a known type. */
export function fileName(path: string): { name: string; ext: string } | null {
  const base = path.split(/[\\/]/).pop() ?? "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,99}$/.test(base) || base.includes("..")) return null;
  const ext = base.split(".").pop()?.toLowerCase() ?? "";
  return FILE_TYPES[ext] ? { name: base, ext } : null;
}

type Result<T> = { ok: true; value: T } | { ok: false; why: string };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const line = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function readFrames(raw: unknown): Result<Frames> {
  if (!isObj(raw) || !Array.isArray(raw.sections)) return { ok: false, why: "frames needs sections" };
  if (!raw.sections.length || raw.sections.length > BOARD_LIMITS.sections) return { ok: false, why: `frames needs 1 to ${BOARD_LIMITS.sections} sections` };
  const out: Section[] = [];
  for (const [i, s] of raw.sections.entries()) {
    if (!isObj(s)) return { ok: false, why: `section ${i + 1} isn't an object` };
    const id = typeof s.id === "string" && ID.test(s.id) ? s.id : `s${i + 1}`;
    const title = line(s.title, 60);
    if (!title) return { ok: false, why: `section ${i + 1} needs a title` };
    if (s.kind === "text") {
      const text = line(s.text, BOARD_LIMITS.about);
      if (!text) return { ok: false, why: `section ${title} needs its text` };
      out.push({ id, title, kind: "text", text });
      continue;
    }
    if (!Array.isArray(s.items) || !s.items.length || s.items.length > BOARD_LIMITS.items) return { ok: false, why: `section ${title} needs 1 to ${BOARD_LIMITS.items} items` };
    if (s.kind === "list") {
      const items = s.items.map((x) => line(x, BOARD_LIMITS.text));
      if (items.some((x) => !x)) return { ok: false, why: `section ${title} has an empty or long item` };
      out.push({ id, title, kind: "list", items: items as string[] });
    } else if (s.kind === "colours") {
      const items = [];
      for (const x of s.items) {
        const name = isObj(x) ? line(x.name, 60) : null;
        const value = isObj(x) && typeof x.value === "string" && /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9., %]{5,40}\))$/.test(x.value.trim()) ? x.value.trim() : null;
        if (!name || !value) return { ok: false, why: `section ${title}: a colour needs a name and a value like #BFA06A` };
        items.push({ name, value, where: isObj(x) ? line(x.where, 120) : null });
      }
      out.push({ id, title, kind: "colours", items });
    } else if (s.kind === "type") {
      const items = [];
      for (const x of s.items) {
        const family = isObj(x) ? line(x.family, 80) : null;
        const role = isObj(x) ? line(x.role, BOARD_LIMITS.text) : null;
        if (!family || !role) return { ok: false, why: `section ${title}: a typeface needs a family and a role` };
        items.push({ family, role, where: isObj(x) ? line(x.where, 120) : null });
      }
      out.push({ id, title, kind: "type", items });
    } else return { ok: false, why: `section ${title}: kind is colours, type, list or text` };
  }
  return { ok: true, value: { sections: out } };
}

/** A prototype: its screens' HTML (stored as files), their titles, and the taps between them. */
export function readPrototype(raw: unknown): Result<{ html: string[]; flow: Flow }> {
  if (!isObj(raw) || !Array.isArray(raw.screens)) return { ok: false, why: "a prototype needs screens" };
  if (!raw.screens.length || raw.screens.length > BOARD_LIMITS.screens) return { ok: false, why: `a prototype needs 1 to ${BOARD_LIMITS.screens} screens` };
  const html: string[] = [];
  const screens: Flow["screens"] = [];
  for (const [i, s] of raw.screens.entries()) {
    const title = isObj(s) ? line(s.title, 60) : null;
    const body = isObj(s) && typeof s.html === "string" ? s.html : null;
    if (!title || !body?.trim()) return { ok: false, why: `screen ${i + 1} needs a title and its html` };
    if (Buffer.byteLength(body) > BOARD_LIMITS.screenBytes) return { ok: false, why: `screen ${title} is over 200 KB` };
    html.push(body);
    screens.push({ title, note: isObj(s) ? line(s.note, BOARD_LIMITS.text) : null });
  }
  const taps: Flow["taps"] = [];
  const rawTaps = raw.taps === undefined ? [] : raw.taps;
  if (!Array.isArray(rawTaps) || rawTaps.length > BOARD_LIMITS.taps) return { ok: false, why: `taps is a list of at most ${BOARD_LIMITS.taps}` };
  for (const t of rawTaps) {
    const ok = isObj(t) && Number.isInteger(t.from) && Number.isInteger(t.to) && (t.from as number) >= 0 && (t.to as number) >= 0 && (t.from as number) < html.length && (t.to as number) < html.length;
    const label = isObj(t) ? line(t.label, 60) : null;
    if (!ok || !label) return { ok: false, why: "a tap needs from and to (screen numbers from 0) and a label" };
    taps.push({ from: t.from as number, label, to: t.to as number });
  }
  return { ok: true, value: { html, flow: { screens, taps } } };
}

export function readAsks(raw: unknown): Result<Ask[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.length > BOARD_LIMITS.asks) return { ok: false, why: `asks is a list of at most ${BOARD_LIMITS.asks}` };
  const out: Ask[] = [];
  for (const [i, a] of raw.entries()) {
    const text = isObj(a) ? line(a.text, BOARD_LIMITS.text) : null;
    const options = isObj(a) && Array.isArray(a.options) ? a.options.map((o) => line(o, 80)) : [];
    if (!text || options.length < 2 || options.length > BOARD_LIMITS.options || options.some((o) => !o)) return { ok: false, why: `question ${i + 1} needs its text and 2 to ${BOARD_LIMITS.options} options` };
    out.push({ id: `q${i + 1}`, text, options: options as string[] });
  }
  return { ok: true, value: out };
}
