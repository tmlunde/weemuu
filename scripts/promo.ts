// pnpm promo: renders the weemuu commercial (apps/web/promo.html) to video, from the real creatures.
//
//   pnpm promo                       # both formats, 30 fps, with sound, into out/promo/
//   pnpm promo --format upright      # or wide; --fps 60
//   pnpm promo --audio track.m4a     # your music under the voices and effects, instead of the tune
//   pnpm promo --silent              # no sound at all
//
// The sound (voices, effects, a tune that grows with the team) is synthesised from the same timeline by
// apps/web/src/promo-sound.ts (with the UI kit's packages/ui/src/sound.ts), rendered by the page
// itself, written to out/promo/weemuu-sound.wav and muxed in.
//
// It builds the web app, serves it on PROMO_PORT (default 4395), opens promo.html?capture in
// Chromium on a fake clock, and steps the clock one frame at a time: every frame is taken as it is,
// however slowly the creatures draw (in software here), so the film is smooth and the same each
// time. The frames go straight into ffmpeg (needs ffmpeg on the PATH: brew, apt or winget install
// ffmpeg). Writes out/promo/weemuu-upright.mp4 (1080 × 1920) and weemuu-wide.mp4 (1920 × 1080).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ROOT, run, webVite } from "./lib/run.ts";

const { values: args } = parseArgs({ options: { format: { type: "string", default: "both" }, fps: { type: "string", default: "30" }, audio: { type: "string" }, silent: { type: "boolean", default: false }, out: { type: "string", default: "out/promo" } } });
const FORMATS = { upright: [1080, 1920], wide: [1920, 1080] } as const;
const formats = (args.format === "both" ? ["upright", "wide"] : [args.format]) as (keyof typeof FORMATS)[];
if (formats.some((f) => !FORMATS[f])) throw new Error(`--format is upright, wide or both, not ${args.format}`);
const fps = Number(args.fps);
if (!Number.isInteger(fps) || fps < 12 || fps > 60) throw new Error("--fps is a whole number from 12 to 60");
const outDir = resolve(ROOT, args.out!);
const audio = args.audio ? resolve(args.audio) : null;

const WEB = join(ROOT, "apps/web");
const port = Number(process.env.PROMO_PORT ?? 4395);
const base = `http://127.0.0.1:${port}`;

const hasFfmpeg = await new Promise<boolean>((r) => spawn("ffmpeg", ["-version"], { stdio: "ignore" }).on("exit", (c) => r(c === 0)).on("error", () => r(false)));
if (!hasFfmpeg) throw new Error("pnpm promo needs ffmpeg on the PATH (brew, apt or winget install ffmpeg)");

// Playwright is the web app's dev dependency: load it from there.
interface Page {
  addInitScript(fn: () => void): Promise<void>;
  route(url: string, handler: (route: { fulfill(o: { status: number; contentType: string; body: string }): Promise<void> }) => unknown): Promise<void>;
  goto(url: string): Promise<unknown>;
  waitForFunction(fn: () => boolean, arg?: unknown, opts?: { timeout: number }): Promise<unknown>;
  evaluate<T>(fn: () => T): Promise<T>;
  evaluate<T, A>(fn: (arg: A) => T, arg: A): Promise<T>;
  screenshot(o: { type: "png" }): Promise<Buffer>;
  clock: { install(o?: { time?: number }): Promise<void>; pauseAt(time: number): Promise<void>; runFor(ms: number): Promise<void> };
}
interface Browser {
  newContext(o: object): Promise<{ newPage(): Promise<Page>; close(): Promise<void> }>;
  close(): Promise<void>;
}
const pwPath = createRequire(join(WEB, "package.json")).resolve("@playwright/test");
const pw = (await import(pathToFileURL(pwPath).href)) as { chromium?: { launch(o?: object): Promise<Browser> }; default?: { chromium: { launch(o?: object): Promise<Browser> } } };
const chromium = pw.chromium ?? pw.default!.chromium;

const vite = webVite();
run(vite.node, [vite.vite, "build"], vite.cwd);
const preview = spawn(vite.node, [vite.vite, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], { cwd: WEB, stdio: "ignore" });
try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/promo.html`).then((r) => r.ok, () => false)) break;
    if (i > 100) throw new Error(`vite preview didn't answer on ${base}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  mkdirSync(outDir, { recursive: true });
  const sound = args.silent ? null : join(outDir, "weemuu-sound.wav");
  let soundWritten = false;
  // ffmpeg's inputs after the frames, and how they mix: ours, and your music a little under it.
  const audioArgs = !sound
    ? []
    : audio
      ? ["-i", sound, "-i", audio, "-filter_complex", "[2:a]volume=0.55[m];[1:a][m]amix=inputs=2:duration=first:normalize=0[a]", "-map", "0:v", "-map", "[a]", "-c:a", "aac", "-b:a", "192k", "-shortest"]
      : ["-i", sound, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k", "-shortest"];
  const browser = await chromium.launch();
  for (const f of formats) {
    const [width, height] = FORMATS[f];
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: "no-preference" });
    const page = await ctx.newPage();
    // Test browsers draw WebGL in software, where faces stay stills unless asked for.
    await page.addInitScript(() => localStorage.setItem("weemuu.creature", "on"));
    await page.route("**/api/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"signed_out"}' }));
    await page.clock.install({ time: 0 });
    await page.goto(`${base}/promo.html?capture`);
    await page.waitForFunction(() => (window as unknown as { promo?: { ready: boolean } }).promo?.ready === true, null, { timeout: 30_000 });
    // Let the fonts and the first sprites settle before the film starts.
    await page.evaluate(() => document.fonts.ready.then(() => true));
    // From here time moves only when a frame is taken: a slow frame is never a skipped one.
    await page.clock.pauseAt(60_000);
    await page.clock.runFor(500);
    // The soundtrack, from the page (the same synthesis the browser plays), once for both formats.
    if (sound && !soundWritten) {
      const b64 = await page.evaluate((tune: boolean) => (window as unknown as { promo: { wav(tune: boolean): string } }).promo.wav(tune), !audio);
      writeFileSync(sound, Buffer.from(b64, "base64"));
      soundWritten = true;
    }
    const seconds = await page.evaluate(() => (window as unknown as { promo: { seconds: number; start(): void } }).promo.seconds);
    await page.evaluate(() => (window as unknown as { promo: { start(): void } }).promo.start());
    const file = join(outDir, `weemuu-${f}.mp4`);
    const ff = spawn(
      "ffmpeg",
      ["-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "-", ...audioArgs, "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file],
      { stdio: ["pipe", "inherit", "inherit"] },
    );
    const done = new Promise<void>((res, rej) => ff.on("exit", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg failed (${c})`)))));
    const frames = Math.round(seconds * fps);
    for (let i = 0; i < frames; i++) {
      await page.clock.runFor(1000 / fps);
      const png = await page.screenshot({ type: "png" });
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i % fps === 0) process.stdout.write(`\r${f}: ${Math.round((i / frames) * 100)}%  `);
    }
    ff.stdin.end();
    await done;
    console.log(`\r${f}: ${file}`);
    await ctx.close();
  }
  await browser.close();
} finally {
  preview.kill();
}
