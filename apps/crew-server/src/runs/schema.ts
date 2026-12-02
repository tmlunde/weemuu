// Where the lean tables live (migration 088): "lean" on a real install, whose search_path is
// public; "<schema>_lean" for a test's own schema (db/testdb.ts), so tests never share them.
import type pg from "pg";

export const leanSchemaFor = (current: string): string => (current === "public" ? "lean" : `${current}_lean`);

/** The lean schema of this pool's database, quoted for SQL. */
export async function leanSchema(pool: pg.Pool): Promise<string> {
  const { rows } = await pool.query<{ s: string }>("SELECT current_schema() AS s");
  const name = leanSchemaFor(rows[0]?.s ?? "public");
  if (!/^[a-z0-9_]{1,63}$/.test(name)) throw new Error(`Not a schema name: ${name}`);
  return `"${name}"`;
}
