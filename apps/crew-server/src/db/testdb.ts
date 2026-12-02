// Test helper: a fresh, migrated schema in the database named by CREW_TEST_DATABASE_URL,
// dropped afterwards. Database tests are skipped when that variable isn't set;
// `pnpm smoke` sets it, so CI runs them.
import { randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "./migrate.ts";

export const testDatabaseUrl = process.env.CREW_TEST_DATABASE_URL;

export async function freshSchema(): Promise<{ pool: pg.Pool; schema: string; drop: () => Promise<void> }> {
  if (!testDatabaseUrl) throw new Error("CREW_TEST_DATABASE_URL is not set");
  const schema = `t_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  const pool = new pg.Pool({ connectionString: testDatabaseUrl, options: `-c search_path=${schema}`, max: 6 });
  await migrate(pool);
  return {
    pool,
    schema,
    drop: async () => {
      await pool.end();
      const c = new pg.Client({ connectionString: testDatabaseUrl });
      await c.connect();
      await c.query(`DROP SCHEMA ${schema} CASCADE`);
      // The lean tables' own schema (migration 088, runs/schema.ts).
      await c.query(`DROP SCHEMA IF EXISTS ${schema}_lean CASCADE`);
      await c.end();
    },
  };
}
