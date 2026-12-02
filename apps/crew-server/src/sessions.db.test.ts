// Sign-ins in Crew's database: they outlive a restart, keep the 7-day expiry, and store
// only the token's hash.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import pg from "pg";
import { createApp } from "./app.ts";
import { freshSchema, testDatabaseUrl } from "./db/testdb.ts";
import { hashPassword } from "./password.ts";
import { createDbSessionStore, SESSION_TTL_MS } from "./sessions.ts";
import { listen, type Running } from "./test-helpers.ts";

const PASSWORD = "correct horse battery staple";
const HASH = await hashPassword(PASSWORD, { cost: 1024 });

describe.skipIf(!testDatabaseUrl)("sessions in the database", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let clock = 1_800_000_000_000;
  const now = () => clock;
  beforeEach(async () => {
    db = await freshSchema();
    clock = 1_800_000_000_000;
  });
  afterEach(() => db.drop());

  it("stores only the sha256 of the token", async () => {
    const { token } = await createDbSessionStore(db.pool, { now }).create();
    const { rows } = await db.pool.query<{ token_hash: string }>("SELECT token_hash FROM owner_session");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("ends a session 7 days after sign-in, and on sign-out", async () => {
    const store = createDbSessionStore(db.pool, { now });
    const a = await store.create();
    const b = await store.create();
    expect(await store.get(a.token)).toEqual({ expiresAt: clock + SESSION_TTL_MS, memberId: null });
    expect(await store.get("not-a-token")).toBeNull();
    await store.delete(b.token);
    expect(await store.get(b.token)).toBeNull();
    clock += SESSION_TTL_MS;
    expect(await store.get(a.token)).toBeNull();
    // The next sign-in clears expired rows.
    await store.create();
    expect((await db.pool.query("SELECT 1 FROM owner_session")).rowCount).toBe(1);
  });

  it("keeps the owner signed in across a new server with a new pool", async () => {
    const deps = (pool: pg.Pool) => ({
      ownerPasswordHash: HASH,
      sessions: createDbSessionStore(pool, { now }),
      cookieSecure: false,
      allowedOrigins: [],
      now,
    });
    let app: Running = await listen(createApp(deps(db.pool)));
    const res = await fetch(`${app.base}/api/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });
    expect(res.status).toBe(200);
    const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
    await app.close();

    const second = new pg.Pool({ connectionString: testDatabaseUrl, options: `-c search_path=${db.schema}` });
    try {
      app = await listen(createApp(deps(second)));
      const me = await fetch(`${app.base}/api/session`, { headers: { cookie } });
      expect(me.status).toBe(200);
      expect(await me.json()).toEqual({ signedIn: true, expiresAt: new Date(clock + SESSION_TTL_MS).toISOString(), role: "owner", name: "Owner" });
      const out = await fetch(`${app.base}/api/session`, { method: "DELETE", headers: { cookie } });
      expect(out.status).toBe(204);
      expect((await fetch(`${app.base}/api/session`, { headers: { cookie } })).status).toBe(401);
      await app.close();
    } finally {
      await second.end();
    }
  });
});
