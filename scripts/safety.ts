// Runs the safety-rule suite (scripts/lib/safety.ts) against the test database, and fails if any
// of its tests fails or is skipped. Usage: pnpm safety
// In CI it also writes a per-rule table to the job summary.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { testDatabaseUrl } from "./lib/db.ts";
import { ROOT, readDotEnv } from "./lib/run.ts";
import { SAFETY_FILES, summarize, table, type JsonReport } from "./lib/safety.ts";

const env = { ...(existsSync(join(ROOT, ".env")) ? readDotEnv() : {}), ...process.env } as Record<string, string | undefined>;
const need = (k: string): string => {
  const v = env[k];
  if (!v) throw new Error(`${k} is missing in .env. Run pnpm bootstrap first.`);
  return v;
};
const testDb = env.CREW_TEST_DATABASE_URL || testDatabaseUrl(need("CREW_DATABASE_URL"));
const out = join(ROOT, ".data/safety");
mkdirSync(out, { recursive: true });

const reportFile = join(out, "report.json");
const vitest = spawnSync("pnpm", ["exec", "vitest", "run", ...SAFETY_FILES, "--reporter=default", "--reporter=json", `--outputFile.json=${reportFile}`], {
  cwd: ROOT,
  stdio: "inherit",
  env: { ...process.env, CREW_TEST_DATABASE_URL: testDb },
});
if (!existsSync(reportFile)) {
  console.error(`vitest wrote no report (exit ${vitest.status ?? vitest.signal}).`);
  process.exit(1);
}

const { rules, ok, problems } = summarize(JSON.parse(readFileSync(reportFile, "utf8")) as JsonReport, ROOT);
const md = table(rules);
console.log(`\nSafety-rule suite\n\n${md}\n`);
if (problems.length) console.log(["Not passing:", ...problems.map((p) => `- ${p}`)].join("\n"));
if (env.GITHUB_STEP_SUMMARY) {
  const list = problems.length ? `\n\n**Not passing**\n\n${problems.map((p) => `- ${p}`).join("\n")}` : "\n\nEvery safety-rule test ran and passed; none skipped.";
  appendFileSync(env.GITHUB_STEP_SUMMARY, `## Safety-rule suite\n\n${md}${list}\n`);
}
const pass = ok && vitest.status === 0;
console.log(pass ? "safety ok" : "safety FAILED");
process.exit(pass ? 0 : 1);
