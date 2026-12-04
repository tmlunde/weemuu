// The design library read from a repo, by Weemuu itself (docs/plans/design-library.md, section 4):
// deterministic and free, no agent, nothing run, nothing fetched. Pure over the file list
// connections/repo-files.ts repoFiles gives (no .git, node_modules or links); it also skips build
// folders, reads at most DESIGN_LIMITS.files files and DESIGN_LIMITS.bytes in all, and says
// `partial` when it stops early. Stylesheets are .css/.scss files, a .vue file's <style> and an
// HTML page's <style> blocks and style="" attributes (design-css.ts).
//
// What it reads:
// - Colour: CSS custom properties with a colour value in :root or [data-theme], named by the
//   variable, ordered by how often var() uses them, a near-twin of one already there left out,
//   at most DESIGN_LIMITS.colours; `colors` in token JSON (tokens.json, design-tokens*.json,
//   theme*.json, Style Dictionary layouts); a Tailwind config's theme.colors / extend.colors when it
//   is a plain object literal, read as text (a block with any code in it is skipped whole). A site
//   with no palette of its own: the colours its rules write out.
// - Type: one item per family, ordered by how many rules set it; its role from those rules'
//   selectors (h1–h6, .display, .brand: headings; body: body text; code: numbers), its weights,
//   italic and axes from @font-face, Google Fonts links and the rules; @fontsource packages,
//   Tailwind fontFamily, font variables in :root. A font file the repo ships is the item's picture.
// - Logo: logo*, mark*, favicon.*, apple-touch-icon* and icon.svg at the root or in public/,
//   static/, assets/, brand/, img/; a page's <link rel=icon> and og:image; and with no logo file,
//   the site's name in its header (.brand, .logo, .wordmark…) as a wordmark, in its font, colour
//   and letter-spacing.
// - Icons: *.svg in a folder named icon or icons, up to DESIGN_LIMITS.icons.
// - Components: names and paths of the files in components/ or ui/, up to DESIGN_LIMITS.components.
// Never executed, never inlined: an SVG is only ever shown as a picture.
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { blankComments, cssRules, declOf, firstFamily, inlineStyles, resolveVars, rootVars, styleBlocks, textOf, typeRole, weightWord, type Rule } from "./design-css.ts";
import type { Fact, Preview, Section } from "./design-kinds.ts";

export const DESIGN_LIMITS = { files: 300, bytes: 4 * 1024 * 1024, colours: 24, fonts: 12, logos: 12, icons: 60, components: 40 } as const;

export type RepoFile = { path: string; read: () => Promise<string | null> };
export type ReadItem = {
  /** Stable across reads: read:<repo>:<file>#<name>. */
  key: string;
  section: Exclude<Section, "creatures" | "sound" | "screens">;
  title: string;
  facts: Fact[];
  preview: Preview | null;
  /** The file it was read from, relative to the repo. */
  file: string;
  /** A picture file to show (logos and icons), relative to the repo. */
  picture: string | null;
};
export type DesignRead = { items: ReadItem[]; files: string[]; partial: boolean };

