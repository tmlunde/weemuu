// Weemuu's pictures of the pages a result hands in (crew-server work/hand-in-pages.ts; 28 Nov,
// WEE-16.1 "can not see design"): what GET /api/work/<id>/pages answers, checked, and the words
// under them. Honest about what the pictures lack: scripts are off, so whatever a page's own
// scripts draw is missing; a dark picture like the light one isn't shown twice.
export type PageTheme = "light" | "dark";
export interface PageRender {
  width: 390 | 1280;
  theme: PageTheme;
  url: string;
}
export interface PageShot {
  n: number;
  path: string;
  kind: "page" | "svg";
  scripts: boolean;
  renders: PageRender[];
  darkSame: number[];
  missing: string[];
  note: string | null;
  /** The whole page, served only into Weemuu's sandboxed frame. */
  open: string;
}
export interface PagesStatus {
  state: "making" | "done" | "none";
  pages: PageShot[];
  more: number;
  note: string | null;
}

export const pagesHref = (taskId: string) => `/api/work/${encodeURIComponent(taskId)}/pages`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
/** Only Weemuu's own addresses for this task: never a link an agent wrote. */
const own = (taskId: string, url: unknown): url is string => isStr(url) && url.startsWith(`${pagesHref(taskId)}/`) && !url.includes("..");

/** The server's answer, checked; null when it isn't crew-server's shape. */
export function pagesFrom(taskId: string, body: unknown): PagesStatus | null {
  if (!isObj(body) || (body.state !== "making" && body.state !== "done" && body.state !== "none") || !Array.isArray(body.pages)) return null;
  const pages: PageShot[] = [];
  for (const p of body.pages.slice(0, 4)) {
    if (!isObj(p) || typeof p.n !== "number" || !isStr(p.path) || (p.kind !== "page" && p.kind !== "svg") || !own(taskId, p.open) || !Array.isArray(p.renders)) return null;
    const renders = p.renders.filter((r): r is PageRender => isObj(r) && (r.width === 390 || r.width === 1280) && (r.theme === "light" || r.theme === "dark") && own(taskId, r.url));
    pages.push({
      n: p.n,
      path: p.path,
      kind: p.kind,
      scripts: p.scripts === true,
      renders,
      darkSame: Array.isArray(p.darkSame) ? p.darkSame.filter((w): w is number => w === 390 || w === 1280) : [],
      missing: Array.isArray(p.missing) ? p.missing.filter(isStr).slice(0, 10) : [],
      note: isStr(p.note) ? p.note : null,
      open: p.open,
    });
  }
  return { state: body.state, pages, more: typeof body.more === "number" && body.more > 0 ? body.more : 0, note: isStr(body.note) ? body.note : null };
}

/** "Phone · light", "Desktop · dark". */
export const renderLabel = (r: Pick<PageRender, "width" | "theme">) => `${r.width === 390 ? "Phone" : "Desktop"} · ${r.theme}`;

/** The file's own name, for a short heading: design/cam/preview.html → preview.html. */
export const fileName = (path: string) => path.split("/").at(-1) ?? path;

/** The words under one page's pictures: what they are and what they lack. */
export function pageCaption(p: PageShot): string[] {
  const out: string[] = [];
  if (p.renders.length) out.push("Weemuu's own pictures, made from the handed-in commit with the page's scripts off.");
  if (p.scripts) out.push("This page has scripts of its own. They don't run in these pictures or when you open it, so anything they draw or copy in is missing.");
  if (p.darkSame.length === 2) out.push("Dark looks the same as light here (the page doesn't follow the device's dark setting), so only light is shown.");
  else if (p.darkSame.length === 1) out.push(`At ${p.darkSame[0] === 390 ? "phone" : "desktop"} width dark looks the same as light, so only light is shown there.`);
  if (p.missing.length) out.push(`Not in the commit, so missing here too: ${p.missing.join(", ")}.`);
  if (p.note) out.push(p.note);
  return out;
}

/** The one picture for a card's thumbnail: the first page at desktop width, light, else its first. */
export function thumbOf(st: PagesStatus | null): { url: string; alt: string } | null {
  for (const p of st?.pages ?? []) {
    const r = p.renders.find((x) => x.width === 1280 && x.theme === "light") ?? p.renders[0];
    if (r) return { url: r.url, alt: `Weemuu's picture of ${fileName(p.path)}, ${renderLabel(r).toLowerCase()}` };
  }
  return null;
}

/** The line while pictures are made, or when there are none to show. */
export function statusLine(st: PagesStatus, count: number): string | null {
  if (st.state === "making") return `Weemuu is making pictures of ${count === 1 ? "the page" : `${count} pages`}. They show here in a minute or so.`;
  if (st.note) return st.note;
  return null;
}
