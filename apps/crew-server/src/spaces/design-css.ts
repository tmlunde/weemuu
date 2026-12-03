// Stylesheets as the design reader (design-read.ts) sees them: the CSS of a .css/.scss file, of a
// .vue file's <style> and of an HTML page's <style> blocks, kept at their place so line numbers
// hold; its rules, :root variables and a page's inline style="" attributes. Text only: nothing is
// fetched, nothing run.

/** Comments blanked, so offsets hold. */
export const blankComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/** The <style> blocks of an HTML or Vue file, every other character blanked (newlines kept). */
export const styleBlocks = (text: string) =>
  text.replace(/<style[^>]*>([\s\S]*?)<\/style>|[^\n]/gi, (m, inner: string | undefined) => (inner !== undefined ? m.replace(/<\/?style[^>]*>/gi, (t) => " ".repeat(t.length)) : " "));

/** A rule; `media` when it sits inside @media, @supports or @container (a narrow screen's override). */
export type Rule = { selector: string; body: string; at: number; media?: boolean };
/** Every innermost rule (a rule inside @media counts as itself, marked); @font-face and keyframes too. */
export function cssRules(css: string): Rule[] {
  const text = blankComments(css);
  const ranges: [number, number][] = [];
  const at = /@(media|supports|container)\b[^{;]*\{/gi;
  for (let m = at.exec(text); m; m = at.exec(text)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < text.length && depth > 0; i++) depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0;
    ranges.push([m.index, i]);
  }
  const out: Rule[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const sel = m[1]!.split(";").at(-1)!.trim();
    if (!sel) continue;
    const pos = m.index + m[0].indexOf(sel);
    out.push({ selector: sel.replace(/\s+/g, " "), body: m[2]!, at: pos, ...(ranges.some(([a, b]) => pos > a && pos < b) ? { media: true } : {}) });
  }
  return out;
}

/** The last value a rule body gives a property, or null. */
export function declOf(body: string, prop: string): string | null {
  const re = new RegExp(`(?:^|[;\\s{])${prop.replace(/[-]/g, "\\-")}\\s*:\\s*([^;]+)`, "gi");
  let v: string | null = null;
  for (let m = re.exec(body); m; m = re.exec(body)) v = m[1]!.replace(/!important/i, "").trim();
  return v;
}

/** The custom properties of :root, html and [data-theme] blocks: name to raw value. */
export function rootVars(css: string, into = new Map<string, string>()): Map<string, string> {
  for (const r of cssRules(css)) {
    if (!/^(:root|html|\[data-theme[^\]]*\]|html\[data-theme[^\]]*\])(\s*,\s*(:root|html))*$/i.test(r.selector)) continue;
    const re = /(--[A-Za-z0-9_-]+)\s*:\s*([^;]+)/g;
    for (let m = re.exec(r.body); m; m = re.exec(r.body)) if (!into.has(m[1]!)) into.set(m[1]!, m[2]!.trim());
  }
  return into;
}

/** var(--x) (and var(--x, fallback)) replaced by its value, a few levels deep. */
export function resolveVars(value: string, vars: Map<string, string>): string {
  let v = value;
  for (let n = 0; n < 4 && v.includes("var("); n++) v = v.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^()]*))?\)/g, (_m, name: string, fb: string | undefined) => vars.get(name) ?? fb?.trim() ?? "");
  return v;
}

/** A page's inline style="" attributes, as rules on their tag. */
export function inlineStyles(html: string): Rule[] {
  const out: Rule[] = [];
  const re = /<([a-z][a-z0-9-]*)\b[^>]*?\sstyle\s*=\s*("([^"]*)"|'([^']*)')/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) out.push({ selector: m[1]!.toLowerCase(), body: m[3] ?? m[4] ?? "", at: m.index });
  return out;
}

/** The first family of a font-family value, unquoted. */
export const firstFamily = (v: string) => v.split(",")[0]!.trim().replace(/^["']|["']$/g, "").trim();

/** A selector's role for type: headings, body text, numbers and code, or details. */
export function typeRole(selector: string): "Headings" | "Body text" | "Numbers and code" | "Details" {
  const s = selector.trim().toLowerCase();
  if (/(^|[\s>+~(])(code|pre|kbd|samp)\b|\.(mono|code|numbers?)\b/.test(s)) return "Numbers and code";
  if (/(^|[\s>+~(])h[1-6]\b|\.(display|brand|logo|wordmark|title|heading|headline|h[1-6])(?![\w-])/.test(s)) return "Headings";
  if (/^(html|body|:root|p|main|article)$/.test(s)) return "Body text";
  return "Details";
}

/** A font-weight value as a number string ("300"), or null. */
export function weightWord(v: string | null): string | null {
  const w = v?.trim().toLowerCase();
  if (!w) return null;
  if (w === "normal") return "400";
  if (w === "bold") return "700";
  return /^[1-9]00$/.test(w) ? w : null;
}

const ENTITIES: Record<string, string> = { amp: "&", nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
/** An element's text: tags dropped, a few entities read, spaces collapsed. */
export const textOf = (inner: string) =>
  inner
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#39|[a-z]+);/gi, (m, e: string) => ENTITIES[e.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
