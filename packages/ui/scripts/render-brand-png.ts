// Renders the brand's PNGs from the SVGs in packages/ui/brand/ (run `pnpm --filter @workforce/ui brand`
// first), for the README, slides and social posts: each in ink and in white, at 1x (x-height 40 px)
// and 2x, on a clear ground with the 1 x clear space round it. Chromium draws them, as the app does.
// brand.test.ts checks they're all there. Commit the PNGs it writes.
//
//   pnpm --filter @workforce/ui brand:png
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BRAND_DIR, PNG_INKS, PNG_SCALE, PNG_SOURCES } from "../src/brand-files.ts";
import { LOCKUP } from "../src/brand.ts";

const root = join(import.meta.dirname, "..", "..", "..");

interface Page {
  setContent(html: string): Promise<void>;
  locator(sel: string): { screenshot(o: { omitBackground: boolean }): Promise<Buffer> };
}
interface Browser {
  newPage(o: object): Promise<Page>;
  close(): Promise<void>;
}
// Playwright is the web app's dev dependency: load it from there (as scripts/render-logo.ts does).
const pwPath = createRequire(join(root, "apps/web/package.json")).resolve("@playwright/test");
const pw = (await import(pathToFileURL(pwPath).href)) as { chromium?: { launch(): Promise<Browser> }; default?: { chromium: { launch(): Promise<Browser> } } };
const chromium = pw.chromium ?? pw.default!.chromium;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
mkdirSync(join(root, BRAND_DIR, "png"), { recursive: true });
for (const name of PNG_SOURCES) {
  const svg = readFileSync(join(root, BRAND_DIR, `${name}.svg`), "utf8").trim();
  const [, , w, h] = svg.match(/viewBox="([^"]+)"/)![1]!.split(" ").map(Number) as [number, number, number, number];
  for (const [ink, colour] of Object.entries(PNG_INKS))
    for (const [suffix, k] of [["", PNG_SCALE], ["@2x", PNG_SCALE * 2]] as const) {
      const pad = LOCKUP.clear * 100 * k;
      const [pw2, ph2] = [Math.round(w * k + 2 * pad), Math.round(h * k + 2 * pad)];
      await page.setContent(
        `<!doctype html><style>html,body{margin:0;background:transparent}#b{box-sizing:border-box;width:${pw2}px;height:${ph2}px;padding:${pad}px;color:${colour}}svg{display:block;width:100%;height:100%}</style><div id="b">${svg}</div>`,
      );
      const png = await page.locator("#b").screenshot({ omitBackground: true });
      const out = `${BRAND_DIR}/png/${name}-${ink}${suffix}.png`;
      writeFileSync(join(root, out), png);
      console.log(`Wrote ${out} (${pw2}×${ph2})`);
    }
}
await browser.close();
