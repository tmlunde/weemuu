// pnpm vt <file|folder|filter>... — vitest run with the test database set from .env, so
// *.db.test.ts run instead of silently skipping. Extra vitest flags pass through.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, readDotEnv } from "./lib/run.ts";
import { testEnv } from "./lib/worktree.ts";

const dotEnv = existsSync(join(ROOT, ".env")) ? readDotEnv() : {};
const env = testEnv(dotEnv, process.env);
if (!env.CREW_TEST_DATABASE_URL) console.log("No CREW_DATABASE_URL in .env: *.db.test.ts will skip. Run `pnpm bootstrap` (or use `pnpm wt`).");
const r = spawnSync("pnpm", ["exec", "vitest", "run", ...process.argv.slice(2)], { cwd: ROOT, env, stdio: "inherit" });
process.exit(r.status ?? 1);
