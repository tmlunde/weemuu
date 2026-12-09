// look (kits/look.py) with a real headless browser (stuck-work §12): it serves a built app's
// folder, taps through it by text, passes the page's GET calls to a named host with CORS allowed
// (and nothing else), and says what the page reported as broken. Needs a headless Chrome:
// LOOK_CHROME, else Playwright's chrome-headless-shell in its cache; skipped without one.
import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CHROME = (() => {
  if (process.env.LOOK_CHROME && existsSync(process.env.LOOK_CHROME)) return process.env.LOOK_CHROME;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), process.platform === "darwin" ? "Library/Caches" : ".cache", "ms-playwright");
  try {
    for (const d of readdirSync(cache).filter((x) => x.startsWith("chromium_headless_shell-")).sort().reverse())
      for (const sub of readdirSync(join(cache, d))) {
        const p = join(cache, d, sub, "chrome-headless-shell");
        if (existsSync(p)) return p;
      }
  } catch {
    // No cache: skipped.
  }
  return null;
})();

const LOOK = join(import.meta.dirname, "..", "..", "kits", "look.py");
const look = (...args: string[]) =>
  new Promise<{ code: number; out: string; err: string }>((resolve) => {
    execFile("python3", ["-I", LOOK, ...args], { env: { PATH: process.env.PATH ?? "", LOOK_CHROME: CHROME ?? "" }, timeout: 120_000 }, (e, out, err) => resolve({ code: e ? ((e as { code?: number }).code ?? 1) : 0, out, err }));
  });

// A real browser starting twice: more than the 5 s default on a busy machine.
describe.skipIf(!CHROME)("look, with the kit's browser", { timeout: 60_000 }, () => {
  let dir: string;
  let api: Server;
  let host: string;
  const seen: { method: string; cookie?: string; auth?: string }[] = [];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "look-"));
    // An API on another origin that, like most, allows no page but its own.
    api = createServer((req, res) => {
      seen.push({ method: req.method!, ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}), ...(req.headers.authorization ? { auth: req.headers.authorization } : {}) });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ light: "Golden Frost" }));
    });
    await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
    host = `localhost:${(api.address() as { port: number }).port}`;
    await writeFile(
      join(dir, "index.html"),
      `<!doctype html><meta charset="utf-8"><title>App</title><p id="d">loading</p><p id="s">Today</p>
<button onclick="document.getElementById('s').textContent='The plan’s screen'">See what’s planned ›</button>
<script>
fetch('http://${host}/api/light', { headers: { authorization: 'Bearer page-only' } }).then((r) => r.json()).then((j) => (document.getElementById('d').textContent = j.light), () => (document.getElementById('d').textContent = 'blocked'));
fetch('http://${host}/api/auth/refresh', { method: 'POST' }).catch(() => undefined);
</script>`,
    );
  });
  afterAll(async () => {
    api.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("taps through a served app at phone size with real data passed, GET only, without the page's keys", async () => {
    const out = join(dir, "shot.png");
    const r = await look(dir, "--phone", "--pass", host, "--click", "See what's planned", "--wait", "800", "--text", "--out", out);
    expect(r.code).toBe(0);
    const [first, second] = r.out.split("---\n").filter((x) => x.includes("Golden Frost"));
    expect(r.out.startsWith(`${out}\n--- text ---\nGolden Frost\n`)).toBe(true);
    expect(first).toMatch(/Golden Frost\s+Today\s+See what’s planned ›/);
    // The tap (its ’ found from a '): the second picture, after it.
    expect(r.out).toContain(`${join(dir, "shot-2.png")}\n--- text ---\nGolden Frost`);
    expect(second).toMatch(/The plan’s screen/);
    expect((await readFile(out)).subarray(1, 4).toString()).toBe("PNG");
    expect(existsSync(join(dir, "shot-2.png"))).toBe(true);
    // Only GET went out, and without the page's sign-in.
    expect(seen.filter((x) => x.method !== "OPTIONS")).toEqual([{ method: "GET" }]);
    expect(r.out).toContain(`look: the page reported 1 problem:\n  not passed (only GET goes out): POST http://${host}/api/auth/refresh\n`);
  });

  it("without --pass the page's call is blocked as in any browser, and look says so; a missing tap stops it", async () => {
    seen.length = 0;
    const r = await look(dir, "--click", "Nothing like this", "--wait", "800", "--text", "--out", join(dir, "plain.png"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("--- text ---\nblocked");
    expect(r.out).toContain('look: nothing on screen shows "Nothing like this"; stopped before it');
    expect(r.out).toMatch(/look: the page reported \d+ problems?:/);
    expect(existsSync(join(dir, "plain-2.png"))).toBe(false);
  });
});
