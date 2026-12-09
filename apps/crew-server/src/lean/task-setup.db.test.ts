// The setup in the brief (docs/plans/process.md §The setup in the brief): one OK covers the setup,
// a plan inside it asks no one, and the owner's Done on the repo makes the project.
import { parseStackDoc } from "../spaces/stack-doc.ts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createGate } from "./gate.ts";
import { createItems, type ItemView } from "./items.ts";
import { createRepoRequests } from "./repo-requests.ts";
import { seedFiles, createTaskSetup, outsideSetup, readSetup, setupLines } from "./task-setup.ts";
import { createWork, readParts, WorkError } from "./work.ts";

const BODY = {
  brief: "A new web app at app.earnest.io. Done: live there, the light strip on the map.",
  project: { name: "earnest.io web", brand: "earnest.io" },
  repo: "example-org/earnestio-web",
  reads: ["example-org/lumen-api", "example-org/solar-api"],
  site: { url: "https://app.earnest.io", host: "AWS Amplify" },
  servers: ["CORS for app.earnest.io on usr.earnest.io"],
};
const OWNER = { title: "Make the repo and connect Amplify", who: "owner", story: "Only you can.", steps: ["Make example-org/earnestio-web with a README", "Connect it in Amplify"], check: { repo_ready: "example-org/earnestio-web" } };
const BUILD = { title: "The map", who: "Feeni", story: "As a photographer, I want the map first.", tests: ["The map opens first"], after: 1 };

