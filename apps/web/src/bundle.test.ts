// Session 4, browser side: even with the board token in the environment,
// nothing in the built web app contains it.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "vite";

const CANARY = "weemuu_run_CANARY_web_4b8d2f6e0a1c";
const root = join(import.meta.dirname, "..");
const outDir = mkdtempSync(join(tmpdir(), "crew-web-"));
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

describe("the web bundle", () => {
  it("never contains a run's token", { timeout: 60_000 }, async () => {
    const saved = { ...process.env };
    Object.assign(process.env, {
      WEEMUU_RUN_TOKEN: CANARY,
      VITE_WEEMUU_RUN_TOKEN: CANARY,
      CREW_WEEMUU_RUN_TOKEN: CANARY,
    });
    try {
      await build({ root, logLevel: "silent", build: { outDir, emptyOutDir: true } });
    } finally {
      process.env = saved;
    }
    const built = files(outDir);
    expect(built.some((f) => f.endsWith(".js"))).toBe(true);
    for (const f of built) expect(readFileSync(f, "utf8"), f).not.toContain(CANARY);
  });

  it("pulls in no Node-only module, which would break the page at load (18 Nov: node:path via @workforce/shared)", { timeout: 60_000 }, async () => {
    const out = mkdtempSync(join(tmpdir(), "crew-web-node-"));
    try {
      await build({ root, logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
      const js = files(out).filter((f) => f.endsWith(".js"));
      for (const f of js) expect(readFileSync(f, "utf8"), f).not.toMatch(/__vite-browser-external|node:(path|fs|os|child_process)/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("doesn't widen which environment variables reach the browser", () => {
    expect(readFileSync(join(root, "vite.config.ts"), "utf8")).not.toMatch(/envPrefix|define\s*:/);
  });

  it("never asks for a run's token in its source", () => {
    for (const f of files(join(root, "src")).filter((p) => !p.endsWith(".test.ts"))) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/WEEMUU_RUN_TOKEN|PAPERCLIP|import\.meta\.env/);
    }
  });
});
