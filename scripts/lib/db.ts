import pg from "pg";

/** Creates the database named in `url` if it doesn't exist. Never drops or changes anything. */
export async function ensureDatabase(url: string): Promise<"created" | "exists"> {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unsafe database name "${name}" in ${target.host}`);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (found.rowCount) return "exists";
    await client.query(`CREATE DATABASE "${name}"`);
    return "created";
  } finally {
    await client.end();
  }
}

/** Returns the server's `server_version_num`, for example 160014 for 16.14. */
export async function serverVersion(url: string): Promise<number> {
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const r = await client.query<{ server_version_num: string }>("SHOW server_version_num");
    return Number(r.rows[0]?.server_version_num);
  } finally {
    await client.end();
  }
}

/** Crew's test database: the same server and user as `url`, with "_test" after the name. */
export function testDatabaseUrl(url: string): string {
  const u = new URL(url);
  u.pathname = `${u.pathname.replace(/\/+$/, "")}_test`;
  return u.toString();
}
