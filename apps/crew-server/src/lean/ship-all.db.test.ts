// Ship ships it all (9 Dec: EAR-1 handed in its backend alone, unpushed, and the Ship yes shipped
// nothing): every repo the task changed is handed in before the owner's ask, no Ship card goes
// out for a hand-in that isn't pushed, Ship merges each repo, and a repo with no CI asks once how
// it is checked.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import type { CheckBy } from "./checks.ts";
import { createAccess } from "./access.ts";
import { createItems } from "./items.ts";
import { createShip } from "./ship.ts";
import { stepWords } from "./gate.ts";
import { createWork } from "./work.ts";

const APP = "a".repeat(40);
const API = "b".repeat(40);

describe.skipIf(!testDatabaseUrl)("Ship ships it all", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let caller: { runId: string; agentId: string };
  let ref: string;
  let ship: ReturnType<typeof createShip>;
  let items: ReturnType<typeof createItems>;
  let work: ReturnType<typeof createWork>;
  let apiProject: string;
  let pending: { repo: string; why: string; commit?: string }[] = [];
  let ci: "none" | "passed" = "passed";
  let pushOk = true;
  const calls: string[] = [];
  const set: { repo: string; checkBy: CheckBy; checkCmd: string | null }[] = [];
  const checks = new Map<string, { checkBy: CheckBy; checkCmd: string | null }>();

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    calls.length = 0;
    set.length = 0;
    checks.clear();
    pending = [];
    ci = "passed";
    pushOk = true;
    items = createItems({ pool: db.pool, schema: s, access: createAccess({ pool: db.pool, schema: s }) });
    // lumen-api's own project, at Read (as earnest.io API on 9 Dec).
    apiProject = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io API', 'EGA', 'read') RETURNING id`)).rows[0]!.id;
    work = createWork({ pool: db.pool, schema: s, items });
    const agent = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('engineer', 'Pemi', 'live') RETURNING id`)).rows[0]!.id;
    const project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).rows[0]!.id;
    const t = await work.create({ projectId: project, title: "Fresh look", agentId: agent });
    ref = t.ref;
    await work.setState(t.ref, "doing", { actorType: "system" });
    const store = await runStore(db.pool, s);
    caller = { runId: await store.open({ agentId: agent, kind: "task", taskId: t.id, cwd: "/x", model: "m", sessionId: "s", tokenHash: mintToken().hash }), agentId: agent };
    let n = 0;
    ship = createShip({
      work,
      items,
      repoOf: async (_t, named) => {
        const repo = named ?? "example-org/earnestio-app";
        const c = checks.get(repo);
        if (repo === "example-org/lumen-api") {
          const p = (await db.pool.query<{ access: "read" | "work" }>(`SELECT access FROM ${s}.project WHERE id = $1`, [apiProject])).rows[0]!;
          return { repo, shared: `/clones/${repo}`, defaultBranch: "main", noCi: false, access: p.access, project: { id: apiProject, name: "earnest.io API" } };
        }
        return { repo, shared: `/clones/${repo}`, defaultBranch: "main", noCi: c?.checkBy === "none", access: "ship", checkBy: c?.checkBy ?? "github", checkCmd: c?.checkCmd ?? null };
      },
      copyDir: () => "/tasks/ear-1",
      keepDir: (_t, repo) => `/keep/${repo ?? "own"}`,
      keptAt: (_t, repo) => `/kept/${repo ?? "own"}`,
      pending: async () => pending,
      setChecks: async (repo, v) => void (set.push({ repo, ...v }), checks.set(repo, v)),
      fileAt: async (_keep, _commit, path) => (path === "package.json" ? JSON.stringify({ scripts: { build: "vite build", test: 'echo "Error: no test specified" && exit 1' } }) : null),
      takeIn: async (o) => ({ ok: true, handIn: { branch: o.branch, commit: o.commit, base: "c".repeat(40), files: [{ path: "src/x.ts", added: 1, removed: 0 }], moreFiles: false, repo: o.keepDir } }),
      pushBranch: async (o) => (calls.push(`push ${o.commit.slice(0, 1)} from ${o.repo}${o.replace ? ` over ${o.replace.slice(0, 1)}` : ""}`), pushOk ? { ok: true, already: false } : { ok: false, code: "github_down" }),
      github: {
        connectionFor: async () => ({ id: "c1" }) as never,
        writeToken: async () => ({}) as never,
        openPullRequest: async (_c, pr) => (calls.push(`pr ${pr.repo}`), { url: `https://github.com/${pr.repo}/pull/${++n}`, number: n, existed: false }),
        pullRequest: async (_c, repo) => ({ state: "open", merged: false, draft: false, head: repo.endsWith("userbackend") ? API : APP, mergeCommit: null }),
        ci: async () => ({ state: ci, failing: [], pending: [], count: ci === "none" ? 0 : 1 }),
        mergePullRequest: async (_c, repo, num) => (calls.push(`merge ${repo}#${num}`), { mergeCommit: "d".repeat(40) }),
      },
      now: () => Date.now() + 3_600_000,
    });
  });
  afterEach(async () => db.drop());
  const body = (commit: string, repo?: string) => ({ branch: "ear-1/all", commit, changed: "The app.", howToCheck: "Open it.", docs: "nothing to change", ...(repo ? { repo } : {}) });
  const open = async () => (await items.list()).open;

  it("asks for the rest before the owner's ask, then one Ship merges every repo, the other first", async () => {
    pending = [{ repo: "example-org/earnestio-app", why: "its folder's HEAD aaaaaaa isn't on main or handed in" }];
    const first = await ship.handIn(caller, body(API, "example-org/earnestio-userbackend"));
    expect(first.item).toBeNull();
    expect(first.message).toMatch(/^Handed in example-org\/earnestio-userbackend\. Weemuu pushed it and opened pull request #1\. Hand in the rest too, each with hand_in and its repo: example-org\/earnestio-app \(its folder's HEAD/);
    expect((await work.get(ref)).state).toBe("doing");
    expect(await open()).toEqual([]);

    pending = [];
    const second = await ship.handIn(caller, body(APP));
    expect(second.item).toMatchObject({ kind: "ship" });
    const t = await work.get(ref);
    expect(t).toMatchObject({ state: "review", handIn: { repo: "example-org/earnestio-app", pr: { number: 2 } }, others: [{ repo: "example-org/earnestio-userbackend", pr: { number: 1 } }] });

    await ship.merge(t);
    const after = await work.get(ref);
    expect([after.others[0]?.failed ?? null, after.handIn?.failed ?? null]).toEqual([null, null]);
    expect(calls.filter((c) => c.startsWith("merge"))).toEqual(["merge example-org/earnestio-userbackend#1", "merge example-org/earnestio-app#2"]);
    expect(await work.get(ref)).toMatchObject({ state: "done", others: [] });
  });

  it("work left in a folder while the task waits at Ship goes back to Ship's holder, by the sweep or the Ship yes, never merged half", async () => {
    await ship.handIn(caller, body(API, "example-org/earnestio-userbackend"));
    expect((await work.get(ref)).state).toBe("review");
    // As EAR-1 on 9 Dec: the app's branch stayed in the task's folder.
    pending = [{ repo: "example-org/earnestio-app", why: "its folder's HEAD aaaaaaa isn't on main or handed in" }];
    expect(await ship.sweepUnhanded()).toEqual([ref]);
    const t = await work.get(ref);
    expect(t).toMatchObject({ state: "doing", step: "ship", agent: { name: "Pemi" }, turnDue: true });
    expect(stepWords(t)).toMatch(/^Ship, hand in the rest: /);
    expect(await ship.sweepUnhanded()).toEqual([]);
    // Its hand-in of the app brings the one Ship card, and the yes merges both.
    pending = [];
    expect((await ship.handIn(caller, body(APP))).item).toMatchObject({ kind: "ship" });
    await ship.merge(await work.get(ref));
    expect(calls.filter((c) => c.startsWith("merge"))).toEqual(["merge example-org/earnestio-userbackend#1", "merge example-org/earnestio-app#2"]);
  });

  it("a 'hand in the rest' turn over with work left: noted as not this task's, never asked again, and the Ship card comes once", async () => {
    await ship.handIn(caller, body(API, "example-org/earnestio-userbackend"));
    pending = [{ repo: "example-org/earnestio-app", commit: APP, why: "x" }];
    expect(await ship.sweepUnhanded()).toEqual([ref]);
    // The holder's turn: it says why, hands in nothing, and ends.
    expect(await ship.sweepLeft()).toEqual([]);
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', token_hash = NULL, ended_at = now() - interval '2 minutes' WHERE id = $1`, [caller.runId]);
    await db.pool.query(`UPDATE ${s}.task SET turn_due = false WHERE ref = $1`, [ref]);
    expect(await ship.sweepLeft()).toEqual([ref]);
    const left = (await db.pool.query(`SELECT ship_left FROM ${s}.task WHERE ref = $1`, [ref])).rows[0].ship_left;
    expect(left).toEqual([expect.objectContaining({ repo: "example-org/earnestio-app", commit: APP, why: "Pemi left it out: no words" })]);
    expect(await work.get(ref)).toMatchObject({ state: "review" });
    expect((await open()).map((i) => i.kind)).toEqual(["ship"]);
    expect(await ship.sweepLeft()).toEqual([]);
  });

  it("the Ship yes with work not handed in merges nothing and goes back to the holder", async () => {
    await ship.handIn(caller, body(API, "example-org/earnestio-userbackend"));
    pending = [{ repo: "example-org/earnestio-app", why: "x" }];
    await ship.merge(await work.get(ref));
    expect(calls.filter((c) => c.startsWith("merge"))).toEqual([]);
    expect(await work.get(ref)).toMatchObject({ state: "doing", step: "ship", turnDue: true });
  });

  it("a hand-in that isn't pushed gets why and Push again, never a Ship card; Push again brings the Ship card", async () => {
    pushOk = false;
    await ship.handIn(caller, body(APP));
    const [card] = await open();
    expect(card).toMatchObject({ kind: "question", payload: { pushFailed: true, options: ["Push again", "Leave it for now"], repos: ["example-org/earnestio-app"] } });
    expect(card!.why).toContain("example-org/earnestio-app: GitHub didn't take the push.");
    pushOk = true;
    await items.answer(card!.id, { choice: "Push again" }, "web");
    expect(await ship.onAnswer(await items.get(card!.id))).toBe(true);
    expect((await open()).map((i) => i.kind)).toEqual(["ship"]);
  });

  it("Push again reads an older hand-in from where it was kept (the task's keep repo before rc.72)", async () => {
    pushOk = false;
    await ship.handIn(caller, body(API, "example-org/earnestio-userbackend"));
    pushOk = true;
    calls.length = 0;
    await ship.pushAgain(ref);
    expect(calls.filter((c) => c.startsWith("push"))).toEqual(["push b from /kept/example-org/earnestio-userbackend"]);
  });

  it("the sweep keeps one card per task at Ship: raises a missing Ship card, leaves what the owner left, carries out a given yes", async () => {
    await ship.handIn(caller, body(APP));
    // As on 9 Dec: at Ship with no card at all.
    await db.pool.query(`UPDATE ${s}.item SET state = 'yes', answer = '{"covered": "x"}', answered_by = 'owner', answered_at = now() WHERE task_ref = $1`, [ref]);
    expect(await ship.ensureCards()).toEqual([{ ref, did: "ship card" }]);
    expect(await ship.ensureCards()).toEqual([]);
    const card = (await open()).find((i) => i.kind === "ship")!;
    expect(await ship.stateOf(await work.get(ref))).toMatchObject({ kind: "yes" });
    // The yes, answered where the merge didn't run (a restart): the sweep merges.
    await db.pool.query(`UPDATE ${s}.item SET state = 'yes', answer = '{"choice": "yes"}', answered_by = 'owner', answered_at = now() WHERE id = $1`, [card.id]);
    expect(await ship.stateOf(await work.get(ref))).toMatchObject({ kind: "shipping" });
    expect(await ship.ensureCards()).toEqual([{ ref, did: "merge" }]);
    expect(await work.get(ref)).toMatchObject({ state: "done" });
    expect(await ship.stateOf(await work.get(ref))).toEqual({ kind: "shipped", words: "Shipped: earnestio-app #1 merged" });
  });

  it("a block the owner said Leave it to isn't asked again for the same hand-in", async () => {
    pushOk = false;
    await ship.handIn(caller, body(APP));
    const [card] = await open();
    expect(card).toMatchObject({ payload: { pushFailed: true } });
    await items.answer(card!.id, { choice: "Leave it for now" }, "web");
    expect(await ship.ensureCards()).toEqual([]);
    expect(await open()).toEqual([]);
    expect(await ship.stateOf(await work.get(ref))).toMatchObject({ kind: "blocked", fix: "push_again" });
  });

  it("a project below Work: the card raises it in your answer (logged), links to it, then pushes", async () => {
    await ship.handIn(caller, body(API, "example-org/lumen-api"));
    const [card] = await open();
    expect(card).toMatchObject({ payload: { pushFailed: true, options: ["Set earnest.io API to Work and push", "Leave it for now"], level: { projectId: apiProject, option: 0, to: "work" }, link: { label: "Open earnest.io API", href: `/project.html?id=${apiProject}` } } });
    expect(calls.filter((c) => c.startsWith("push"))).toEqual([]);
    await items.answer(card!.id, { choice: "Set earnest.io API to Work and push" }, "web");
    expect((await db.pool.query(`SELECT access FROM ${s}.project WHERE id = $1`, [apiProject])).rows[0].access).toBe("work");
    expect((await db.pool.query(`SELECT summary FROM audit_event WHERE action = 'project.access' ORDER BY seq DESC LIMIT 1`)).rows[0].summary).toBe("The owner set earnest.io API to Work (was Read)");
    await ship.onAnswer(await items.get(card!.id));
    expect(calls.filter((c) => c.startsWith("push"))).toEqual(["push b from /kept/example-org/lumen-api"]);
  });

  it("a merge GitHub refuses: the card links the pull request, and Send back gives it to the team with why", async () => {
    await ship.handIn(caller, body(APP));
    const [shipCard] = await open();
    await items.answer(shipCard!.id, { choice: "yes" }, "web");
    await db.pool.query(`UPDATE ${s}.hand_in SET failed = '{"code": "not_mergeable", "reason": "GitHub says earnestio-app#1 can''t be merged.", "at": "x", "tries": 1}'`);
    expect(await ship.ensureCards()).toEqual([{ ref, did: "blocked card" }]);
    const card = (await open()).find((i) => i.payload.shipBlocked)!;
    expect(card.payload).toMatchObject({ options: ["Send back to Pemi", "Try again", "Leave it for now"], link: { label: "Open earnestio-app #1 on GitHub", href: "https://github.com/example-org/earnestio-app/pull/1" } });
    await items.answer(card.id, { choice: "Send back to Pemi" }, "web");
    await ship.onAnswer(await items.get(card.id));
    const t = await work.get(ref);
    expect(t).toMatchObject({ state: "doing", step: "build", agent: { name: "Pemi" } });
    expect(t.note).toMatch(/^Sent back: it can't ship\. GitHub says earnestio-app#1 can't be merged\. Run git fetch \.git\/weemuu-main\.bundle main:refs\/remotes\/origin\/main in your folder .*, rebase your own commits onto origin\/main/);
  });

  it("how a repo is checked is answered once for every task waiting on it", async () => {
    ci = "none";
    await ship.handIn(caller, body(APP));
    // A second task on the same repo, waiting the same way.
    const t2 = await work.create({ projectId: (await work.get(ref)).project!.id, title: "Second", agentId: caller.agentId });
    await work.setState(t2.ref, "doing", { actorType: "system" });
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', token_hash = NULL, ended_at = now() WHERE id = $1`, [caller.runId]);
    const store = await runStore(db.pool, s);
    const c2 = { runId: await store.open({ agentId: caller.agentId, kind: "task", taskId: t2.id, cwd: "/x", model: "m", sessionId: "s2", tokenHash: mintToken().hash }), agentId: caller.agentId };
    await ship.handIn(c2, body(APP));
    for (const r of [ref, t2.ref]) await ship.merge(await work.get(r));
    const asks = (await open()).filter((i) => i.payload.noCi);
    expect(asks.map((i) => i.taskRef).sort()).toEqual([ref, t2.ref].sort());
    const first = asks.find((i) => i.taskRef === ref)!;
    await items.answer(first.id, { choice: "Ship without checks" }, "web");
    await ship.onAnswer(await items.get(first.id));
    expect((await open()).filter((i) => i.payload.noCi)).toEqual([]);
    expect(calls.filter((c) => c.startsWith("merge")).length).toBe(2);
  });

  it("handed in again after a send back: the push replaces only this task's own last push", async () => {
    await ship.handIn(caller, body(APP));
    expect(calls.filter((c) => c.startsWith("push"))).toEqual(["push a from /keep/example-org/earnestio-app"]);
    // Sent back: with its holder again, at build.
    await work.setState(ref, "doing", { actorType: "owner" }, { from: ["review"], note: "Sent back." });
    await ship.handIn(caller, body("c".repeat(40)));
    expect(calls.filter((c) => c.startsWith("push"))).toEqual(["push a from /keep/example-org/earnestio-app", "push c from /keep/example-org/earnestio-app over a"]);
  });

  it("a repo with no CI asks once how it is checked; checking on this machine sets it and the merge goes on", async () => {
    ci = "none";
    await ship.handIn(caller, body(APP));
    await ship.merge(await work.get(ref));
    await ship.merge(await work.get(ref));
    const asks = (await open()).filter((i) => i.payload.noCi);
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ title: `example-org/earnestio-app has no CI, so Weemuu can't merge ${ref} yet. How should it be checked?`, payload: { options: ["Check it on this machine: npm ci && npm run build", "Ship without checks", "Leave it for now"], cmd: "npm ci && npm run build" } });
    await items.answer(asks[0]!.id, { choice: "Ship without checks" }, "web");
    await ship.onAnswer(await items.get(asks[0]!.id));
    expect(set).toEqual([{ repo: "example-org/earnestio-app", checkBy: "none", checkCmd: null }]);
    expect(calls.filter((c) => c.startsWith("merge"))).toEqual(["merge example-org/earnestio-app#1"]);
  });
});
