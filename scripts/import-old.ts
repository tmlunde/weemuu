// Imports an install from before the lean schema, once: the old crew tables in CREW_DATABASE_URL
// and the old Paperclip database, into the lean schema (apps/crew-server/src/import/old-install.ts).
// Usage: pnpm import:old --dry-run                    prints what it would write and skip; writes nothing
//        pnpm import:old [--paperclip <database url>]  imports (refused if done before, or in use)
// The Paperclip database is --paperclip, else PAPERCLIP_DATABASE_URL from .env (an old install's
// .env still has it); without either, Paperclip's part is skipped and said so. Run it on a copy of
// the install's database first, with --dry-run, and only then on the real one. Never drops a table.
import { existsSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { migrate } from "../apps/crew-server/src/db/migrate.ts";
import { ImportError, importOldInstall, reportLines } from "../apps/crew-server/src/import/old-install.ts";
import { ROOT, readDotEnv } from "./lib/run.ts";

const env: Record<string, string | undefined> = { ...(existsSync(join(ROOT, ".env")) ? readDotEnv() : {}), ...process.env };
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const at = args.indexOf("--paperclip");
const paperclipUrl = at >= 0 ? args[at + 1] : env.PAPERCLIP_DATABASE_URL;
if (args.some((a) => a.startsWith("-") && a !== "--dry-run" && a !== "--paperclip") || (at >= 0 && !paperclipUrl?.startsWith("postgres"))) {
  console.error("Usage: pnpm import:old [--dry-run] [--paperclip postgres://…/crew_paperclip]");
  process.exit(2);
}
if (!env.CREW_DATABASE_URL) {
  console.error("CREW_DATABASE_URL isn't set in .env.");
  process.exit(1);
}

const crew = new pg.Pool({ connectionString: env.CREW_DATABASE_URL });
const paperclip = paperclipUrl ? new pg.Pool({ connectionString: paperclipUrl }) : null;
try {
  // The lean schema must be there to write into (crew-server makes it at start too).
  if (!dryRun) await migrate(crew);
  const report = await importOldInstall({ crew, paperclip: paperclip ? { pool: paperclip } : null, dryRun });
  console.log(reportLines(report).join("\n"));
} catch (e) {
  if (e instanceof ImportError) {
    console.error(e.message);
    process.exit(1);
  }
  throw e;
} finally {
  await crew.end();
  await paperclip?.end();
}
