// Test helper: a fresh schema in CREW_TEST_DATABASE_URL with weemuu.com's tables, dropped after.
import { randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "@workforce/crew-server/src/db/migrate.ts";
import { MIGRATIONS } from "./wire.ts";

export const testDatabaseUrl = process.env.CREW_TEST_DATABASE_URL;

export async function freshAccountSchema(): Promise<{ pool: pg.Pool; drop: () => Promise<void> }> {
  if (!testDatabaseUrl) throw new Error("CREW_TEST_DATABASE_URL is not set");
  const schema = `acct_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  const pool = new pg.Pool({ connectionString: testDatabaseUrl, options: `-c search_path=${schema}`, max: 6 });
  await migrate(pool, MIGRATIONS);
  return {
    pool,
    drop: async () => {
      await pool.end();
      const c = new pg.Client({ connectionString: testDatabaseUrl });
      await c.connect();
      await c.query(`DROP SCHEMA ${schema} CASCADE`);
      await c.end();
    },
  };
}
