// Project access levels (lean spec §4.5, inline-allow-access-levels.md §3–4) against a real
// database: one reader for every check, only the owner sets a level, every change is in the task
// log, a new project starts at Read and never more, and at Work any live Weemuu may push; merging needs Ship.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { TaskLog } from "../tasklog/store.ts";
import { AccessError, atLeast, createAccess, LEVELS, levelWords } from "./access.ts";

const code = async (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof AccessError ? e.code : String(e)));

describe("atLeast (pure)", () => {
  it("orders off < read < work < ship", () => {
    expect(LEVELS).toEqual(["off", "read", "work", "ship"]);
    expect(atLeast("read", "read")).toBe(true);
    expect(atLeast("work", "read")).toBe(true);
    expect(atLeast("ship", "work")).toBe(true);
    expect(atLeast("read", "work")).toBe(false);
    expect(atLeast("off", "read")).toBe(false);
    expect(atLeast(null, "read")).toBe(false);
    // Anything that isn't a level is nothing at all.
    expect(atLeast("write" as never, "read")).toBe(false);
  });
  it("has one line of meaning per level", () => {
    for (const l of LEVELS) expect(levelWords(l).length).toBeGreaterThan(10);
  });
});

describe.skipIf(!testDatabaseUrl)("project access (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let access: ReturnType<typeof createAccess>;
  let p: string;
  let conn: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    access = createAccess({ pool: db.pool, schema: s, now: () => Date.parse("2026-12-01T10:00:00Z") });
    p = (await db.pool.query(`INSERT INTO ${s}.project (name) VALUES ('Cashbook') RETURNING id`)).rows[0].id;
    conn = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, updated_at) VALUES (gen_random_uuid(), 'github_app', 'github_app', 'App', 'v1.000000000000.x', '2026-01-01') RETURNING id`)).rows[0].id;
    await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, connection_id, full_name) VALUES ($1, 0, $2, 'example-org/cashbook')`, [p, conn]);
  });
  afterEach(() => db.drop());

  it("a new project is at Read, set by nobody: never more than today", async () => {
    expect(await access.levelOf(p)).toBe("read");
    expect(await access.get(p)).toMatchObject({ level: "read", at: null, by: null });
    expect(await access.levelOf("00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(await access.levelOf("not-a-uuid")).toBeNull();
  });

  it("setLevel: the owner only, in a transaction, logged with before and after, bumps the repos' connection", async () => {
    const r = await access.setLevel(p, "work", { by: "owner", via: "project" });
    expect(r).toMatchObject({ level: "work", from: "read" });
    expect(await access.levelOf(p)).toBe("work");
    const row = (await db.pool.query(`SELECT access, access_by, access_at FROM ${s}.project WHERE id = $1`, [p])).rows[0];
    expect(row).toMatchObject({ access: "work", access_by: "owner" });
    expect(new Date(row.access_at).toISOString()).toBe("2026-12-01T10:00:00.000Z");
    const c = (await db.pool.query(`SELECT updated_at FROM ${s}.connection WHERE id = $1`, [conn])).rows[0];
    expect(new Date(c.updated_at).toISOString()).toBe("2026-12-01T10:00:00.000Z");
    const log = (await db.pool.query("SELECT action, actor_type, target_id, details FROM audit_event ORDER BY seq")).rows;
    expect(log).toEqual([{ action: "project.access", actor_type: "owner", target_id: p, details: { projectId: p, from: "read", to: "work", via: "project" } }]);
    expect((await new TaskLog(db.pool).verify()).ok).toBe(true);
  });

  it("refuses anything but the owner, a level that isn't one, and an unknown project; nothing changes or is logged", async () => {
    expect(await code(access.setLevel(p, "ship", { by: "agent" as never, via: "allow_card" }))).toBe("owner_only");
    expect(await code(access.setLevel(p, "admin" as never, { by: "owner", via: "project" }))).toBe("bad_level");
    expect(await code(access.setLevel("00000000-0000-0000-0000-000000000000", "work", { by: "owner", via: "project" }))).toBe("not_found");
    expect(await access.levelOf(p)).toBe("read");
    expect((await db.pool.query("SELECT 1 FROM audit_event")).rowCount).toBe(0);
  });

  it("the same level again changes nothing and logs nothing", async () => {
    await access.setLevel(p, "read", { by: "owner", via: "project" });
    expect((await db.pool.query("SELECT 1 FROM audit_event")).rowCount).toBe(0);
  });

  it("mayPush: at Work or Ship any live Weemuu may push, whatever its role; Off and Read never; merging needs Ship", async () => {
    const one = async (sql: string) => (await db.pool.query(sql)).rows[0].id as string;
    const designer = await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Feeni', 'live') RETURNING id`);
    const hire = await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Olli', 'hired') RETURNING id`);
    const gone = await one(`INSERT INTO ${s}.agent (role, name, stage, left_at) VALUES ('tech_lead', 'Old', 'gone', now()) RETURNING id`);
    expect(await access.mayPush(p, designer)).toBe(false);
    await access.setLevel(p, "work", { by: "owner", via: "project" });
    // The level alone decides, whatever the role: a designer on the team pushes too.
    expect(await access.mayPush(p, designer)).toBe(true);
    expect(await access.mayMerge(p)).toBe(false);
    // Not yet live, gone, or not a Weemuu at all: never.
    expect(await access.mayPush(p, hire)).toBe(false);
    expect(await access.mayPush(p, gone)).toBe(false);
    expect(await access.mayPush(p, "not-an-id")).toBe(false);
    await access.setLevel(p, "ship", { by: "owner", via: "project" });
    expect(await access.mayPush(p, designer)).toBe(true);
    expect(await access.mayMerge(p)).toBe(true);
    await access.setLevel(p, "off", { by: "owner", via: "project" });
    expect(await access.mayPush(p, designer)).toBe(false);
    expect(await access.mayMerge(p)).toBe(false);
    expect(await access.mayPush("00000000-0000-0000-0000-000000000000", designer)).toBe(false);
  });

  it("repoReadable follows the level of the project that holds the repo", async () => {
    expect(await access.repoReadable("Example-Org/cashbook")).toBe(true);
    expect(await access.repoReadable("example-org/other")).toBe(false);
    await access.setLevel(p, "off", { by: "owner", via: "project" });
    expect(await access.repoReadable("example-org/cashbook")).toBe(false);
  });

  it("has no push roles any more (migration 104): the view is the level, who and when", async () => {
    expect(Object.keys((await access.get(p))!).sort()).toEqual(["at", "by", "level", "words"]);
    expect((await db.pool.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'project' AND column_name = 'push_roles'`, [s.replaceAll('"', "")])).rowCount).toBe(0);
  });

  it("the table holds the rule too: a level is one of four, and who and when come together", async () => {
    await expect(db.pool.query(`UPDATE ${s}.project SET access = 'write' WHERE id = $1`, [p])).rejects.toThrow(/check/);
    await expect(db.pool.query(`UPDATE ${s}.project SET access_at = now() WHERE id = $1`, [p])).rejects.toThrow(/project_access_who/);
  });
});
