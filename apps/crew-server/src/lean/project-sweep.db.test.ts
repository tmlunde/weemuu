// A project's repos are there to read (docs/plans/stuck-work.md §4): the sweep onboards a project
// the map made (no onboarding row, as EAR on photon), clones a repo added after the project's
// clone, leaves an Off project and a cloned repo alone, and tries a failed clone again only after
// RETRY_MS.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createAccess } from "./access.ts";
import { createLeanProjects, RETRY_MS } from "./projects.ts";

describe.skipIf(!testDatabaseUrl)("the project sweep", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let clock: number;
  let cloned: string[];
  let broken: Set<string>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    clock = Date.parse("2026-12-06T12:00:00Z");
    cloned = [];
    broken = new Set();
  });
  afterEach(() => db.drop());

  const make = async (name: string, access: string, repos: string[]) => {
    // As the map makes it (lean/map.ts make): the project and its repos, no onboarding.
    const id = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, access) VALUES ($1, $2) RETURNING id`, [name, access])).rows[0]!.id;
    for (const [i, r] of repos.entries()) await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, $2, $3)`, [id, i, r]);
    return id;
  };
  const setup = () => {
    const projects = createLeanProjects({
      pool: db.pool,
      schema: s,
      access: createAccess({ pool: db.pool, schema: s }),
      clone: async (r) => {
        cloned.push(r.fullName);
        return broken.has(r.fullName) ? { ok: false, reason: "GitHub said no" } : { ok: true, dir: `/data/work/${r.fullName}` };
      },
      scan: async () => ({ designFiles: 2 }),
      isGithub: async () => true,
      now: () => clock,
    });
    const settle = async (...ids: string[]) => {
      for (const id of ids) await projects.settled(id);
    };
    return { projects, settle };
  };
  const repos = async (id: string) => (await db.pool.query(`SELECT full_name, dir, cloned_at IS NOT NULL AS cloned FROM ${s}.repo WHERE project_id = $1 ORDER BY position`, [id])).rows;

  it("onboards a project the map made, clones only what isn't cloned, and leaves an Off project alone", async () => {
    const { projects, settle } = setup();
    const ear = await make("earnest.io app", "read", ["example-org/earnest.io", "example-org/earnestio-userbackend"]);
    const off = await make("Hidden", "off", ["example-org/secret"]);
    expect(await projects.sweep()).toBe(1);
    await settle(ear, off);
    expect(await repos(ear)).toEqual([
      { full_name: "example-org/earnest.io", dir: "/data/work/example-org/earnest.io", cloned: true },
      { full_name: "example-org/earnestio-userbackend", dir: "/data/work/example-org/earnestio-userbackend", cloned: true },
    ]);
    expect(await repos(off)).toEqual([{ full_name: "example-org/secret", dir: null, cloned: false }]);
    expect((await projects.onboarding(ear)).steps.map((x) => [x.id, x.state]).slice(0, 2)).toEqual([
      ["clone", "done"],
      ["scan", "done"],
    ]);
    // Nothing more to do: the next sweep starts nothing.
    expect(await projects.sweep()).toBe(0);
    // A repo added later is cloned, alone.
    cloned = [];
    await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 2, 'example-org/lumen-api')`, [ear]);
    expect(await projects.sweep()).toBe(1);
    await settle(ear);
    expect(cloned).toEqual(["example-org/lumen-api"]);
  });

  it("a failed clone waits RETRY_MS, then is tried again", async () => {
    const { projects, settle } = setup();
    broken.add("example-org/earnest.io");
    const ear = await make("earnest.io app", "read", ["example-org/earnest.io"]);
    await projects.sweep();
    await settle(ear);
    expect((await projects.onboarding(ear)).steps[0]).toMatchObject({ id: "clone", state: "failed" });
    clock += RETRY_MS - 60_000;
    expect(await projects.sweep()).toBe(0);
    broken.clear();
    clock += 2 * 60_000;
    expect(await projects.sweep()).toBe(1);
    await settle(ear);
    expect(await repos(ear)).toEqual([{ full_name: "example-org/earnest.io", dir: "/data/work/example-org/earnest.io", cloned: true }]);
  });
});