describe("a setup, pure", () => {
  it("is read in words the Weemuu can act on, and listed for the owner", () => {
    const s = readSetup(BODY);
    expect(s).toEqual({ ...BODY, site: { url: "https://app.earnest.io/", host: "AWS Amplify" } });
    expect(readSetup({ brief: "Fix the legend." })).toEqual({ brief: "Fix the legend.", project: null, repo: null, reads: [], site: null, servers: [] });
    const err = (b: Record<string, unknown>) => {
      try {
        readSetup(b);
        return "ok";
      } catch (e) {
        return e instanceof WorkError ? e.field : String(e);
      }
    };
    expect(err({})).toBe("brief");
    expect(err({ ...BODY, repo: "not a repo" })).toBe("repo");
    expect(err({ ...BODY, repo: undefined })).toBe("repo");
    expect(err({ ...BODY, site: { url: "http://app.earnest.io" } })).toBe("site");
    expect(err({ ...BODY, reads: ["lumen-api"] })).toBe("reads");
    const lines = setupLines(s);
    expect(lines[0]).toBe("A new project, earnest.io web in earnest.io, from a new repo you make: example-org/earnestio-web. Weemuu makes the project once the repo is ready, at Ship.");
    expect(lines).toContain("It goes live at https://app.earnest.io/, on AWS Amplify.");
    expect(lines).toContain("The team works in Auto on this task: no Allow cards. Pushes, server changes and Ship still ask you.");
    expect(lines).toContain("A server change it knows of: CORS for app.earnest.io on usr.earnest.io");
  });

  it("a plan stays inside it when the owner's parts check only its repo and its site", () => {
    const s = readSetup(BODY);
    expect(outsideSetup(s, readParts([OWNER, BUILD]))).toBeNull();
    expect(outsideSetup(s, readParts([{ ...OWNER, check: { site_up: "https://app.earnest.io/today" } }, BUILD]))).toBeNull();
    expect(outsideSetup(s, readParts([{ ...OWNER, check: { repo_ready: "example-org/other" } }, BUILD]))).toMatch(/a repo the brief didn't name: example-org\/other/);
    expect(outsideSetup(s, readParts([{ ...OWNER, check: { site_up: "https://earnest.io" } }, BUILD]))).toMatch(/a site the brief didn't name/);
    expect(outsideSetup(s, readParts([{ ...OWNER, check: undefined }, BUILD]))).toMatch(/can't check/);
  });
});

describe("seedFiles", () => {
  it("writes the new repo's README and docs from the brief", () => {
    const [readme, docs] = seedFiles("EAR-1", readSetup(BODY));
    expect(readme!.path).toBe("README.md");
    expect(readme!.text).toMatch(/^# earnest\.io web\n\nA new web app at app\.earnest\.io\./);
    expect(readme!.text).toContain("It goes live at https://app.earnest.io/, on AWS Amplify.");
    expect(readme!.text).toContain("[docs](docs/README.md)");
    expect(docs!.path).toBe("docs/README.md");
    expect(readme!.text).toContain("## Server changes it needs\n\n- CORS for app.earnest.io on usr.earnest.io");
    // docs/README.md is the stack page: one block, fixed lines, read back without a problem.
    expect(docs!.text).toContain("## earnest.io web\nkind: frontend\nwhat: A new web app at app.earnest.io.\nruns: https://app.earnest.io/\ndeploy: AWS Amplify, from the default branch\nneeds: lumen-api, solar-api\ncheck: https://app.earnest.io/");
    expect(parseStackDoc(docs!.text)).toMatchObject({ problems: [], blocks: [{ name: "earnest.io web", kind: "frontend" }] });
  });
});

describe.skipIf(!testDatabaseUrl)("the setup in the brief: four touches", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let project: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const add = async (role: string, name: string) => (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).id!;
    duuni = await add("tech_lead", "Duuni");
    await add("designer", "Nuvi");
    await add("engineer", "Feeni");
    await add("tester", "Kooti");
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'work') RETURNING id`)).id!;
    await one(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'github_app', 'github_app', 'App', 'v1.000000000000.x') RETURNING id`);
  });
  afterEach(async () => db.drop());

  it("one OK keeps the setup and Auto; a plan inside it asks no one; the repo's Done makes the project and moves the task", async () => {
    const created: { raw: Record<string, unknown>; by: { setup: string } }[] = [];
    // eslint-disable-next-line prefer-const -- items and the gate answer each other.
    let gate: ReturnType<typeof createGate>;
    // An answer moves its task in the background (items.ts after): kept here, so each step waits for it.
    const moving: Promise<void>[] = [];
    const settle = async () => void (await Promise.all(moving.splice(0)));
    const items = createItems({ pool: db.pool, schema: s, checkForYou: async () => ({ ok: true }), resume: (item, outcome) => (moving.push(gate.onAnswer(item, outcome)), Promise.resolve()) });
    const work = createWork({ pool: db.pool, schema: s, items });
    const setups = createTaskSetup({ pool: db.pool, schema: s, items });
    gate = createGate({
      pool: db.pool,
      schema: s,
      work,
      chats: { turn: async () => undefined },
      workspace: async () => ({ cwd: "/tmp", profile: { args: [] }, repo: "earnest.io" }),
      raise: (o) => items.raise(o),
      setup: {
        ok: (i) => setups.ok(i),
        ready: async (root, done) =>
          void (await setups.makeProject(root, done, {
            create: async (raw, by) => {
              created.push({ raw, by });
              return { projectId: (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ($1, 'EGW', 'ship') RETURNING id`, [raw.name])).id! };
            },
          })),
      },
    });
    const a = await work.create({ projectId: project, title: "earnest.io on the web", agentId: duuni, queued: true });
    await gate.tick();
    const caller = { runId: "00000000-0000-0000-0000-000000000001", agentId: duuni };

    // The brief hands over only once the owner OK'd it; a small task needs no OK.
    await expect(gate.handOver(await work.get(a.ref), { note: "Design it." })).rejects.toThrow(/propose_setup first/);
    const brief = (await setups.propose(await work.get(a.ref), caller, BODY)).item;
    expect(brief).toMatchObject({ kind: "plan", title: "Brief for EAR-1: earnest.io on the web", why: BODY.brief, payload: { steps: setupLines(readSetup(BODY)) } });
    await expect(setups.propose(await work.get(a.ref), caller, BODY)).rejects.toThrow(/has this brief already/);

    // Touch 1: the owner's OK.
    await items.answer(brief.id, { choice: "yes" }, "web");
    await settle();
    const t = await work.get(a.ref);
    expect(t.setup).toMatchObject({ repo: "example-org/earnestio-web", reads: BODY.reads });
    expect(t.mode).toBe("auto");
    expect(await createRepoRequests({ pool: db.pool, schema: s, items }).granted(t)).toEqual(expect.arrayContaining(BODY.reads));
    await expect(setups.propose(t, caller, BODY)).rejects.toThrow(/OK'd this brief already/);
    await gate.handOver(t, { note: "Design it." });
    await gate.handOver(await work.get(a.ref), { note: "The picked design: B1 v2." });

    // A plan outside the brief is the owner's; one inside it is OK'd at once, as covered by the brief.
    const outside = await items.raise({ kind: "plan", title: "Plan", agentId: duuni, chatId: t.chatId, projectId: project, taskRef: a.ref, payload: { steps: ["Split"], parts: readParts([{ ...OWNER, check: { repo_ready: "example-org/other" } }, BUILD]) } });
    expect(await setups.cover(outside)).toBe(false);
    expect((await items.get(outside.id)).state).toBe("open");
    await items.answer(outside.id, { choice: "no" }, "web");
    await settle();
    const plan = await items.raise({ kind: "plan", title: "Plan", agentId: duuni, chatId: t.chatId, projectId: project, taskRef: a.ref, payload: { steps: ["Split"], parts: readParts([OWNER, BUILD]) } });
    expect(await setups.cover(plan)).toBe(true);
    await settle();
    const got = await items.get(plan.id);
    expect(got).toMatchObject({ state: "yes", answeredBy: "owner", answer: { choice: "yes", covered: brief.id } });
    expect((await one(`SELECT actor_type, summary FROM audit_event WHERE action = 'item.answered' AND target_id = $1`, [plan.id]))).toMatchObject({ actor_type: "system", summary: expect.stringContaining("Weemuu, inside the brief the owner OK'd,") });
    // Its OK made the parts: the owner's For you card, and the map waiting for it.
    expect((await work.get(a.ref)).parts.map((p) => p.ref)).toEqual(["EAR-1.1", "EAR-1.2"]);
    expect(await work.get("EAR-1.2")).toMatchObject({ mode: "auto", waitsFor: { ref: "EAR-1.1" } });
    // A Brief card is never covered, and no plan is for a task with no OK'd brief.
    expect(await setups.cover({ ...brief, state: "open" } as ItemView)).toBe(false);

    // Touch 3: the owner's Done on the repo makes the project, and the task and its parts move there.
    const card = (await one<{ id: string }>(`SELECT id FROM ${s}.item WHERE kind = 'for_you' AND task_ref = 'EAR-1.1'`)).id;
    await items.answer(card, { choice: "Done" }, "web");
    await settle();
    expect(created).toEqual([{ raw: expect.objectContaining({ name: "earnest.io web", repos: ["example-org/earnestio-web"], access: "ship" }), by: { setup: "EAR-1" } }]);
    const moved = await work.get(a.ref);
    expect(moved.project?.name).toBe("earnest.io web");
    expect(moved.setup?.projectId).toBe(moved.project?.id);
    expect((await work.get("EAR-1.2")).project?.name).toBe("earnest.io web");
    expect((await one(`SELECT c.project_id FROM ${s}.chat c WHERE c.id = $1`, [moved.chatId])).project_id).toBe(moved.project?.id);
    expect((await one(`SELECT summary FROM audit_event WHERE action = 'task.moved_project'`)).summary).toBe("EAR-1 moved to its new project earnest.io web, made from example-org/earnestio-web as the owner OK'd in its brief");
    // Made once.
    expect(await setups.makeProject("EAR-1", await items.get(card), { create: async () => Promise.reject(new Error("twice")) })).toBeNull();
  });

  it("seeds the brief's empty repo once, logged and said in the thread; a repo with a branch is left alone", async () => {
    const items = createItems({ pool: db.pool, schema: s });
    const work = createWork({ pool: db.pool, schema: s, items });
    const setups = createTaskSetup({ pool: db.pool, schema: s, items });
    const t = await work.create({ projectId: project, title: "earnest.io on the web", agentId: duuni });
    const calls: { repo: string; paths: string[]; message: string }[] = [];
    let empty = true;
    const git = { seedEmpty: async (repo: string, files: { path: string }[], message: string) => (calls.push({ repo, paths: files.map((f) => f.path), message }), empty ? ((empty = false), "seeded" as const) : ("not_empty" as const)) };
    expect(await setups.seed(t.ref, git)).toBe("none");
    await db.pool.query(`UPDATE ${s}.task SET setup = $2 WHERE id = $1`, [t.id, JSON.stringify(readSetup(BODY))]);
    expect(await setups.seed(t.ref, git)).toBe("seeded");
    expect(await setups.seed(t.ref, git)).toBe("not_empty");
    expect(calls[0]).toEqual({ repo: "example-org/earnestio-web", paths: ["README.md", "docs/README.md"], message: `${t.ref}: README and docs from the brief` });
    expect((await one(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'task.repo_seeded'`)).n).toBe(1);
    expect((await one(`SELECT body FROM ${s}.message WHERE chat_id = $1 AND kind = 'note' ORDER BY created_at DESC LIMIT 1`, [t.chatId])).body).toMatch(/^Weemuu made example-org\/earnestio-web's first commit: README\.md and docs\/README\.md/);
  });
});
