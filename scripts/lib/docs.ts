// docs.weemuu.com: the pages in apps/docs/pages, their front matter, the checks every page must
// pass, and which pages a change touches (docs/plans/docs-site.md). Pure and synchronous where it
// can be; scripts/docs.ts builds the site from this, tests/docs.test.ts runs the checks.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { parse } from "yaml";

/** The four kinds of page (Diátaxis). Every page is exactly one. */
export const KINDS = ["tutorial", "how-to", "why", "reference"] as const;
export type Kind = (typeof KINDS)[number];

/** Each kind's folder under apps/docs/pages, and its name in the sidebar, in sidebar order. */
export const KIND_INFO: Record<Kind, { dir: string; label: string; blurb: string }> = {
  tutorial: { dir: "start", label: "Start here", blurb: "Lessons from nothing to something that works." },
  "how-to": { dir: "how-to", label: "How-to guides", blurb: "Recipes for a goal you already have." },
  why: { dir: "why", label: "Why it works this way", blurb: "How weemuu thinks, and what it will never do." },
  reference: { dir: "reference", label: "Reference", blurb: "Exact and complete, built from the code where it can be." },
};

export type Front = {
  title: string;
  summary: string;
  kind?: Kind;
  /** Repo paths (files or folders) this page describes: a change to one makes the page stale. */
  covers?: string[];
  /** The release the steps were clicked through on, such as 0.2.0-rc.46. */
  verified?: string;
  /** Sidebar order inside its kind; lower first, then by title. */
  order?: number;
  /** Set on pages scripts/docs-reference.ts writes: the source file to edit instead. */
  generated?: string;
  /** Pages under reference/ that aren't for owners and members but for people building weemuu. */
  builders?: boolean;
};

export type Page = {
  /** Path under apps/docs/pages, with forward slashes: how-to/repo-work.md */
  file: string;
  /** Its address on the site: /how-to/repo-work/ (the home page is /) */
  url: string;
  /** Its Markdown copy: /how-to/repo-work.md (the home page: /index.md) */
  mdUrl: string;
  front: Front;
  /** The Markdown after the front matter. */
  body: string;
  /** Set when the front matter isn't valid YAML. */
  error?: string;
};

export const PAGES_DIR = "apps/docs/pages";
/** Files served as they are (screenshots, generated JSON): copied to the site's root. */
export const PUBLIC_DIR = "apps/docs/public";
export const SITE_URL = "https://docs.weemuu.com";
export const REPO_URL = "https://github.com/tmlunde/weemuu";

const FRONT = /^---\n([\s\S]*?)\n---\n?/;

export function parsePage(file: string, text: string): Page {
  const m = FRONT.exec(text);
  let front = {} as Front;
  let error: string | undefined;
  try {
    front = ((m ? parse(m[1]!) : {}) ?? {}) as Front;
  } catch (e) {
    error = `its front matter isn't valid YAML (quote a value that holds ": "): ${(e as Error).message.split("\n")[0]}`;
  }
  const body = m ? text.slice(m[0].length) : text;
  const stem = file.replace(/\.md$/, "");
  const url = stem === "index" ? "/" : `/${stem.replace(/\/index$/, "")}/`;
  const mdUrl = `/${stem}.md`;
  return { file, url, mdUrl, front, body, ...(error ? { error } : {}) };
}