const SKIP = /(^|\/)(node_modules|vendor|dist|build|out|\.next|\.nuxt|\.svelte-kit|\.output|coverage|\.cache|\.turbo|target|__pycache__|\.venv|venv)(\/|$)/;
const humanize = (s: string) => {
  const words = s
    .replace(/^-+|^\$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[-_.\s/]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  if (!words.length) return s;
  const out = words.join(" ");
  return out.charAt(0).toUpperCase() + out.slice(1);
};
const lineAt = (text: string, at: number) => text.slice(0, at).split("\n").length;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// ---- colours ---------------------------------------------------------------------------

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0").toUpperCase();
/** A CSS colour as #RRGGBB, or null: hex (3, 4, 6 or 8 digits; alpha dropped), rgb()/rgba(), hsl()/hsla(). */
export function toHex(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  const h = /^#([0-9a-f]{3,8})$/.exec(v)?.[1];
  if (h) {
    if (h.length === 3 || h.length === 4) return `#${[...h.slice(0, 3)].map((c) => c + c).join("").toUpperCase()}`;
    if (h.length === 6 || h.length === 8) return `#${h.slice(0, 6).toUpperCase()}`;
    return null;
  }
  const fn = /^(rgba?|hsla?)\(\s*([^)]*)\)$/.exec(v);
  if (!fn) return null;
  const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (p: string, scale: number) => (p.endsWith("%") ? (parseFloat(p) / 100) * scale : parseFloat(p));
  if (fn[1]!.startsWith("rgb")) {
    const [r, g, b] = parts.slice(0, 3).map((p) => num(p, 255));
    if ([r, g, b].some((x) => !Number.isFinite(x))) return null;
    return `#${hex2(r!)}${hex2(g!)}${hex2(b!)}`;
  }
  const hue = parseFloat(parts[0]!);
  const s = num(parts[1]!, 1);
  const l = num(parts[2]!, 1);
  if (![hue, s, l].every(Number.isFinite) || !parts[1]!.endsWith("%") || !parts[2]!.endsWith("%")) return null;
  const k = (n: number) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${hex2(f(0) * 255)}${hex2(f(8) * 255)}${hex2(f(4) * 255)}`;
}

type Colour = { name: string; token: string; hex: string; alpha: number; line: number; note?: string };

/** A CSS colour's opacity, 0 to 1: the fourth part of rgba()/hsla() or #RRGGBBAA; 1 otherwise. */
export function alphaOf(raw: string): number {
  const v = raw.trim().toLowerCase();
  const h = /^#([0-9a-f]{4}|[0-9a-f]{8})$/.exec(v)?.[1];
  if (h) return parseInt(h.length === 4 ? h[3]! + h[3]! : h.slice(6), 16) / 255;
  const parts = /^(?:rgba?|hsla?)\(\s*([^)]*)\)$/.exec(v)?.[1]?.split(/[\s,/]+/).filter(Boolean);
  const a = parts?.[3];
  if (!a) return 1;
  const n = a.endsWith("%") ? parseFloat(a) / 100 : parseFloat(a);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1;
}

/** The :root and [data-theme] blocks of a stylesheet, comments blanked so offsets hold. */
function rootBlocks(css: string): { body: string; at: number }[] {
  const text = blankComments(css);
  const out: { body: string; at: number }[] = [];
  const re = /(:root|\[data-theme[^\]]*\]|html\[data-theme[^\]]*\])[^{};]*\{([^{}]*)\}/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ body: m[2]!, at: m.index + m[0].indexOf("{") + 1 });
  return out;
}

function cssColours(css: string): Colour[] {
  const out: Colour[] = [];
  for (const b of rootBlocks(css)) {
    const re = /(--[A-Za-z0-9_-]+)\s*:\s*([^;]+);?/g;
    for (let m = re.exec(b.body); m; m = re.exec(b.body)) {
      const hex = toHex(m[2]!);
      if (!hex) continue;
      // A comment on the same line after it is its note ("restrained red, used sparingly").
      const at = b.at + m.index + m[0].length;
      const rest = css.slice(at, css.indexOf("\n", at) < 0 ? css.length : css.indexOf("\n", at));
      const note = /^\s*\/\*\s*([^*]{1,160}?)\s*\*\//.exec(rest)?.[1];
      out.push({ name: humanize(m[1]!.slice(2)), token: m[1]!, hex, alpha: alphaOf(m[2]!), line: lineAt(css, b.at + m.index), ...(note ? { note } : {}) });
    }
  }
  return out;
}

const COLOUR_IN = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;
const COLOUR_PROPS = /^(color|background|background-color|border|border-color|border-top|border-bottom|fill|stroke|outline-color)$/i;
/** Colours written straight into rules (no variable): for a site with no palette of its own. */
function literalColours(css: string): (Colour & { uses: number })[] {
  const by = new Map<string, Colour & { uses: number }>();
  for (const r of cssRules(css)) {
    if (/^(@|:root$|from$|to$|\d)/.test(r.selector)) continue;
    const re = /([a-z-]+)\s*:\s*([^;]+)/gi;
    for (let m = re.exec(r.body); m; m = re.exec(r.body)) {
      if (!COLOUR_PROPS.test(m[1]!)) continue;
      for (const c of m[2]!.match(COLOUR_IN) ?? []) {
        const hex = toHex(c);
        if (!hex) continue;
        const alpha = alphaOf(c);
        const id = `${hex}|${alpha.toFixed(2)}`;
        const seen = by.get(id);
        if (seen) seen.uses++;
        else {
          const what = /^color$/i.test(m[1]!) ? "text" : m[1]!.replace(/-color$/i, "");
          const sel = r.selector.split(",")[0]!.trim().split(" ").at(-1)!;
          by.set(id, { name: humanize(`${sel.replace(/^[.#]/, "")} ${what}`), token: c.trim(), hex, alpha, line: lineAt(css, r.at), uses: 1 });
        }
      }
    }
  }
  return [...by.values()];
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/**
 * Two colours a person can't tell apart: the same opacity and a few steps apart. Within one
 * stylesheet the author's own steps count (a dark surface and the next one up); another page's
 * colour that close to one already kept is that page's variant of it.
 */
const nearly = (a: Colour & { file: string }, b: Colour & { file: string }) => Math.abs(a.alpha - b.alpha) < 0.05 && Math.hypot(...rgbOf(a.hex).map((x, i) => x - rgbOf(b.hex)[i]!)) < (a.file === b.file ? 6 : 16);

/** Colours in a token file: colors/colours/color at any depth, plain values or {value}/{$value}. */
function jsonColours(text: string): Colour[] {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return [];
  }
  const out: Colour[] = [];
  const lineOf = (key: string) => {
    const at = text.indexOf(`"${key}"`);
    return at < 0 ? 1 : lineAt(text, at);
  };
  const walk = (v: unknown, path: string[], inColours: boolean, depth: number) => {
    if (depth > 6 || out.length >= DESIGN_LIMITS.colours) return;
    if (typeof v === "string") {
      const hex = inColours ? toHex(v) : null;
      if (hex && path.length) out.push({ name: humanize(path.join(" ")), token: path.join("."), hex, alpha: 1, line: lineOf(path.at(-1)!) });
      return;
    }
    if (!v || typeof v !== "object" || Array.isArray(v)) return;
    const o = v as Record<string, unknown>;
    const tokenValue = o.value ?? o.$value;
    if (typeof tokenValue === "string" && inColours) return walk(tokenValue, path, true, depth + 1);
    for (const [k, x] of Object.entries(o)) {
      const isColours = /^(colou?rs?)$/i.test(k);
      walk(x, isColours && !inColours ? [] : [...path, k], inColours || isColours, depth + 1);
    }
  };
  walk(doc, [], false, 0);
  return out;
}

