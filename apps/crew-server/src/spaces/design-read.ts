// The design library read from a repo, by Weemuu itself (docs/plans/design-library.md, section 4):
// deterministic and free, no agent, nothing run. Pure over the file list connections/repo-files.ts
// repoFiles gives (no .git, node_modules or links); it also skips build folders, reads at most
// DESIGN_LIMITS.files files and DESIGN_LIMITS.bytes in all, and says `partial` when it stops early.
//
// What it reads:
// - Colour: CSS custom properties with a colour value in :root or [data-theme] (*.css, *.scss and
//   the <style> of *.vue), `colors` in token JSON (tokens.json, design-tokens*.json, theme*.json,
//   Style Dictionary layouts), and a Tailwind config's theme.colors / theme.extend.colors when it is
//   a plain object literal, read as text. A Tailwind block with any code in it is skipped whole.
// - Type: font-family in @font-face and on body, h1 and :root variables; @fontsource packages in
//   package.json; Google Fonts links in *.html; Tailwind fontFamily (a plain literal).
// - Logo: logo*, mark*, favicon.*, apple-touch-icon* and icon.svg in public/, static/, assets/, brand/.
// - Icons: *.svg in a folder named icon or icons, up to DESIGN_LIMITS.icons.
// - Components: names and paths of the files in components/ or ui/, up to DESIGN_LIMITS.components.
// Never executed, never inlined: an SVG is only ever shown as a picture.
import { createHash } from "node:crypto";
import { posix } from "node:path";
import type { Fact, Preview, Section } from "./design-kinds.ts";

export const DESIGN_LIMITS = { files: 300, bytes: 4 * 1024 * 1024, colours: 80, fonts: 12, logos: 12, icons: 60, components: 40 } as const;

export type RepoFile = { path: string; read: () => Promise<string | null> };
export type ReadItem = {
  /** Stable across reads: read:<repo>:<file>#<name>. */
  key: string;
  section: Exclude<Section, "creatures" | "screens">;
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

type Colour = { name: string; token: string; hex: string; line: number };

/** The :root and [data-theme] blocks of a stylesheet, comments blanked so offsets hold. */
function rootBlocks(css: string): { body: string; at: number }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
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
      if (hex) out.push({ name: humanize(m[1]!.slice(2)), token: m[1]!, hex, line: lineAt(css, b.at + m.index) });
    }
  }
  return out;
}

/** A Vue file's <style> blocks, kept at their place so line numbers hold. */
const vueStyles = (text: string) => text.replace(/<style[^>]*>([\s\S]*?)<\/style>|[^\n]/g, (m, inner: string | undefined) => (inner !== undefined ? m.replace(/<\/?style[^>]*>/g, (t) => " ".repeat(t.length)) : " "));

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
      if (hex && path.length) out.push({ name: humanize(path.join(" ")), token: path.join("."), hex, line: lineOf(path.at(-1)!) });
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
        if (hex && path.length) out.push({ name: humanize(path.filter((p) => p !== "DEFAULT").join(" ")), token: path.join("-"), hex, line: lineAt(text, found.at) });
      } else if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
    };
    walk(found.value, []);
  }
  return out;
}

// ---- type -------------------------------------------------------------------------------