/** Every page under apps/docs/pages, sorted by file. */
export function loadPages(root: string): Page[] {
  const dir = join(root, PAGES_DIR);
  return walk(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => relative(dir, f).split(sep).join("/"))
    .sort()
    .map((f) => parsePage(f, readFileSync(join(dir, f), "utf8")));
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const RELEASE = /^\d+\.\d+\.\d+(-rc\.\d+)?$/;

/**
 * What a public page must never hold: these are generic, so they can live in a public repo.
 * Real names are kept out by the owner's private pre-push check, not here.
 */
export const LEAKS: { what: string; re: RegExp; fine?: (m: string) => boolean }[] = [
  { what: "an IP address", re: /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g, fine: (m) => /^(127\.|0\.0\.0\.0$)/.test(m) },
  { what: "an email address", re: /[\w.+-]+@(?!example\.(?:com|org)\b)[\w-]+\.[\w.-]+/ },
  { what: "a home-folder path", re: /(?:\/Users\/|\/home\/)[\w.-]+/ },
  { what: "a claude.ai link", re: /claude\.ai\/(?:artifact|chat|code)\// },
];

/** Every problem with the pages, as lines a person can act on; empty when all is well. */
export function checkPages(pages: Page[], root: string): string[] {
  const problems: string[] = [];
  const urls = new Set(pages.flatMap((p) => [p.url, p.mdUrl]));
  const say = (p: Page, s: string) => problems.push(`${PAGES_DIR}/${p.file}: ${s}`);
  for (const p of pages) {
    const f = p.front;
    if (p.error) {
      say(p, p.error);
      continue;
    }
    if (typeof f.title !== "string" || !f.title.trim()) say(p, "needs a title");
    if (typeof f.summary !== "string" || !f.summary.trim()) say(p, "needs a summary (one sentence: what the reader gets)");
    if (p.file === "index.md") continue;
    if (!KINDS.includes(f.kind as Kind)) {
      say(p, `kind must be one of ${KINDS.join(", ")}`);
    } else if (p.file.split("/")[0] !== KIND_INFO[f.kind as Kind].dir) {
      say(p, `a ${f.kind} page belongs in ${KIND_INFO[f.kind as Kind].dir}/`);
    }
    if (!Array.isArray(f.covers) || f.covers.length === 0) say(p, "needs covers: the repo files or folders it describes");
    else for (const c of f.covers) if (typeof c !== "string" || !existsSync(join(root, c))) say(p, `covers ${String(c)}, which doesn't exist`);
    if ((f.kind === "tutorial" || f.kind === "how-to") && !RELEASE.test(String(f.verified ?? ""))) {
      say(p, "needs verified: the release its steps were clicked through on, such as 0.2.0-rc.46");
    }
    if (f.generated !== undefined && !existsSync(join(root, f.generated))) say(p, `generated from ${f.generated}, which doesn't exist`);
    for (const link of internalLinks(p.body)) {
      const path = link.split("#")[0]!;
      if (!path) continue;
      if (path.startsWith("/shots/") || (path.startsWith("/reference/") && path.endsWith(".json"))) {
        if (!existsSync(join(root, PUBLIC_DIR, path))) say(p, `links to ${link}, which doesn't exist`);
      } else if (!urls.has(path)) say(p, `links to ${link}, which is no page`);
    }
  }
  for (const p of pages) {
    const text = `${JSON.stringify(p.front)}\n${p.body}`;
    for (const l of LEAKS) {
      const m = [...text.matchAll(new RegExp(l.re, "g"))].map((x) => x[0]).find((x) => !l.fine?.(x));
      if (m) say(p, `holds ${l.what} (${m}); the docs are public: use example.com or a made-up name`);
    }
  }
  return problems;
}

/** Site-internal link targets in Markdown: [text](/path/) and ![alt](/shots/x.png). */
export function internalLinks(md: string): string[] {
  const out: string[] = [];
  const noCode = md.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  for (const m of noCode.matchAll(/\]\((\/[^)\s]*)\)/g)) out.push(m[1]!);
  return out;
}

/** The pages a change touches: a page is stale when a file it covers, or a file under a folder it covers, changed. */
export function pagesCovering(pages: Page[], changed: string[]): Page[] {
  return pages.filter((p) =>
    (p.front.covers ?? []).some((c) => {
      const dir = c.endsWith("/") ? c : `${c}/`;
      return changed.some((f) => f === c || f.startsWith(dir));
    }),
  );
}

/** Pages of one kind in sidebar order. */
export function ofKind(pages: Page[], kind: Kind, builders = false): Page[] {
  return pages
    .filter((p) => p.front.kind === kind && !!p.front.builders === builders)
    .sort((a, b) => (a.front.order ?? 100) - (b.front.order ?? 100) || a.front.title.localeCompare(b.front.title));
}

/** A heading's anchor: lower case, words joined by -. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
}

/** The page as plain Markdown for AI readers: title, summary, body, where it lives. */
export function pageMarkdown(p: Page): string {
  return `# ${p.front.title}\n\n> ${p.front.summary}\n\n${p.body.trim()}\n\nSource: ${SITE_URL}${p.url}\n`;
}

/** llms.txt (llmstxt.org): what the site is, then every page by kind, one line each. */
export function llmsTxt(pages: Page[]): string {
  const home = pages.find((p) => p.file === "index.md");
  const lines = ["# weemuu docs", "", `> ${home?.front.summary ?? "Docs for weemuu."}`, "", "Every page is also plain Markdown at the same address ending in .md.", ""];
  const section = (label: string, list: Page[]) => {
    if (list.length === 0) return;
    lines.push(`## ${label}`, "");
    for (const p of list) lines.push(`- [${p.front.title}](${SITE_URL}${p.mdUrl}): ${p.front.summary}`);
    lines.push("");
  };
  for (const k of KINDS) section(KIND_INFO[k].label, ofKind(pages, k));
  section("For builders", ofKind(pages, "reference", true));
  lines.push("## Optional", "", `- [Everything in one file](${SITE_URL}/llms-full.txt)`, "");
  return lines.join("\n");
}

/** llms-full.txt: every page's Markdown, in llms.txt order. */
export function llmsFull(pages: Page[]): string {
  const order = [...KINDS.flatMap((k) => ofKind(pages, k)), ...ofKind(pages, "reference", true)];
  return order.map(pageMarkdown).join("\n---\n\n");
}

/** sitemap.xml for docs.weemuu.com: every page, home first. */
export function sitemapXml(pages: Page[]): string {
  const rows = [...pages].sort((a, b) => (a.url === "/" ? -1 : b.url === "/" ? 1 : a.url.localeCompare(b.url))).map((p) => `  <url><loc>${SITE_URL}${p.url}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

/** robots.txt for docs.weemuu.com: everything open, for people, search engines and AI assistants. */
export const ROBOTS = `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
