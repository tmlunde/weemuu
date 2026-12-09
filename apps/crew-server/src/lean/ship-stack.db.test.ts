// hand_in and the stack page (spaces/stack-doc.ts): a change to what runs comes with its block in
// docs/README.md, and a page it touches keeps to the template; the rest is handed in as before.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createItems } from "./items.ts";
import { createShip } from "./ship.ts";
import { createWork } from "./work.ts";

const COMMIT = "a".repeat(40);
const PAGE = "# Sky\n\n## Sky view\nkind: frontend\nruns: https://app.earnest.io\ndeploy: Amplify, from main\n";

describe.skipIf(!testDatabaseUrl)("hand_in keeps the stack page true", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let caller: { runId: string; agentId: string };
  let ship: ReturnType<typeof createShip>;
  let files: string[] = [];
  let page: string | null = null;
  const asked: { repo: string; commit: string; path: string }[] = [];

  beforeEach(async () => {
    db = await freshSchema();
    const s = await leanSchema(db.pool);
    asked.length = 0;
    const work = createWork({ pool: db.pool, schema: s });
    const agent = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('engineer', 'Pemi', 'live') RETURNING id`)).rows[0]!.id;
    const project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'read') RETURNING id`)).rows[0]!.id;
    const t = await work.create({ projectId: project, title: "Sky view", agentId: agent });
    await work.setState(t.ref, "doing", { actorType: "system" });
    const store = await runStore(db.pool, s);
    const runId = await store.open({ agentId: agent, kind: "task", taskId: t.id, cwd: "/x", model: "m", sessionId: "s", tokenHash: mintToken().hash });
    caller = { runId, agentId: agent };
    ship = createShip({
      work,
      items: createItems({ pool: db.pool, schema: s }),
      repoOf: async () => ({ repo: "example-org/earnestio-app", shared: "/clones/app", defaultBranch: "main", noCi: false, access: "read" }),
      copyDir: () => "/tasks/ear-1",
      keepDir: () => "/keep/ear-1",
      github: null,
      takeIn: async (o) => ({ ok: true, handIn: { branch: o.branch, commit: o.commit, base: "b".repeat(40), files: files.map((path) => ({ path, added: 1, removed: 0 })), moreFiles: false, repo: "/keep/ear-1" } }),
      fileAt: async (repo, commit, path) => (asked.push({ repo, commit, path }), page),
    });
  });
  afterEach(async () => db.drop());
  const body = { branch: "sky", commit: COMMIT, changed: "The sky view.", howToCheck: "Open it.", docs: "docs/README.md: Sky view's block" };

  it("refuses a change to what runs without its block, and reads the page from the commit taken in", async () => {
    files = ["amplify.yml", "src/App.tsx"];
    page = PAGE;
    await expect(ship.handIn(caller, body)).rejects.toThrow(/changes what runs \(amplify\.yml\) but not docs\/README\.md/);
    expect(asked).toEqual([{ repo: "/keep/ear-1", commit: COMMIT, path: "docs/README.md" }]);
    files = ["amplify.yml", "docs/README.md", "src/App.tsx"];
    const got = await ship.handIn(caller, body);
    expect(got.task.state).toBe("review");
  });

  it("refuses a page it touches that leaves the template", async () => {
    files = ["docs/README.md"];
    page = "# Sky\n\n## The brief\n\nA new web app for the sky.\n";
    await expect(ship.handIn(caller, body)).rejects.toThrow(/leaves the template/);
  });

  it("a change to code alone is handed in as before, page or not", async () => {
    files = ["src/App.tsx"];
    page = null;
    const got = await ship.handIn(caller, body);
    expect(got.task.handIn).toMatchObject({ commit: COMMIT });
  });
});
