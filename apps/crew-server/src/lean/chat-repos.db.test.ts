// use_repo (docs/plans/acts.md 2): a chat's Weemuu finds one of Weemuu's repos by name and gets a
// copy in the thread's folder; an Off project asks the owner first; a task run is pointed elsewhere.
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { copyName, createChatRepos } from "./chat-repos.ts";

describe.skipIf(!testDatabaseUrl)("use_repo", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let items: ReturnType<typeof createItems>;
  let repos: ReturnType<typeof createChatRepos>;
  let dir: string;
  let chat: string;
  let lights: string;
  let fail: string | null;
  const copies: { repo: string; to: string }[] = [];
  const caller = { runId: "", agentId: "" };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    items = createItems({ pool: db.pool, schema: s });
    dir = await mkdtemp(join(tmpdir(), "use-repo-"));
    copies.length = 0;
    fail = null;
    repos = createChatRepos({
      pool: db.pool,
      schema: s,
      items,
      chatFolder: async (id) => {
        const f = join(dir, id);
        await mkdir(f, { recursive: true });
        return f;
      },
      copy: async (repo, to) => {
        if (fail) throw new Error(fail);
        copies.push({ repo, to });
        await mkdir(join(to, ".git"), { recursive: true });
      },
    });
    caller.agentId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0]!.id;
    caller.runId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, status) VALUES ($1, 'chat', 'running') RETURNING id`, [caller.agentId])).rows[0]!.id;
    const earth = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'work') RETURNING id`)).rows[0]!.id;
    const api = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io API', 'API', 'read') RETURNING id`)).rows[0]!.id;
    lights = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('Lights', 'LIG', 'off') RETURNING id`)).rows[0]!.id;
    for (const [p, repo, n] of [[earth, "example-org/earnest.io", 0], [api, "example-org/earnestio-api", 0], [api, "other-org/earnest.io", 1], [lights, "example-org/lumen-api", 0]] as const) await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, $2, $3)`, [p, n, repo]);
    // A server's chat: no project, as in the owner's screenshot.
    chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('eu-b-photon02: what the check found') RETURNING id`)).rows[0]!.id;
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });
  const ctx = () => ({ chatId: chat, taskRef: null });

  it("no repo: the list, with each one's project and access", async () => {
    const got = await repos.use(caller, ctx(), {});
    expect(got.message).toContain("- example-org/earnest.io (earnest.io app, work)");
    expect(got.message).toContain("- example-org/lumen-api (Lights, Off: asks the owner)");
  });

  it("a repo by owner/name or by a name only one has: a copy in the thread's folder, made once", async () => {
    const got = await repos.use(caller, ctx(), { repo: "EXAMPLE-ORG/earnest.io" });
    const path = join(dir, chat, copyName("example-org/earnest.io"));
    expect(got).toMatchObject({ path, shown: "example-org/earnest.io at example-org__earnest.io" });
    expect(got.message).toMatch(/use the git tool/);
    expect(copies).toEqual([{ repo: "example-org/earnest.io", to: path }]);
    expect((await repos.use(caller, ctx(), { repo: "earnestio-api" })).path).toBe(join(dir, chat, "example-org__earnestio-api"));
    // The second time: the same copy, as it was left.
    expect((await repos.use(caller, ctx(), { repo: "example-org/earnest.io" })).message).toMatch(/as you left it/);
    expect(copies).toHaveLength(2);
  });

  it("a name two repos have asks which; a repo Weemuu doesn't have says so with the list; a failed copy says why", async () => {
    expect((await repos.use(caller, ctx(), { repo: "earnest.io" })).message).toBe("More than one repo is called earnest.io: example-org/earnest.io, other-org/earnest.io. Call use_repo with owner/name.");
    expect((await repos.use(caller, ctx(), { repo: "example-org/nope" })).message).toMatch(/^Weemuu doesn't have example-org\/nope\. The repos it has:\n- /);
    fail = "GitHub said no";
    expect((await repos.use(caller, ctx(), { repo: "example-org/earnest.io" })).message).toMatch(/couldn't copy example-org\/earnest\.io: GitHub said no/);
    await expect(repos.use(caller, ctx(), { repo: "../etc" })).rejects.toMatchObject({ code: "bad_input" });
  });

  it("an Off project: one question in Needs you in this thread with the project's page; no copy", async () => {
    const got = await repos.use(caller, ctx(), { repo: "lumen-api", why: "The sunrise colours live there." });
    expect(got.message).toMatch(/End your turn/);
    const open = (await items.list()).open;
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ kind: "question", title: "Duuni wants to use example-org/lumen-api here, but Lights is Off.", payload: { options: ["Give it Read", "Not now"], level: { projectId: lights, option: 0, to: "read" }, link: { href: `/project.html?id=${lights}` }, repoRequest: { repo: "example-org/lumen-api" } } });
    expect((await repos.use(caller, ctx(), { repo: "lumen-api" })).message).toMatch(/^The owner has this ask already/);
    expect((await items.list()).open).toHaveLength(1);
    expect(copies).toEqual([]);
  });

  it("a task's run is pointed to its own repos and request_repo", async () => {
    await expect(repos.use(caller, { chatId: chat, taskRef: "EAR-1" }, { repo: "example-org/earnest.io" })).rejects.toMatchObject({ code: "bad_state" });
    await expect(repos.use(caller, { chatId: null, taskRef: null }, {})).rejects.toMatchObject({ code: "bad_state" });
  });
});
