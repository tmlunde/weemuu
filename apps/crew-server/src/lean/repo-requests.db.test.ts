// request_repo: a Weemuu asks for a repo its task can't change; the owner gets one
// question with a link to where it's set; a yes gives the task (and its parts) that repo.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createRepoRequests } from "./repo-requests.ts";
import { createWork, type TaskView } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("request_repo", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let items: ReturnType<typeof createItems>;
  let req: ReturnType<typeof createRepoRequests>;
  let task: TaskView;
  let api: string;
  let lights: string;
  const caller = { runId: "00000000-0000-4000-8000-000000000000", agentId: "" };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    items = createItems({ pool: db.pool, schema: s });
    req = createRepoRequests({ pool: db.pool, schema: s, items });
    caller.agentId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0]!.id;
    const app = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'read') RETURNING id`)).rows[0]!.id;
    api = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io API', 'API', 'read') RETURNING id`)).rows[0]!.id;
    lights = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('Lights', 'LIG', 'off') RETURNING id`)).rows[0]!.id;
    for (const [p, repo, n] of [[app, "example-org/earnest.io", 0], [app, "example-org/earnestio-userbackend", 1], [api, "example-org/forest-api", 0], [lights, "example-org/lumen-api", 0]] as const) await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, $2, $3)`, [p, n, repo]);
    const work = createWork({ pool: db.pool, schema: s });
    task = await work.create({ projectId: app, title: "Wake me", agentId: caller.agentId });
    // The run raising it isn't real here: no run row is needed for raise.
    caller.runId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, status) VALUES ($1, 'task', 'running') RETURNING id`, [caller.agentId])).rows[0]!.id;
  });
  afterEach(async () => db.drop());
  const open = async () => (await items.list()).open;

  it("another project's repo: asks to allow it for the task, with a link to that project; a yes gives it", async () => {
    const got = await req.request(task, caller, { repo: "example-org/forest-api", why: "The light card is a shared component there." });
    expect(got.message).toMatch(/^Asked the owner in Needs you/);
    const [q] = await open();
    expect(q).toMatchObject({
      kind: "question",
      title: "Let Duuni change example-org/forest-api (earnest.io API) for EAR-1?",
      why: "The light card is a shared component there. Yes gives EAR-1 a copy of it to work in. To push a hand-in, earnest.io API needs Work or Ship (it's at Read): set it on its page.",
      payload: { options: ["Yes, for this task", "No"], link: { label: "Open earnest.io API", href: `/project.html?id=${api}` }, repoRequest: { repo: "example-org/forest-api" } },
    });
    // Asked once.
    expect((await req.request(task, caller, { repo: "example-org/forest-api", why: "again" })).message).toBe("The owner has this ask already, in Needs you.");
    expect(await req.granted(task)).toEqual([]);
    await items.answer(q!.id, { choice: "Yes, for this task" }, "web");
    expect(await req.granted(task)).toEqual(["example-org/forest-api"]);
    expect(await req.granted({ ref: "EAR-1.2" })).toEqual(["example-org/forest-api"]);
    expect((await req.request(task, caller, { repo: "EXAMPLE-ORG/forest-api", why: "x" })).message).toBe("example-org/forest-api is yours for EAR-1 already: your next turn has a copy of it.");
  });

  it("a project that is Off, and a repo in no project: points to the page where it's set; its own repo needs no ask", async () => {
    await req.request(task, caller, { repo: "example-org/lumen-api", why: "Sunrise colour lives there." });
    await req.request(task, caller, { repo: "example-org/new-thing", why: "A new service." });
    const qs = await open();
    expect(qs.map((q) => [q.title, (q.payload as { link: { href: string } }).link.href])).toEqual(expect.arrayContaining([
      ["Duuni wants example-org/lumen-api for EAR-1, but Lights is Off.", `/project.html?id=${lights}`],
      ["Duuni wants to use example-org/new-thing for EAR-1: it isn't in any project yet.", `/project.html?id=${task.project!.id}`],
    ]));
    expect((await req.request(task, caller, { repo: "example-org/earnestio-userbackend", why: "x" })).message).toBe("example-org/earnestio-userbackend is one of earnest.io app's repos: your repos list has your copy of it.");
    await expect(req.request(task, caller, { repo: "not a repo", why: "x" })).rejects.toThrow(/owner\/name/);
  });
});
