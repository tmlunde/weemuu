// pnpm logo: renders the Weemuu logo PNGs and the face stills from the creature itself, so the logo
// is the same yellow brand Weemuu the app draws with face({ name: "Weemuu" }) (the sidebar's), and a
// face without WebGL shows the creature too, never a drawing of it (decision 7, 29 Nov).
// Run it by hand after a change to the creature (packages/ui/src/creature, face.ts):
//
//   pnpm logo              # builds the web app, serves it on LOGO_PORT (default 4394), renders
//
// It opens the built gallery.html?bake in Chromium (creature on), bakes each still with the
// renderer's bakeStill (the idle key pose, as the faces' own sprites are drawn), and writes:
// - the logo: the 96 px brand Weemuu at 2x, cropped to the creature, as transparent PNGs (the touch
//   icon on the page colour) in apps/web/public/: mark.png (32), mark@2x.png (64) for the header's
//   <img>, favicon.png (32), favicon-48.png and favicon-192.png (search engines want a multiple of 48)
//   and apple-touch-icon.png (180);
// - the stills (packages/ui/src/creature/stills.ts) in apps/web/public/faces/: <name>.png (96 px
//   at 1.5x) and <name>-s.png (32 px at 2x), uncropped, framed exactly as the creature's canvas.
// Commit the PNGs it writes.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { STILL_CAST } from "../packages/ui/src/face.ts";
import { STILL_SIZES, stillSpecs } from "../packages/ui/src/creature/stills.ts";
import { palette } from "../packages/ui/src/tokens.ts";
import { ROOT, run, webVite } from "./lib/run.ts";

const WEB = join(ROOT, "apps/web");
const port = Number(process.env.LOGO_PORT ?? 4394);
const base = `http://127.0.0.1:${port}`;
const OUT: Record<string, number> = { "mark.png": 32, "mark@2x.png": 64, "favicon.png": 32, "favicon-48.png": 48, "favicon-192.png": 192, "apple-touch-icon.png": 180 };
// iOS fills a home-screen icon's clear pixels with black: that one gets the page colour behind it.
const GROUND: Record<string, string> = { "apple-touch-icon.png": palette.panel };

// Playwright is the web app's dev dependency: load it from there.
interface Page {
  route(url: string, handler: (route: { fulfill(o: { status: number; contentType: string; body: string }): Promise<void> }) => unknown): Promise<void>;
  addInitScript(fn: () => void): Promise<void>;
  goto(url: string): Promise<unknown>;
  waitForFunction(fn: () => boolean, arg?: unknown, opts?: { timeout: number }): Promise<unknown>;
  evaluate<T, A>(fn: (arg: A) => T, arg: A): Promise<T>;
}
interface Browser {
  newContext(o: object): Promise<{ newPage(): Promise<Page> }>;
  close(): Promise<void>;
}
const pwPath = createRequire(join(WEB, "package.json")).resolve("@playwright/test");
const pw = (await import(pathToFileURL(pwPath).href)) as { chromium?: { launch(): Promise<Browser> }; default?: { chromium: { launch(): Promise<Browser> } } };
const chromium = pw.chromium ?? pw.default!.chromium;

const vite = webVite();
run(vite.node, [vite.vite, "build"], vite.cwd);
const preview = spawn(vite.node, [vite.vite, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { cwd: WEB, stdio: "ignore" });
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/gallery.html`).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error(`vite preview didn't answer on ${base}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  // Test browsers draw WebGL in software, where faces stay stills unless asked for.
  await page.addInitScript(() => localStorage.setItem("weemuu.creature", "on"));
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"signed_out"}' }));
  await page.goto(`${base}/gallery.html?bake`);
  await page.waitForFunction(() => typeof (window as { weemuuBake?: unknown }).weemuuBake === "function", null, { timeout: 30_000 });
  const specs = stillSpecs(STILL_CAST);
  const { pngs, stills } = await page.evaluate(
    ({ sizes, grounds, specs, still }: { sizes: Record<string, number>; grounds: Record<string, string>; specs: { name: string; key: string; colour: string; ears: string }[]; still: typeof STILL_SIZES }) => {
      type Bake = (o: { key: string; colour: string; ears: string }, size: number, px: number) => HTMLCanvasElement | null;
      const bake = (window as unknown as { weemuuBake: Bake }).weemuuBake;
      const b64 = (c: HTMLCanvasElement) => c.toDataURL("image/png").split(",")[1]!;
      const stills: Record<string, string> = {};
      for (const s of specs) {
        const big = bake(s, still.big.size, still.big.px);
        const small = bake(s, still.small.size, still.small.px);
        if (!big || !small) throw new Error("the creature can't be drawn here");
        stills[`${s.name}.png`] = b64(big);
        stills[`${s.name}-s.png`] = b64(small);
      }
      const c = bake({ key: "weemuu", colour: "#FFD60A", ears: "tuft" }, 96, 192)!;
      const { data, width, height } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
      // The creature's box: every pixel that isn't almost clear (the soft ground shadow is left out).
      let [x0, y0, x1, y1] = [width, height, -1, -1];
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (data[(y * width + x) * 4 + 3]! > 96) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      if (x1 < 0) throw new Error("the creature drew nothing");
      const side = Math.max(x1 - x0, y1 - y0) + 1;
      const pad = Math.round(side * 0.04);
      const full = side + 2 * pad;
      const sx = Math.round((x0 + x1) / 2 - full / 2);
      const sy = Math.round((y0 + y1) / 2 - full / 2);
      const pngs: Record<string, string> = {};
      for (const [name, px] of Object.entries(sizes)) {
        const o = document.createElement("canvas");
        o.width = o.height = px;
        const g = o.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        const bg = grounds[name];
        if (bg) {
          g.fillStyle = bg;
          g.fillRect(0, 0, px, px);
        }
        g.drawImage(c, sx, sy, full, full, 0, 0, px, px);
        pngs[name] = b64(o);
      }
      return { pngs, stills };
    },
    { sizes: OUT, grounds: GROUND, specs, still: STILL_SIZES },
  );
  await browser.close();
  for (const [name, b64] of Object.entries(pngs)) {
    writeFileSync(join(WEB, "public", name), Buffer.from(b64, "base64"));
    console.log(`Wrote apps/web/public/${name} (${OUT[name]} px)`);
  }
  mkdirSync(join(WEB, "public/faces"), { recursive: true });
  for (const [name, b64] of Object.entries(stills)) writeFileSync(join(WEB, "public/faces", name), Buffer.from(b64, "base64"));
  console.log(`Wrote ${Object.keys(stills).length} stills to apps/web/public/faces/`);
} finally {
  preview.kill();
}
