// A project Map my servers made before 3 Dec had no views, and its pages said "This project doesn't
// have this view". Its two views are made the first time they are asked for.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createAccess } from "./access.ts";
import { createMadeOf, MadeOfError } from "./made-of.ts";

describe.skipIf(!testDatabaseUrl)("a project's views", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
  });
  afterEach(() => db.drop());

  it("a project without views gets architecture and designs when asked, with its codebases; never a view it can't have", async () => {
    const madeOf = createMadeOf({ pool: db.pool, schema: s, access: createAccess({ pool: db.pool, schema: s }), withFiles: (d, f) => f(d) });
    const pid = (await db.pool.query(`INSERT INTO ${s}.project (name) VALUES ('earnest.io API 2') RETURNING id`)).rows[0].id as string;
    await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 0, 'example-org/sentinel-api'), ($1, 1, 'example-org/location-api')`, [pid]);
    const arch = await madeOf.view(pid, "architecture");
    expect(arch.repos?.map((r) => r.fullName)).toEqual(["example-org/sentinel-api", "example-org/location-api"]);
    // Both at once, so the Designs tab shows beside it.
    expect(arch.otherViews).toEqual(["designs"]);
    await madeOf.view(pid, "designs");
    expect((await db.pool.query(`SELECT kind FROM ${s}.view WHERE project_id = $1 ORDER BY kind`, [pid])).rows.map((r) => r.kind)).toEqual(["architecture", "designs"]);
    await expect(madeOf.view(pid, "data")).rejects.toBeInstanceOf(MadeOfError);
  });
});