// A plain object literal, read as text: keys, strings, numbers, arrays of strings and nested objects only.
type Lit = string | number | Lit[] | { [k: string]: Lit };
/** The literal after `key:` in the text, or null when there is none or it holds any code. */
export function literalAfter(text: string, key: string, from = 0): { value: Lit; at: number } | null {
  const re = new RegExp(`(?:^|[\\s{,])["']?${key}["']?\\s*:\\s*`, "g");
  re.lastIndex = from;
  const m = re.exec(text);
  if (!m) return null;
  let i = m.index + m[0].length;
  const ws = () => {
    for (;;) {
      while (i < text.length && /\s/.test(text[i]!)) i++;
      if (text.startsWith("//", i)) i = text.indexOf("\n", i) < 0 ? text.length : text.indexOf("\n", i);
      else if (text.startsWith("/*", i)) i = text.indexOf("*/", i) < 0 ? text.length : text.indexOf("*/", i) + 2;
      else return;
    }
  };
  const fail = Symbol("code");
  const str = (): string | typeof fail => {
    const q = text[i];
    if (q !== '"' && q !== "'") return fail;
    const end = text.indexOf(q, i + 1);
    if (end < 0 || text.slice(i + 1, end).includes("\n") || text.slice(i + 1, end).includes("\\")) return fail;
    const s = text.slice(i + 1, end);
    i = end + 1;
    return s;
  };
  const value = (depth: number): Lit | typeof fail => {
    if (depth > 6) return fail;
    ws();
    const c = text[i];
    if (c === '"' || c === "'") return str();
    if (c && /[0-9]/.test(c)) {
      const n = /^[0-9.]+/.exec(text.slice(i))![0];
      i += n.length;
      return Number(n);
    }
    if (c === "[") {
      i++;
      const arr: Lit[] = [];
      for (;;) {
        ws();
        if (text[i] === "]") {
          i++;
          return arr;
        }
        const v = value(depth + 1);
        if (v === fail) return fail;
        arr.push(v);
        ws();
        if (text[i] === ",") i++;
        else if (text[i] !== "]") return fail;
      }
    }
    if (c === "{") {
      i++;
      const obj: Record<string, Lit> = {};
      for (;;) {
        ws();
        if (text[i] === "}") {
          i++;
          return obj;
        }
        let k: string | typeof fail;
        if (text[i] === '"' || text[i] === "'") k = str();
        else {
          const id = /^[A-Za-z_$][\w$-]*|^[0-9]+/.exec(text.slice(i))?.[0];
          if (!id) return fail;
          i += id.length;
          k = id;
        }
        if (k === fail) return fail;
        ws();
        if (text[i] !== ":") return fail;
        i++;
        const v = value(depth + 1);
        if (v === fail) return fail;
        obj[k] = v;
        ws();
        if (text[i] === ",") i++;
        else if (text[i] !== "}") return fail;
      }
    }
    return fail;
  };
  const at = i;
  const v = value(0);
  return v === fail ? null : { value: v, at };
}

function tailwindColours(text: string): Colour[] {
  const out: Colour[] = [];
  const theme = text.search(/\btheme\s*:/);
  if (theme < 0) return out;
  for (let from = theme, n = 0; n < 2; n++) {
    const found = literalAfter(text, "colors", from);
    if (!found) break;
    from = found.at + 1;
    const walk = (v: Lit, path: string[]) => {
      if (typeof v === "string") {
        const hex = toHex(v);
        if (hex && path.length) out.push({ name: humanize(path.filter((p) => p !== "DEFAULT").join(" ")), token: path.join("-"), hex, alpha: 1, line: lineAt(text, found.at) });
      } else if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
    };
    walk(found.value, []);
  }
  return out;
}

// ---- type -------------------------------------------------------------------------------

