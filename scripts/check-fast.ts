// pnpm check:fast — the inner loop: typecheck everything (a few seconds), then lint and run
// the tests related to what changed against origin/main (committed, staged, unstaged, new).
// Not a replacement for `pnpm check`, which runs once before review.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadPages, pagesCovering, PAGES_DIR } from "./lib/docs.ts";
import { ROOT, output, readDotEnv } from "./lib/run.ts";
import { lintable, testEnv } from "./lib/worktree.ts";

const step = (label: string, cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): void => {
  console.log(`\n== ${label}`);
  const r = spawnSync(cmd, args, { cwd: ROOT, env, stdio: "inherit" });
  if (r.status !== 0) {
    console.log(`\ncheck:fast failed at: ${label}`);
    process.exit(r.status ?? 1);
  }
};

const base = output("git", ["merge-base", "HEAD", "origin/main"]);
const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);
const changed = [
  ...new Set([
    ...lines(output("git", ["diff", "--name-only", base])),
    ...lines(output("git", ["ls-files", "--others", "--exclude-standard"])),
  ]),
].filter((f) => existsSync(join(ROOT, f)));
const sources = lintable(changed);
console.log(`${changed.length} changed files since ${base.slice(0, 7)}; ${sources.length} to lint and test.`);

step("typecheck", "pnpm", ["-s", "typecheck"]);
if (sources.length) {
  step("lint (changed files)", "pnpm", ["exec", "eslint", "--no-warn-ignored", ...sources]);
  const dotEnv = existsSync(join(ROOT, ".env")) ? readDotEnv() : {};
  step("tests related to the changes", "pnpm", ["exec", "vitest", "related", "--run", "--passWithNoTests", ...sources], testEnv(dotEnv, process.env));
}
if (changed.some((f) => /^apps\/web\/(src|e2e)\//.test(f))) console.log("\nWeb changed: also run the page's e2e (see the code map) before review.");
const stale = pagesCovering(loadPages(ROOT), changed).filter((p) => !changed.includes(`${PAGES_DIR}/${p.file}`));
if (stale.length) console.log(`\nDocs: these pages describe what changed; bring them up to date (pnpm docs:stale):\n${stale.map((p) => `  ${PAGES_DIR}/${p.file}`).join("\n")}`);
console.log("\ncheck:fast ok. Run the full `pnpm check` once before review.");
