// weemuu.com's static files, all served from here (part 8b): one stylesheet made at start from
// Weemuu's own CSS (packages/ui's styles, tokens and fonts; apps/web's base.css) plus
// account.css; Roboto Medium for Google's button, self-hosted; the mark and a face still; and
// the one script (client/passkey.ts, its types stripped at start). Nothing comes from Google or
// any other site, so the CSP is 'self' only.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { stripTypeScriptTypes } from "node:module";

const here = import.meta.dirname;
const root = resolve(here, "../../..");
const uiDir = join(root, "packages/ui");
const webPublic = join(root, "apps/web/public");
const uiRequire = createRequire(join(uiDir, "package.json"));
const ownRequire = createRequire(join(here, "../package.json"));

export interface Asset {
  type: string;
  body: Buffer;
}

/** Resolves @import "pkg/file.css" and "./file.css"; font urls become /assets/fonts/<n>. */
function inline(file: string, fonts: Map<string, string>): string {
  const css = readFileSync(file, "utf8");
  const out = css.replace(/@import\s+"([^"]+)";/g, (_m, spec: string) => inline(spec.startsWith(".") ? resolve(dirname(file), spec) : uiRequire.resolve(spec), fonts));
  return out.replace(/url\((\.\/files\/[^)]+)\)/g, (_m, rel: string) => {
    const path = resolve(dirname(file), rel);
    const name = `f${fonts.size}-${path.split("/").pop()}`;
    fonts.set(name, path);
    return `url(/assets/fonts/${name})`;
  });
}

export function buildAssets(): Map<string, Asset> {
  const fonts = new Map<string, string>();
  const roboto = ownRequire.resolve("@fontsource/roboto/files/roboto-latin-500-normal.woff2");
  fonts.set("roboto-latin-500-normal.woff2", roboto);
  const css = [
    inline(join(uiDir, "src/styles.css"), fonts),
    readFileSync(join(root, "apps/web/src/base.css"), "utf8"),
    // Google's button font: Roboto Medium, latin only, from @fontsource/roboto (Apache 2.0).
    `@font-face { font-family: "Roboto"; font-style: normal; font-weight: 500; font-display: swap; src: url(/assets/fonts/roboto-latin-500-normal.woff2) format("woff2"); }`,
    readFileSync(join(here, "account.css"), "utf8"),
  ].join("\n");
  const m = new Map<string, Asset>();
  m.set("app.css", { type: "text/css; charset=utf-8", body: Buffer.from(css) });
  for (const [name, path] of fonts) m.set(`fonts/${name}`, { type: "font/woff2", body: readFileSync(path) });
  for (const f of ["mark.png", "mark@2x.png", "favicon.png", "faces/weemuu.png", "faces/weemuu-s.png"]) m.set(f, { type: "image/png", body: readFileSync(join(webPublic, f)) });
  m.set("passkey.js", { type: "text/javascript; charset=utf-8", body: Buffer.from(stripTypeScriptTypes(readFileSync(join(here, "client/passkey.ts"), "utf8"))) });
  return m;
}