type Font = { family: string; role: string; weights: string[]; line: number; file: string };
const firstFamily = (v: string) => v.split(",")[0]!.trim().replace(/^["']|["']$/g, "").trim();
const GENERIC = /^(serif|sans-serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|cursive|fantasy|inherit|initial|-apple-system|blinkmacsystemfont|var\(.*)$/i;

function cssFonts(css: string, file: string): Font[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
  const out: Font[] = [];
  const faces = /@font-face\s*\{([^}]*)\}/g;
  for (let m = faces.exec(text); m; m = faces.exec(text)) {
    const fam = /font-family\s*:\s*([^;]+)/.exec(m[1]!)?.[1];
    const w = /font-weight\s*:\s*([^;]+)/.exec(m[1]!)?.[1]?.trim();
    if (fam) out.push({ family: firstFamily(fam), role: "Font file", weights: w ? [w] : [], line: lineAt(css, m.index), file });
  }
  const rules = /(^|[}\s,])(body|html|h1|:root)\s*(?:,[^{]*)?\{([^}]*)\}/g;
  for (let m = rules.exec(text); m; m = rules.exec(text)) {
    const body = m[3]!;
    const decl = /(--[A-Za-z0-9_-]*font[A-Za-z0-9_-]*|font-family)\s*:\s*([^;]+)/g;
    for (let d = decl.exec(body); d; d = decl.exec(body)) {
      const fam = firstFamily(d[2]!);
      if (!fam || GENERIC.test(fam) || toHex(fam)) continue;
      const role = m[2] === "h1" ? "Display" : /mono|code/i.test(d[1]!) || /mono|code/i.test(fam) ? "Numbers" : d[1]!.startsWith("--") ? humanize(d[1]!.slice(2)) : "Text";
      out.push({ family: fam, role, weights: [], line: lineAt(css, m.index), file });
    }
  }
  return out;
}

function packageFonts(text: string, file: string): Font[] {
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
    .map((n) => ({ family: n.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "), role: "Font package", weights: [], line: lineAt(text, text.indexOf(n)), file }));
}

function googleFonts(html: string, file: string): Font[] {
  const out: Font[] = [];
  const re = /fonts\.googleapis\.com\/css2?\?([^"'\s>]+)/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const q = m[1]!.replace(/&amp;/g, "&");
    for (const part of q.split("&")) {
      const fam = /^family=([^&]+)/.exec(part)?.[1];
      if (!fam) continue;
      const [name, axes] = decodeURIComponent(fam.replace(/\+/g, " ")).split(":");
      const weights = (axes?.split("@")[1] ?? "").split(";").map((w) => w.split(",").at(-1)!).filter((w) => /^\d{3}$/.test(w));
      out.push({ family: name!.trim(), role: "Web font", weights, line: lineAt(html, m.index), file });
    }
  }
  return out;
}

function tailwindFonts(text: string, file: string): Font[] {
  const found = literalAfter(text, "fontFamily", Math.max(0, text.search(/\btheme\s*:/)));
  if (!found || typeof found.value !== "object" || Array.isArray(found.value)) return [];
  return Object.entries(found.value).flatMap(([k, v]): Font[] => {
    const fam = Array.isArray(v) ? v[0] : v;
    return typeof fam === "string" && !GENERIC.test(firstFamily(fam)) ? [{ family: firstFamily(fam), role: k === "mono" ? "Numbers" : k === "display" || k === "heading" ? "Display" : "Text", weights: [], line: lineAt(text, found.at), file }] : [];
  });
}

// ---- files: logos, icons, components ----------------------------------------------------------

const LOGO_FOLDER = /(^|\/)(public|static|assets|brand|branding)\//i;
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

/** The repo's label in paths, "photon-scan" for example-org/photon-scan. */
export const repoLabel = (repo: string) => repo.split("/").filter(Boolean).at(-1) ?? repo;
const keyOf = (repo: string, file: string, name: string) => clip(`read:${repoLabel(repo)}:${file}#${name}`, 500);

/** The design library a repo already has, read from its files. Pure over `files`; reads only. */
export async function readDesignFiles(repo: string, files: RepoFile[]): Promise<DesignRead> {
  const label = repoLabel(repo);
  const where = (file: string, line?: number) => `${label}:${file}${line ? `:${line}` : ""}`;
  const usable = files.map((f) => ({ ...f, path: f.path.split("\\").join("/") })).filter((f) => !SKIP.test(f.path)).sort((a, b) => a.path.localeCompare(b.path));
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
  const fonts: Font[] = [];
  for (const f of usable) {
    const name = posix.basename(f.path);
    const lower = name.toLowerCase();
    if (/\.(css|scss)$/i.test(name)) {
      const t = await text(f);
      if (t) {
        colours.push(...cssColours(t).map((c) => ({ ...c, file: f.path })));
        fonts.push(...cssFonts(t, f.path));
      }
    } else if (lower.endsWith(".vue")) {
      const t = await text(f);
      if (t) {
        const css = vueStyles(t);
        colours.push(...cssColours(css).map((c) => ({ ...c, file: f.path })));
        fonts.push(...cssFonts(css, f.path));
      }
    } else if (/^(tokens|design-tokens[\w.-]*|theme[\w.-]*|colou?rs?[\w.-]*)\.json$/i.test(name) || (/(^|\/)tokens\//i.test(f.path) && lower.endsWith(".json"))) {
      const t = await text(f);
      if (t) colours.push(...jsonColours(t).map((c) => ({ ...c, file: f.path })));
    } else if (/^tailwind\.config\.(js|cjs|mjs|ts)$/i.test(name)) {
      const t = await text(f);
      if (t) {
        colours.push(...tailwindColours(t).map((c) => ({ ...c, file: f.path })));
        fonts.push(...tailwindFonts(t, f.path));
      }
    } else if (lower === "package.json") {
      const t = await text(f);
      if (t) fonts.push(...packageFonts(t, f.path));
    } else if (/\.html?$/i.test(name)) {
      const t = await text(f);
      if (t) fonts.push(...googleFonts(t, f.path));
    }
  }

  // Colours: one item per token; the same name and value twice (a theme repeated) once.
  const seenColour = new Set<string>();
  for (const c of colours) {
    const id = `${c.token}|${c.hex}`;
    if (seenColour.has(id)) continue;
    seenColour.add(id);
    if (items.filter((i) => i.section === "colour").length >= DESIGN_LIMITS.colours) {
      partial = true;
      break;
    }
    items.push({
      key: keyOf(repo, c.file, c.token),
      section: "colour",
      title: clip(c.name, 200),
      facts: [
        { label: "Value", value: c.hex },
        { label: "Token", value: clip(c.token, 200) },
        { label: "Lives in", value: clip(where(c.file, c.line), 200) },
      ],
      preview: { kind: "swatch", hex: c.hex },
      file: c.file,
      picture: null,
    });
  }

  // Type: one item per family, its roles and weights together.
  const byFamily = new Map<string, Font[]>();
  for (const f of fonts) {
    const k = f.family.toLowerCase();
    byFamily.set(k, [...(byFamily.get(k) ?? []), f]);
  }
  for (const [, fs] of [...byFamily].slice(0, DESIGN_LIMITS.fonts)) {
    const first = fs.find((f) => f.role !== "Font file" && f.role !== "Font package") ?? fs[0]!;
    const weights = [...new Set(fs.flatMap((f) => f.weights))].sort();
    const mono = /mono|code/i.test(first.family) || first.role === "Numbers";
    items.push({
      key: keyOf(repo, first.file, `font:${first.family}`),
      section: "type",
      title: clip(first.family, 200),
      facts: [
        { label: "Font", value: clip(first.family, 200) },
        ...(weights.length ? [{ label: "Weight", value: weights.join(", ") }] : []),
        { label: "Role", value: [...new Set(fs.map((f) => f.role))].join(", ") },
        { label: "Lives in", value: clip(where(first.file, first.line), 200) },
      ],
      preview: { kind: "type", font: clip(first.family, 80), ...(mono ? { mono: true } : {}), ...(weights[0] && /^\d{3}$/.test(weights.at(-1)!) ? { weight: Number(weights.at(-1)) } : {}) },
      file: first.file,
      picture: null,
    });
  }
  if (byFamily.size > DESIGN_LIMITS.fonts) partial = true;

  // Logos, icons and components: names and paths, nothing read.
  let logos = 0;
  let icons = 0;
  let comps = 0;
  for (const f of usable) {
    const name = posix.basename(f.path);
    const kind = LOGO_FOLDER.test(f.path) && PICTURE.test(name) ? logoKind(name) : null;
    if (kind) {
      if (++logos > DESIGN_LIMITS.logos) {
        partial = true;
        continue;
      }
      const title = kind === "favicon" ? (name.toLowerCase().startsWith("apple") ? "Home-screen icon" : "Favicon") : kind === "mark" ? "Mark" : kind === "logo-reversed" ? "Logo, reversed" : "Logo";
      items.push({
        key: keyOf(repo, f.path, kind),
        section: "logo",
        title: logos > 1 && items.some((i) => i.title === title) ? `${title} (${name})` : title,
        facts: [
          { label: "Value", value: name.split(".").at(-1)!.toUpperCase() },
          { label: "File", value: clip(f.path, 200) },
          { label: "Lives in", value: clip(where(f.path), 200) },
        ],
        preview: { kind, picture: true },
        file: f.path,
        picture: f.path,
      });
      continue;
    }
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
