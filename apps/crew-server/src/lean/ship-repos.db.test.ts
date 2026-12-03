// hand_in to one of the task's repos: the repo named is the one looked up, its copy the one taken in from, and the hand-in is
// that repo's; a repo the task may not use is refused in words; unnamed, its own as before.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createItems } from "./items.ts";
import { createShip } from "./ship.ts";
import { createWork } from "./work.ts";

const COMMIT = "a".repeat(40);

describe.skipIf(!testDatabaseUrl)("hand_in to one of the task's repos", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let caller: { runId: string; agentId: string };
  let ship: ReturnType<typeof createShip>;
  const asked: (string | null | undefined)[] = [];
  const takes: { shared: string; copyDir: string }[] = [];

  beforeEach(async () => {
    db = await freshSchema();
    const s = await leanSchema(db.pool);
    asked.length = 0;
    takes.length = 0;
    const work = createWork({ pool: db.pool, schema: s });
    const agent = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('engineer', 'Feeni', 'live') RETURNING id`)).rows[0]!.id;
    const project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'read') RETURNING id`)).rows[0]!.id;
    const t = await work.create({ projectId: project, title: "Wake me", agentId: agent });
    await work.setState(t.ref, "doing", { actorType: "system" });
    const store = await runStore(db.pool, s);
    const runId = await store.open({ agentId: agent, kind: "task", taskId: t.id, cwd: "/x", model: "m", sessionId: "s", tokenHash: mintToken().hash });
    caller = { runId, agentId: agent };
    ship = createShip({
      work,
      items: createItems({ pool: db.pool, schema: s }),
      repoOf: async (_t, named) => {
        asked.push(named);
        if (named && named !== "example-org/earnestio-userbackend") throw new Error(`${named} isn't one of earnest.io app's repos. Ask for it with request_repo.`);
        return named ? { repo: named, shared: "/clones/userbackend", defaultBranch: "main", noCi: false, access: "read" } : { repo: "example-org/earnest.io", shared: "/clones/earnest.io", defaultBranch: "main", noCi: false, access: "read" };
      },
      copyDir: (_t, repo) => (repo ? `/tasks/ear-1-repos/${repo.replace("/", "__")}` : "/tasks/ear-1"),
      keepDir: () => "/keep/ear-1",
      github: null,
      takeIn: async (o) => (takes.push({ shared: o.shared, copyDir: o.copyDir }), { ok: true, handIn: { branch: o.branch, commit: o.commit, base: "b".repeat(40), files: [{ path: "api/alarm.ts", added: 30, removed: 0 }], moreFiles: false, repo: "/keep/ear-1" } }),
    });
  });
  afterEach(async () => db.drop());
  const body = (repo?: string) => ({ branch: "wake", commit: COMMIT, changed: "Alarm endpoints.", howToCheck: "POST /alarm.", docs: "nothing to change", ...(repo ? { repo } : {}) });

  it("the named repo: its copy is taken in, and the hand-in is that repo's", async () => {
    const got = await ship.handIn(caller, body("example-org/earnestio-userbackend"));
    expect(asked[0]).toBe("example-org/earnestio-userbackend");
    expect(takes).toEqual([{ shared: "/clones/userbackend", copyDir: "/tasks/ear-1-repos/example-org__earnestio-userbackend" }]);
    expect(got.task.handIn).toMatchObject({ repo: "example-org/earnestio-userbackend", commit: COMMIT });
  });

  it("unnamed: its own repo, as before; a repo it may not use is refused, saying how to ask", async () => {
    await expect(ship.handIn(caller, body("example-org/forest-api"))).rejects.toThrow("example-org/forest-api isn't one of earnest.io app's repos. Ask for it with request_repo.");
    expect(takes).toEqual([]);
    const got = await ship.handIn(caller, body());
    expect(takes).toEqual([{ shared: "/clones/earnest.io", copyDir: "/tasks/ear-1" }]);
    expect(got.task.handIn).toMatchObject({ repo: "example-org/earnest.io" });
  });
});
