// Mark done (12 Dec, EAR-28: finished, deployed and checked, its pull request in a conflict, and
// neither the owner nor the Tech Lead could close it): a whole task at Ship is done without a merge
// by Weemuu. A pull request merged on GitHub is noted as merged; one that isn't needs the owner's
// say, and the Tech Lead's finish_task asks it on one card that only the owner's answer closes.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createAccess } from "./access.ts";
import { createItems } from "./items.ts";
import { createShip } from "./ship.ts";
import { createWork } from "./work.ts";

const SHA = "a".repeat(40);

describe.skipIf(!testDatabaseUrl)("Mark done at Ship", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let ref: string;
  let lead: string;
  let caller: { runId: string; agentId: string };
  let ship: ReturnType<typeof createShip>;
  let items: ReturnType<typeof createItems>;
  let work: ReturnType<typeof createWork>;
  let mergedOnGitHub = false;
  const merges: string[] = [];

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    mergedOnGitHub = false;
    merges.length = 0;
    items = createItems({ pool: db.pool, schema: s, access: createAccess({ pool: db.pool, schema: s }) });
    work = createWork({ pool: db.pool, schema: s, items });
    const kiko = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('engineer', 'Kiko', 'live') RETURNING id`)).rows[0]!.id;
    lead = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0]!.id;
    const project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).rows[0]!.id;
    const t = await work.create({ projectId: project, title: "Moon 2: catalog-api: special moons", agentId: kiko });
    ref = t.ref;
    await work.setState(ref, "doing", { actorType: "system" });
    const store = await runStore(db.pool, s);
    caller = { runId: await store.open({ agentId: kiko, kind: "task", taskId: t.id, cwd: "/x", model: "m", sessionId: "s", tokenHash: mintToken().hash }), agentId: kiko };
    ship = createShip({
      work,
      items,
      repoOf: async () => ({ repo: "example-org/catalog-api", shared: "/clones/catalog-api", defaultBranch: "main", noCi: false, access: "ship", checkBy: "github", checkCmd: null }),
      copyDir: () => "/tasks/ear-28",
      keepDir: () => "/keep/catalog-api",
      takeIn: async (o) => ({ ok: true, handIn: { branch: o.branch, commit: o.commit, base: "c".repeat(40), files: [{ path: "src/moon.ts", added: 1, removed: 0 }], moreFiles: false, repo: o.keepDir } }),
      pushBranch: async () => ({ ok: true, already: false }),
      github: {
        connectionFor: async () => ({ id: "c1" }) as never,
        writeToken: async () => ({}) as never,
        openPullRequest: async () => ({ url: "https://github.com/example-org/catalog-api/pull/11", number: 11, existed: false }),
        pullRequest: async () => ({ state: mergedOnGitHub ? "closed" : "open", merged: mergedOnGitHub, draft: false, head: SHA, mergeCommit: mergedOnGitHub ? "d".repeat(40) : null }),
        ci: async () => ({ state: "passed", failing: [], pending: [], count: 1 }),
        mergePullRequest: async (_c, repo, n) => (merges.push(`${repo}#${n}`), { mergeCommit: "d".repeat(40) }),
      },
    });
    // Handed in and waiting at Ship with its card, as EAR-28.
    expect((await ship.handIn(caller, { branch: "ear-28", commit: SHA, changed: "Special moons.", howToCheck: "Ask it.", docs: "nothing to change" })).item).toMatchObject({ kind: "ship" });
    await db.pool.query(`UPDATE ${s}.task SET step = 'ship' WHERE ref = $1`, [ref]);
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', token_hash = NULL, ended_at = now() WHERE id = $1`, [caller.runId]);
  });
  afterEach(async () => db.drop());
  const openCards = async () => (await items.list()).open.filter((i) => i.taskRef === ref);

  it("the owner's Mark done on an unmerged pull request: says which, then done on the owner's say, the pull request left alone and its cards covered", async () => {
    const first = await ship.finish(ref, { actorType: "owner" });
    expect(first).toMatchObject({ done: false, unmerged: ["catalog-api #11"] });
    expect((await work.get(ref)).state).toBe("review");
    const second = await ship.finish(ref, { actorType: "owner" }, { unmerged: true });
    expect(second).toMatchObject({ done: true, unmerged: ["catalog-api #11"], task: { state: "done", note: "Marked done by the owner. Not merged by Weemuu: catalog-api #11." } });
    expect(merges).toEqual([]);
    expect(await openCards()).toEqual([]);
  });

  it("a pull request merged on GitHub meanwhile: noted as merged, and done at once", async () => {
    mergedOnGitHub = true;
    const got = await ship.finish(ref, { actorType: "owner" });
    expect(got).toMatchObject({ done: true, unmerged: [] });
    expect((await work.get(ref)).handIn?.mergedAt).toBeTruthy();
    expect(merges).toEqual([]);
  });

  it("only a whole task waiting at Ship: not before its hand-in, not a dropped one", async () => {
    await db.pool.query(`UPDATE ${s}.task SET step = 'verify' WHERE ref = $1`, [ref]);
    await expect(ship.finish(ref, { actorType: "owner" })).rejects.toThrow(/isn't waiting at Ship/);
    await db.pool.query(`UPDATE ${s}.task SET step = 'ship' WHERE ref = $1`, [ref]);
    await work.setState(ref, "dropped", { actorType: "owner" });
    await expect(ship.finish(ref, { actorType: "owner" })).rejects.toThrow(/dropped/);
  });

  it("the Tech Lead's finish_task: done at once when merged, logged as the lead's", async () => {
    mergedOnGitHub = true;
    const got = await ship.finishByLead(ref, { agentId: lead, name: "Duuni", why: "The owner said it is live and checked.", runId: null, chatId: null });
    expect(got).toMatchObject({ done: true });
    expect(await work.get(ref)).toMatchObject({ state: "done", note: "Marked done by Duuni: The owner said it is live and checked." });
    const log = (await db.pool.query<{ actor_type: string; actor_id: string | null }>(`SELECT actor_type, actor_id FROM audit_event WHERE action = 'task.done'`)).rows;
    expect(log).toEqual([expect.objectContaining({ actor_type: "agent", actor_id: lead })]);
  });

  it("the Tech Lead's finish_task on an unmerged pull request: one card, never done by the lead; only the owner's Mark it done closes it", async () => {
    const got = await ship.finishByLead(ref, { agentId: lead, name: "Duuni", why: "The owner asked.", runId: null, chatId: null });
    expect(got).toMatchObject({ done: false, itemId: expect.any(String) });
    expect((await work.get(ref)).state).toBe("review");
    expect((await ship.finishByLead(ref, { agentId: lead, name: "Duuni", why: "Again.", runId: null, chatId: null })).itemId).toBeUndefined();
    const card = (await openCards()).find((i) => i.payload.finishTask === ref)!;
    expect(card).toMatchObject({ kind: "question", title: `Mark ${ref} done? catalog-api #11 isn't merged`, payload: { options: ["Mark it done", "Leave it open"] } });
    // The lead answering it in the owner's place closes nothing.
    expect(await ship.onAnswer({ ...card, answer: { choice: "Mark it done" }, answeredBy: "lead" })).toBe(true);
    expect((await work.get(ref)).state).toBe("review");
    // Leave it open closes nothing either; the owner's Mark it done does.
    await ship.onAnswer({ ...card, answer: { choice: "Leave it open" }, answeredBy: "owner" });
    expect((await work.get(ref)).state).toBe("review");
    await ship.onAnswer({ ...card, answer: { choice: "Mark it done" }, answeredBy: "owner" });
    expect(await work.get(ref)).toMatchObject({ state: "done", note: "Marked done by the owner. Not merged by Weemuu: catalog-api #11." });
    expect(merges).toEqual([]);
  });
});