/** Where a font is loaded from: a Google Fonts link, a font file, a package, a config. */
type Loaded = { family: string; file: string; line: number; source: string; weights: string[]; italic: boolean; axes: string[]; google?: string; fontFile?: string; hint?: string };
/** A rule that sets a font: its family, the role its selector gives it, its weight and style. */
type Use = { family: string; roles: string[]; weight: string | null; italic: boolean; file: string; line: number };
const GENERIC = /^(serif|sans-serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive|fantasy|inherit|initial|unset|-apple-system|blinkmacsystemfont|georgia|arial|helvetica|times new roman|var\(.*)$/i;
const ROLE_ORDER = ["Headings", "Body text", "Numbers and code", "Details"];
const FONT_FILE = /\.(woff2?|ttf|otf)$/i;
const hintOf = (name: string): string | undefined => (/mono|code/i.test(name) ? "Numbers and code" : /display|head|title/i.test(name) ? "Headings" : /body|text|sans|base|serif/i.test(name) ? "Body text" : undefined);
const weightRange = (v: string | null): string | null => {
  const w = weightWord(v);
  if (w) return w;
  const r = /^([1-9]00)\s*(?:\s|\.\.)\s*([1-9]00)$/.exec(v?.trim() ?? "");
  return r ? `${r[1]}–${r[2]}` : null;
};

/** A path a page or stylesheet names, as a repo path, if the repo has it. Never fetched. */
function repoPath(from: string, href: string, paths: Set<string>): string | null {
  let p = href.trim().replace(/^["']|["']$/g, "");
  if (!p || /^(data|javascript|mailto|blob):/i.test(p)) return null;
  const abs = /^(?:https?:)?\/\/[^/]+(\/[^?#]*)?/i.exec(p);
  if (abs) p = abs[1] ?? "/";
  p = p.split(/[?#]/)[0]!;
  try {
    p = decodeURIComponent(p);
  } catch {
    return null;
  }
  const tries = p.startsWith("/") ? [p.slice(1), `public${p}`, `static${p}`] : [posix.join(posix.dirname(from), p)];
  for (const t of tries.map((x) => posix.normalize(x))) if (!t.startsWith("..") && paths.has(t)) return t;
  return null;
}

/** @font-face rules and font variables in :root: where fonts come from, in a stylesheet. */
function cssLoaded(css: string, file: string, paths: Set<string>): Loaded[] {
  const out: Loaded[] = [];
  for (const r of cssRules(css)) {
    if (/^@font-face$/i.test(r.selector)) {
      const fam = declOf(r.body, "font-family");
      if (!fam) continue;
      const w = weightRange(declOf(r.body, "font-weight"));
      const url = [...(declOf(r.body, "src") ?? "").matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((m) => m[2]!).find((u) => FONT_FILE.test(u.split(/[?#]/)[0]!));
      const fontFile = url ? (repoPath(file, url, paths) ?? undefined) : undefined;
      out.push({ family: firstFamily(fam), file, line: lineAt(css, r.at), source: "Font file", weights: w ? [w] : [], italic: /italic|oblique/i.test(declOf(r.body, "font-style") ?? ""), axes: [], ...(fontFile ? { fontFile } : {}) });
    } else if (/^(:root|html)$/i.test(r.selector)) {
      const re = /(--[A-Za-z0-9_-]*font[A-Za-z0-9_-]*)\s*:\s*([^;]+)/g;
      for (let d = re.exec(r.body); d; d = re.exec(r.body)) {
        const fam = firstFamily(d[2]!);
        if (!fam || GENERIC.test(fam) || toHex(fam) || /^[\d.]/.test(fam)) continue;
        out.push({ family: fam, file, line: lineAt(css, r.at), source: "CSS variable", weights: [], italic: false, axes: [], hint: hintOf(d[1]!) ?? humanize(d[1]!.slice(2)) });
      }
    }
  }
  return out;
}

/** Every rule that sets a font-family, with what its selector says the text is. */
function cssUses(rules: Rule[], text: string, file: string, vars: Map<string, string>): Use[] {
  const out: Use[] = [];
  for (const r of rules) {
    if (r.selector.startsWith("@")) continue;
    const raw = declOf(r.body, "font-family");
    if (!raw) continue;
    const fam = firstFamily(resolveVars(raw, vars));
    if (!fam || GENERIC.test(fam)) continue;
    const roles = [...new Set(r.selector.split(",").map(typeRole))];
    out.push({ family: fam, roles, weight: weightWord(resolveVars(declOf(r.body, "font-weight") ?? "", vars)), italic: /italic/i.test(declOf(r.body, "font-style") ?? ""), file, line: lineAt(text, r.at) });
  }
  return out;
}

function packageFonts(text: string, file: string): Loaded[] {
  let pkg: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try {
    pkg = JSON.parse(text) as typeof pkg;
  } catch {
    return [];
  }
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  return deps
    .map((d) => /^@fontsource(?:-variable)?\/([a-z0-9-]+)$/.exec(d)?.[1])
    .filter((n): n is string => !!n)
    .map((n) => ({ family: n.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "), file, line: lineAt(text, text.indexOf(n)), source: "Font package", weights: [], italic: false, axes: [] }));
}

const AXIS_NAMES: Record<string, string> = { opsz: "Optical size", wdth: "Width", slnt: "Slant", GRAD: "Grade", SOFT: "Softness", WONK: "Wonky" };
/** A Google Fonts spec as the library may load it again: a name and its axes, nothing else. */
const GOOGLE_SPEC = /^[A-Za-z0-9 ]{1,60}(:[A-Za-z,]{1,40}@[0-9.,;]{1,300})?$/;

function googleFonts(html: string, file: string): Loaded[] {
  const out: Loaded[] = [];
  const re = /fonts\.googleapis\.com\/css2?\?([^"'\s>]+)/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const q = m[1]!.replace(/&amp;/g, "&");
    for (const part of q.split("&")) {
      const fam = /^family=([^&]+)/.exec(part)?.[1];
      if (!fam) continue;
      let decoded: string;
      try {
        decoded = decodeURIComponent(fam.replace(/\+/g, " "));
      } catch {
        continue;
      }
      // css2 can name several families in one family= with |, as the old css API did.
      for (const one of decoded.split("|")) {
        const [name, spec] = one.split(":");
        const [axesText, tuplesText] = spec?.includes("@") ? spec.split("@") : ["", spec ?? ""];
        const axes = axesText ? axesText.split(",") : [];
        const tuples = tuplesText ? tuplesText.split(";").map((t) => t.split(",")) : [];
        const wi = axes.indexOf("wght");
        const ii = axes.indexOf("ital");
        const weights = axes.length
          ? wi < 0
            ? []
            : tuples.map((t) => t[wi]?.replace("..", "–") ?? "").filter((w) => /^[1-9]00(–[1-9]00)?$/.test(w))
          : tuples.flat().map((w) => w.replace(/i(talic)?$/, "")).filter((w) => /^\d{3}$/.test(w));
        const italic = (ii >= 0 && tuples.some((t) => t[ii] === "1")) || tuples.flat().some((w) => /^\d{3}i(talic)?$/.test(w));
        const others = axes.flatMap((a, k) => {
          if (a === "wght" || a === "ital") return [];
          const vals = [...new Set(tuples.map((t) => t[k] ?? ""))].filter(Boolean);
          return vals.length ? [`${AXIS_NAMES[a] ?? a} ${vals.join(", ").replace(/\.\./g, "–")}`] : [];
        });
        const full = `${name!.trim()}${spec && axes.length ? `:${spec}` : ""}`;
        out.push({ family: name!.trim(), file, line: lineAt(html, m.index), source: "Google Fonts", weights, italic, axes: others, ...(GOOGLE_SPEC.test(full) ? { google: full } : GOOGLE_SPEC.test(name!.trim()) ? { google: name!.trim() } : {}) });
      }
    }
  }
  return out;
}

function tailwindFonts(text: string, file: string): Loaded[] {
  const found = literalAfter(text, "fontFamily", Math.max(0, text.search(/\btheme\s*:/)));
  if (!found || typeof found.value !== "object" || Array.isArray(found.value)) return [];
  return Object.entries(found.value).flatMap(([k, v]): Loaded[] => {
    const fam = Array.isArray(v) ? v[0] : v;
    return typeof fam === "string" && !GENERIC.test(firstFamily(fam))
      ? [{ family: firstFamily(fam), file, line: lineAt(text, found.at), source: "Tailwind config", weights: [], italic: false, axes: [], hint: k === "mono" ? "Numbers and code" : k === "display" || k === "heading" ? "Headings" : "Body text" }]
      : [];
  });
}

const SOURCE_WORD: Record<string, string> = { "Google Fonts": "Web font", "Font file": "Font file", "Font package": "Font package", "Tailwind config": "Text", "CSS variable": "Text" };
const byWeight = (a: string, b: string) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b);

// ---- logos: files, a page's icons and share image, a text wordmark -----------------------------

const LOGO_FOLDER = /(^|\/)(public|static|assets|brand|branding|img|images)\//i;
const logoKind = (name: string): "logo" | "logo-reversed" | "mark" | "favicon" | null => {
  const n = name.toLowerCase();
  if (/^(favicon|apple-touch-icon)/.test(n)) return "favicon";
  if (/^mark/.test(n) || n === "icon.svg") return "mark";
  if (/^logo/.test(n)) return /(revers|invers|white|dark|negative)/.test(n) ? "logo-reversed" : "logo";
  return null;
};
const PICTURE = /\.(svg|png|jpe?g|webp|gif)$/i;
const COMPONENT = /\.(tsx|jsx|vue|svelte)$/i;
const NOT_COMPONENT = /(\.test|\.spec|\.stories|\.story|\.d)\.[a-z]+$|^index\./i;
/** The classes a site's name usually wears in its header. */
const WORDMARK_CLASS = /^(brand|logo|wordmark|site-title|site-name|site-logo|navbar-brand|logotype)$/i;

const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3] ?? "") : null;
};

type Page = { file: string; html: string; css: string };
type Wordmark = { text: string; file: string; line: number; cls: string; img: string | null };

/** The site's name in its header: an element with a brand or logo class, its text or its picture. */
function findWordmark(pages: Page[], paths: Set<string>): Wordmark | null {
  for (const p of pages) {
    const re = /<([a-z][a-z0-9]*)\b([^>]*\sclass\s*=\s*["']([^"']*)["'][^>]*)>([\s\S]{0,600}?)<\/\1\s*>/gi;
    for (let m = re.exec(p.html); m; m = re.exec(p.html)) {
      const cls = m[3]!.split(/\s+/).find((c) => WORDMARK_CLASS.test(c));
      if (!cls) continue;
      const inner = m[4]!;
      const src = /<img\b[^>]*>/i.exec(inner)?.[0];
      const img = src ? repoPath(p.file, attr(src, "src") ?? "", paths) : null;
      const text = textOf(inner.replace(/<(script|style|svg)[\s\S]*?<\/\1>/gi, " "));
      if (img && PICTURE.test(img)) return { text, file: p.file, line: lineAt(p.html, m.index), cls, img };
      if (text && text.length <= 40 && /\p{L}/u.test(text)) return { text, file: p.file, line: lineAt(p.html, m.index), cls, img: null };
    }
  }
  return null;
}

/** What the rules for one class say about a font, a colour and letter-spacing, the later winning. */
function classLook(pages: Page[], cls: string, vars: Map<string, string>): Record<string, string> {
  const look: Record<string, string> = {};
  const own = new RegExp(`\\.${cls.replace(/[-]/g, "\\-")}(?![\\w-])[^\\s>+~]*$`);
  for (const p of pages)
    for (const r of cssRules(p.css)) {
      if (r.media || r.selector.startsWith("@") || !r.selector.split(",").some((s) => own.test(s.trim()))) continue;
      for (const prop of ["font-family", "letter-spacing", "color", "font-weight", "font-style", "text-transform", "font-size"]) {
        const v = declOf(r.body, prop);
        if (v) look[prop] = resolveVars(v, vars).trim();
      }
    }
  return look;
}

/** The page's own background and text colour, from body (or html). */
function pageLook(pages: Page[], vars: Map<string, string>): { bg: string | null; ink: string | null; weight: string | null } {
  let bg: string | null = null;
  let ink: string | null = null;
  let weight: string | null = null;
  for (const p of pages)
    for (const r of cssRules(p.css)) {
      if (r.media || !/^(html|body)$/i.test(r.selector)) continue;
      const b = declOf(r.body, "background-color") ?? declOf(r.body, "background");
      const c = declOf(r.body, "color");
      bg ??= b ? (resolveVars(b, vars).match(COLOUR_IN)?.map(toHex).find(Boolean) ?? null) : null;
      ink ??= c ? toHex(resolveVars(c, vars)) : null;
      weight ??= weightWord(declOf(r.body, "font-weight"));
    }
  return { bg, ink, weight };
}

/** The repo's label in paths, "photon-scan" for example-org/photon-scan. */
export const repoLabel = (repo: string) => repo.split("/").filter(Boolean).at(-1) ?? repo;
const keyOf = (repo: string, file: string, name: string) => clip(`read:${repoLabel(repo)}:${file}#${name}`, 500);
/** The home page first, then the other pages in path order. */
const pageOrder = (a: string, b: string) => Number(!/^(public\/|src\/)?index\.html?$/i.test(a)) - Number(!/^(public\/|src\/)?index\.html?$/i.test(b)) || a.localeCompare(b);

/** The design library a repo already has, read from its files. Pure over `files`; reads only. */
export async function readDesignFiles(repo: string, files: RepoFile[]): Promise<DesignRead> {
  const label = repoLabel(repo);
  const where = (file: string, line?: number) => `${label}:${file}${line ? `:${line}` : ""}`;
  const usable = files.map((f) => ({ ...f, path: f.path.split("\\").join("/") })).filter((f) => !SKIP.test(f.path)).sort((a, b) => a.path.localeCompare(b.path));
  const paths = new Set(usable.map((f) => f.path));
  const items: ReadItem[] = [];
  const read: string[] = [];
  let partial = false;
  let bytes = 0;
  const text = async (f: RepoFile): Promise<string | null> => {
    if (read.length >= DESIGN_LIMITS.files || bytes >= DESIGN_LIMITS.bytes) {
      partial = true;
      return null;
    }
    const t = await f.read();
    if (t === null) return null;
    bytes += Buffer.byteLength(t);
    read.push(f.path);
    return t;
  };

  const colours: (Colour & { file: string })[] = [];
  const loaded: Loaded[] = [];
  /** Stylesheets (a .css file, a .vue file's or a page's <style>), and the pages themselves. */
  const sheets: { file: string; css: string; inline: Rule[] }[] = [];
  const pages: Page[] = [];
  for (const f of usable) {
    const name = posix.basename(f.path);
    const lower = name.toLowerCase();
    if (/\.(css|scss)$/i.test(name)) {
      const t = await text(f);
      if (t) {
        sheets.push({ file: f.path, css: t, inline: [] });
        colours.push(...cssColours(t).map((c) => ({ ...c, file: f.path })));
      }
    } else if (lower.endsWith(".vue")) {
      const t = await text(f);
      if (t) {
        const css = styleBlocks(t);
        sheets.push({ file: f.path, css, inline: [] });
        colours.push(...cssColours(css).map((c) => ({ ...c, file: f.path })));
      }
    } else if (/^(tokens|design-tokens[\w.-]*|theme[\w.-]*|colou?rs?[\w.-]*)\.json$/i.test(name) || (/(^|\/)tokens\//i.test(f.path) && lower.endsWith(".json"))) {
      const t = await text(f);
      if (t) colours.push(...jsonColours(t).map((c) => ({ ...c, file: f.path })));
    } else if (/^tailwind\.config\.(js|cjs|mjs|ts)$/i.test(name)) {
      const t = await text(f);
      if (t) {
        colours.push(...tailwindColours(t).map((c) => ({ ...c, file: f.path })));
        loaded.push(...tailwindFonts(t, f.path));
      }
    } else if (lower === "package.json") {
      const t = await text(f);
      if (t) loaded.push(...packageFonts(t, f.path));
    } else if (/\.html?$/i.test(name)) {
      const t = await text(f);
      if (t) {
        loaded.push(...googleFonts(t, f.path));
        const css = styleBlocks(t);
        sheets.push({ file: f.path, css, inline: inlineStyles(t) });
        colours.push(...cssColours(css).map((c) => ({ ...c, file: f.path })));
        pages.push({ file: f.path, html: t, css });
      }
    }
  }
  pages.sort((a, b) => pageOrder(a.file, b.file));
  const vars = new Map<string, string>();
  for (const s of sheets) rootVars(s.css, vars);

  // Colours: the palette's variables, ordered by how often the styles use them; a near-twin of a
  // colour already there is left out. A site with no palette of its own: the colours its rules use.
  const allCss = sheets.map((s) => s.css + s.inline.map((r) => r.body).join(";")).join("\n");
  const usesOf = (token: string) => (token.startsWith("--") ? (allCss.match(new RegExp(`var\\(\\s*${token.replace(/[-]/g, "\\-")}\\s*[,)]`, "g"))?.length ?? 0) : 0);
  let palette = colours.map((c, n) => ({ ...c, uses: usesOf(c.token), n }));
  if (palette.length < 3) {
    const literal = sheets.flatMap((s) => literalColours(s.css).map((c) => ({ ...c, file: s.file, n: 0 })));
    palette.push(...literal.filter((c) => c.uses >= 2 || literal.length <= 6).map((c, n) => ({ ...c, n: palette.length + n })));
  }
  palette = palette.sort((a, b) => b.uses - a.uses || a.n - b.n);
  const kept: typeof palette = [];
  const seenColour = new Set<string>();
  for (const c of palette) {
    const id = `${c.token}|${c.hex}`;
    // Another page saying the same variable again (menu.html's own :root) is that page's
    // override, not another colour. (A [data-theme] block names its own variables.)
    if (seenColour.has(id) || seenColour.has(c.token) || kept.some((k) => nearly(k, c))) continue;
    seenColour.add(id);
    if (c.token.startsWith("--")) seenColour.add(c.token);
    if (kept.length >= DESIGN_LIMITS.colours) {
      partial = true;
      break;
    }
    kept.push(c);
  }
  const pageBg = pageLook(pages, vars);
  for (const c of kept) {
    const see = c.alpha < 1 ? `${c.hex} at ${Math.round(c.alpha * 100)} %` : c.hex;
    items.push({
      key: keyOf(repo, c.file, c.token),
      section: "colour",
      title: clip(c.name, 200),
      facts: [
        { label: "Value", value: see },
        { label: "Token", value: clip(c.token, 200) },
        ...(c.uses ? [{ label: "Used", value: c.uses === 1 ? "once" : `${c.uses} times` }] : []),
        ...(c.note ? [{ label: "Note", value: clip(c.note, 200) }] : []),
        { label: "Lives in", value: clip(where(c.file, c.line), 200) },
      ],
      preview: { kind: "swatch", hex: c.hex, ...(c.alpha < 1 ? { alpha: Math.round(c.alpha * 100) / 100, ...(pageBg.bg ? { on: pageBg.bg } : {}) } : {}) },
      file: c.file,
      picture: null,
    });
  }
  const colourName = (hex: string | null) => (hex ? (kept.find((c) => c.hex === hex && c.alpha === 1)?.name ?? null) : null);

  // Type: one item per family, ordered by how many rules use it; its roles from those rules'
  // selectors (h1, .display, .brand: headings; body: body text), its weights and styles from
  // where it is loaded and where it is used.
  const uses = sheets.flatMap((s) => [...cssUses(cssRules(s.css), s.css, s.file, vars), ...cssUses(s.inline, s.css, s.file, vars)]);
  for (const s of sheets) loaded.push(...cssLoaded(s.css, s.file, paths));
  const families = new Map<string, { loaded: Loaded[]; uses: Use[]; n: number }>();
  const famOf = (f: string) => {
    const k = f.toLowerCase();
    if (!families.has(k)) families.set(k, { loaded: [], uses: [], n: families.size });
    return families.get(k)!;
  };
  for (const l of loaded) famOf(l.family).loaded.push(l);
  for (const u of uses) famOf(u.family).uses.push(u);
  const ranked = [...families.values()].sort((a, b) => b.uses.length - a.uses.length || a.n - b.n);
  for (const fam of ranked.slice(0, DESIGN_LIMITS.fonts)) {
    const first = fam.loaded[0] ?? null;
    const family = first?.family ?? fam.uses[0]!.family;
    const at = first ?? fam.uses[0]!;
    const usedRoles = new Set(fam.uses.flatMap((u) => u.roles));
    if (usedRoles.size > 1) usedRoles.delete("Details");
    const hints = fam.loaded.map((l) => l.hint).filter((h): h is string => !!h);
    const roles = usedRoles.size ? ROLE_ORDER.filter((r) => usedRoles.has(r)) : hints.length ? [...new Set(hints)] : [...new Set(fam.loaded.map((l) => SOURCE_WORD[l.source] ?? l.source))];
    const weights = [...new Set([...fam.loaded.flatMap((l) => l.weights), ...fam.uses.map((u) => u.weight).filter((w): w is string => !!w)])].sort(byWeight);
    const italic = fam.loaded.some((l) => l.italic) || fam.uses.some((u) => u.italic);
    const axes = [...new Set(fam.loaded.flatMap((l) => l.axes))];
    const google = fam.loaded.find((l) => l.google)?.google;
    const fontFile = fam.loaded.find((l) => l.fontFile)?.fontFile;
    const sources = [...new Set(fam.loaded.map((l) => (l.source === "Font file" && l.fontFile ? `Font file ${l.fontFile}` : l.source === "Font package" ? "@fontsource package" : l.source)))];
    // The weight its text is set in most; else the heaviest it loads.
    const counted = new Map<string, number>();
    for (const u of fam.uses) if (u.weight) counted.set(u.weight, (counted.get(u.weight) ?? 0) + 1);
    const mainWeight = [...counted].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (weights.length && /^\d{3}$/.test(weights.at(-1)!) ? weights.at(-1)! : null);
    const mono = /mono|code/i.test(family) || roles[0] === "Numbers and code";
    items.push({
      key: keyOf(repo, at.file, `font:${family}`),
      section: "type",
      title: clip(family, 200),
      facts: [
        { label: "Font", value: clip(family, 200) },
        { label: "Role", value: roles.join(", ") },
        ...(weights.length ? [{ label: "Weight", value: weights.join(", ") }] : []),
        ...(italic ? [{ label: "Style", value: fam.uses.some((u) => !u.italic) || !fam.loaded.every((l) => l.italic) ? "Roman and italic" : "Italic" }] : []),
        ...(axes.length ? [{ label: "Axes", value: clip(axes.join("; "), 200) }] : []),
        ...(sources.length ? [{ label: "Source", value: clip(sources.join(", "), 200) }] : []),
        ...(fam.uses.length ? [{ label: "Used", value: fam.uses.length === 1 ? "in 1 rule" : `in ${fam.uses.length} rules` }] : []),
        { label: "Lives in", value: clip(where(at.file, at.line), 200) },
      ],
      preview: {
        kind: "type",
        font: clip(family, 80),
        ...(mono ? { mono: true } : {}),
        ...(mainWeight && /^\d{3}$/.test(mainWeight) ? { weight: Number(mainWeight) } : {}),
        ...(roles[0] === "Headings" ? { size: 30, role: "Headings" } : roles[0] === "Body text" ? { role: "Body text" } : {}),
        ...(google ? { google } : {}),
        ...(fontFile ? { file: true } : {}),
      },
      file: at.file,
      picture: fontFile ?? null,
    });
  }
  if (families.size > DESIGN_LIMITS.fonts) partial = true;

  // Logos: the site's name in its header when it has no logo file (its text, set in its font,
  // colour and letter-spacing), the logo files, the page's icon and its share image.
  const logoItems: ReadItem[] = [];
  const logoPaths = new Set<string>();
  const pushLogo = (path: string, kind: "logo" | "logo-reversed" | "mark" | "favicon" | "picture", extra: { title?: string; facts?: Fact[] } = {}) => {
    if (logoPaths.has(path)) return;
    logoPaths.add(path);
    if (logoItems.length >= DESIGN_LIMITS.logos) {
      partial = true;
      return;
    }
    const name = posix.basename(path);
    const word = kind === "favicon" ? (name.toLowerCase().startsWith("apple") ? "Home-screen icon" : "Favicon") : kind === "mark" ? "Mark" : kind === "logo-reversed" ? "Logo, reversed" : kind === "picture" ? "Share image" : "Logo";
    const title = extra.title ?? word;
    logoItems.push({
      key: keyOf(repo, path, kind === "picture" ? "share" : kind),
      section: "logo",
      title: logoItems.some((i) => i.title === title) ? `${title} (${name})` : title,
      facts: [{ label: "Value", value: name.split(".").at(-1)!.toUpperCase() }, { label: "File", value: clip(path, 200) }, ...(extra.facts ?? []), { label: "Lives in", value: clip(where(path), 200) }],
      preview: { kind, picture: true },
      file: path,
      picture: path,
    });
  };
  for (const f of usable) {
    const name = posix.basename(f.path);
    const kind = (LOGO_FOLDER.test(f.path) || !f.path.includes("/")) && PICTURE.test(name) ? logoKind(name) : null;
    if (kind) pushLogo(f.path, kind);
  }
  const mark = findWordmark(pages, paths);
  if (mark?.img && !logoItems.some((i) => i.preview?.kind === "logo" || i.preview?.kind === "mark")) pushLogo(mark.img, "logo", { facts: [{ label: "Used in", value: clip(`.${mark.cls} on ${mark.file}`, 200) }] });
  for (const p of pages) {
    for (const tag of p.html.match(/<link\b[^>]*>/gi) ?? []) {
      const rel = attr(tag, "rel")?.toLowerCase() ?? "";
      if (!/\b(icon|apple-touch-icon)\b/.test(rel)) continue;
      const path = repoPath(p.file, attr(tag, "href") ?? "", paths);
      if (path && PICTURE.test(path)) pushLogo(path, "favicon", rel.includes("apple") ? { title: "Home-screen icon" } : {});
    }
  }
  for (const p of pages) {
    const tag = (p.html.match(/<meta\b[^>]*>/gi) ?? []).find((t) => /^(og:image|twitter:image)$/i.test(attr(t, "property") ?? attr(t, "name") ?? ""));
    const path = tag ? repoPath(p.file, attr(tag, "content") ?? "", paths) : null;
    if (path && PICTURE.test(path)) {
      pushLogo(path, "picture", { facts: [{ label: "Used as", value: clip(`og:image on ${p.file}`, 200) }] });
      break;
    }
  }
  const hasLogoFile = logoItems.some((i) => i.preview?.kind === "logo" || i.preview?.kind === "logo-reversed" || i.preview?.kind === "mark");
  if (mark && !mark.img && !hasLogoFile) {
    // Its own page first; another page's rules only for what that one doesn't say.
    const look = { ...classLook(pages.filter((p) => p.file !== mark.file), mark.cls, vars), ...classLook(pages.filter((p) => p.file === mark.file), mark.cls, vars) };
    const font = look["font-family"] ? firstFamily(look["font-family"]) : null;
    const famItem = font ? items.find((i) => i.section === "type" && i.title.toLowerCase() === font.toLowerCase()) : undefined;
    const colour = (look.color ? toHex(look.color) : null) ?? pageBg.ink;
    const tracking = /^-?(\d+\.?\d*|\.\d+)(em|px|rem)$/.test(look["letter-spacing"] ?? "") ? look["letter-spacing"]!.replace(/^(-?)\./, "$10.") : null;
    // Its weight, else the one it inherits from body.
    const weight = weightWord(look["font-weight"] ?? null) ?? pageBg.weight;
    const upper = look["text-transform"] === "uppercase";
    const word = clip(upper ? mark.text.toUpperCase() : mark.text, 40);
    const named = colourName(colour);
    logoItems.unshift({
      key: keyOf(repo, mark.file, "wordmark"),
      section: "logo",
      title: "Wordmark",
      facts: [
        { label: "Text", value: word },
        ...(font && !GENERIC.test(font) ? [{ label: "Font", value: clip(font, 80) }] : []),
        ...(colour ? [{ label: "Colour", value: named ? `${colour} (${named})` : colour }] : []),
        ...(tracking ? [{ label: "Letter-spacing", value: tracking }] : []),
        ...(weight ? [{ label: "Weight", value: weight }] : []),
        { label: "Lives in", value: clip(where(mark.file, mark.line), 200) },
      ],
      preview: {
        kind: "logo",
        wordmark: true,
        word,
        ...(font && !GENERIC.test(font) ? { font: clip(font, 80) } : {}),
        ...(colour ? { color: colour } : {}),
        ...(pageBg.bg ? { background: pageBg.bg } : {}),
        ...(tracking ? { tracking } : {}),
        ...(weight ? { weight: Number(weight) } : {}),
        ...(look["font-style"] === "italic" ? { italic: true } : {}),
        ...(famItem?.preview?.google ? { google: famItem.preview.google } : {}),
      },
      file: mark.file,
      picture: null,
    });
  }
  items.push(...logoItems);

  // Icons and components: names and paths, nothing read.
  let icons = 0;
  let comps = 0;
  for (const f of usable) {
    const name = posix.basename(f.path);
    if (logoPaths.has(f.path)) continue;
    const parts = f.path.split("/");
    if (/\.svg$/i.test(name) && parts.slice(0, -1).some((p) => /^icons?$/i.test(p))) {
      if (++icons > DESIGN_LIMITS.icons) {
        partial = true;
        continue;
      }
      items.push({
        key: keyOf(repo, f.path, "icon"),
        section: "icons",
        title: clip(humanize(name.replace(/\.svg$/i, "")), 200),
        facts: [
          { label: "Value", value: "24 px" },
          { label: "File", value: clip(f.path, 200) },
          { label: "Lives in", value: clip(where(f.path), 200) },
        ],
        preview: { kind: "icon", picture: true },
        file: f.path,
        picture: f.path,
      });
      continue;
    }
    if (COMPONENT.test(name) && !NOT_COMPONENT.test(name) && parts.slice(0, -1).some((p) => /^(components|ui)$/i.test(p))) {
      if (++comps > DESIGN_LIMITS.components) {
        partial = true;
        continue;
      }
      const base = name.replace(COMPONENT, "");
      const ident = base.replace(/(^|[-_.\s])([a-z0-9])/g, (_m, _s: string, c: string) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, "");
      items.push({
        key: keyOf(repo, f.path, "component"),
        section: "components",
        title: clip(humanize(base), 200),
        facts: [
          { label: "Import", value: clip(`import { ${ident || "Component"} } from "${f.path.replace(/\.(tsx|jsx)$/i, "")}"`, 200) },
          { label: "Lives in", value: clip(where(f.path), 200) },
        ],
        preview: { kind: "states" },
        file: f.path,
        picture: null,
      });
    }
  }
  return { items, files: [...new Set(read)].sort(), partial };
}

/** A short stable hash, for slots that must not collide. */
export const shortHash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);
