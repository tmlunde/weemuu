// The keeper's review of a hand-in (lean/keeper-review.ts through lean/ship.ts handIn; docs/plans
// keepers.md §4): the keeper of the repo, or of the design system when a design file changed,
// looks first in one no-tools run of kind review. Pass: the owner's ask with "<keeper> looked".
// Send back: the task returns to its author, told in its thread; after two, the owner sees it.
// A failed, bad or slow look: the ask with "couldn't look". The author's own keep, or no keeper: no
// look. A look a restart left hanging is swept to the owner. The Ship ask stays the only gate.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createKeeperReview, readVerdict, reviewPrompt, sentBackText, SWEEP_AFTER_MS, touchesDesign } from "./keeper-review.ts";
import { createKeeps } from "./keeps.ts";
import { createShip } from "./ship.ts";
import { createWork } from "./work.ts";

const COMMIT = "a".repeat(40);
const pass = (line: string) => JSON.stringify({ verdict: "pass", line });
const back = (line: string) => JSON.stringify({ verdict: "send_back", line });

describe("the keeper's words", () => {
  it("hands the keeper the task, the report and the files, and reads a strict verdict", () => {
    const p = reviewPrompt({ ref: "PHS-4", title: "Last seen" }, "Feeni", ["the Weemuu design system"], {
      report: { changed: "Adds a last-seen line.", howToCheck: "Open a site.", docs: "tokens.ts gains --last-seen" },
      files: [{ path: "packages/ui/src/tokens.ts", added: 3, removed: 1 }, { path: "src/site.ts", added: null, removed: null }],
      moreFiles: false,
    });
    expect(p).toContain("Feeni handed in PHS-4: Last seen");
    expect(p).toContain("It touches what you keep: the Weemuu design system.");
    expect(p).toContain("- packages/ui/src/tokens.ts +3 -1 (design system)\n- src/site.ts\n");
    expect(readVerdict(pass("Tokens stay in tokens.ts. Good."))).toEqual({ verdict: "pass", line: "Tokens stay in tokens.ts. Good." });
    expect(readVerdict("```json\n" + back("Docs not updated.") + "\n```")).toEqual({ verdict: "send_back", line: "Docs not updated." });
    for (const bad of [null, "", "yes", JSON.stringify({ verdict: "maybe", line: "x" }), JSON.stringify({ verdict: "pass", line: " " })]) expect(readVerdict(bad)).toBeNull();
    expect(readVerdict(pass("x".repeat(400)))!.line).toHaveLength(300);
  });
  it("knows a design system's file: one its library was read from, a token or theme file, a design file", () => {
    expect(touchesDesign(["src/app.css"], new Set(["src/app.css"]))).toBe(true);
    expect(touchesDesign(["packages/ui/src/tokens.ts"], new Set())).toBe(true);
    expect(touchesDesign(["design-tokens.json"], new Set())).toBe(true);
    expect(touchesDesign(["designs/home.fig"], new Set())).toBe(true);
    expect(touchesDesign(["apps/crew-server/src/lean/work.ts", "src/app.css"], new Set())).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl)("the keeper's review of a hand-in", { timeout: 20_000 }, () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let feeni: string;
  let duuni: string;
  let nuvi: string;
  let project: string;
  let answers: Map<string, string | "hang" | "fail">;
  let runs: RunSpec[];
  let turns: { chatId: string; agentId: string; text: string }[];
  let files: { path: string; added: number; removed: number }[];
  let clock: number;
  /** While set, a look waits for it (to see the hand-in mid-look). */
  let hold: Promise<void> | null;
  let review: ReturnType<typeof createKeeperReview>;
  let ship: ReturnType<typeof createShip>;
  let work: ReturnType<typeof createWork>;
  let keeps: ReturnType<typeof createKeeps>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const agent = async (name: string, role: string) => (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, mode, personality) VALUES ($1, $2, 'live', 'manual', $3) RETURNING id`, [role, name, `You are ${name}.`])).rows[0].id as string;
    feeni = await agent("Feeni", "builder");
    duuni = await agent("Duuni", "tech_lead");
    nuvi = await agent("Nuvi", "designer");
    const brand = (await db.pool.query(`INSERT INTO ${s}.brand (name, builtin) VALUES ('Weemuu', 'weemuu') RETURNING id`)).rows[0].id;
    project = (await db.pool.query(`INSERT INTO ${s}.project (brand_id, name, key, access) VALUES ($1, 'Weemuu app', 'WEE', 'ship') RETURNING id`, [brand])).rows[0].id;
    await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 0, 'ada/weemuu')`, [project]);
    keeps = createKeeps({ pool: db.pool, schema: s });
    answers = new Map();
    runs = [];
    turns = [];
    files = [{ path: "apps/crew-server/src/lean/work.ts", added: 12, removed: 3 }];
    clock = Date.parse("2026-12-02T10:00:00Z");
    hold = null;
    const items = createItems({ pool: db.pool, schema: s });
    work = createWork({ pool: db.pool, schema: s, items });
    const logs = new Map<string, string>();
    review = createKeeperReview({
      pool: db.pool,
      schema: s,
      keeps,
      work,
      company: null,
      model: "fake",
      timeoutMs: 200,
      turnWaitMs: 2_000,
      now: () => clock,
      runClaude: async (spec): Promise<RunResult> => {
        runs.push(spec);
        await hold;
        const a = answers.get(spec.agent.id) ?? pass("Fine.");
        if (a === "hang") return new Promise(() => undefined);
        const runId = (await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, status, ended_at) VALUES ($1, $2, $3, now()) RETURNING id`, [spec.agent.id, spec.kind, a === "fail" ? "failed" : "done"])).rows[0].id as string;
        logs.set(runId, JSON.stringify({ type: "result", result: a }) + "\n");
        return { status: a === "fail" ? "failed" : "done", runId } as RunResult;
      },
      runs: { log: async (id: string, after = -1) => (after < 0 && logs.get(id) ? [{ seq: 0, ts: "", stream: "stdout" as const, chunk: logs.get(id)! }] : []) },
      turn: async (chatId, agentId, text) => void turns.push({ chatId, agentId, text }),
    });
    ship = createShip({
      work,
      items,
      repoOf: async () => ({ repo: "ada/weemuu", shared: "/nowhere", defaultBranch: "main", noCi: false }),
      copyDir: () => "/nowhere",
      keepDir: () => "/nowhere",
      github: {
        connectionFor: async () => ({ id: "c1" }) as never,
        writeToken: async () => ({}) as never,
        openPullRequest: async () => ({ url: "https://github.com/ada/weemuu/pull/7", number: 7, existed: false }),
        pullRequest: async () => Promise.reject(new Error("not here")),
        ci: async () => Promise.reject(new Error("not here")),
        mergePullRequest: async () => Promise.reject(new Error("not here")),
      },
      pushBranch: async () => ({ ok: true, already: false }),
      keeperReview: review,
      now: () => clock,
      takeIn: async (o) => ({ ok: true, handIn: { branch: o.branch, commit: o.commit, base: "c".repeat(40), files, moreFiles: false, repo: "/nowhere" } }),
    });
  });
  afterEach(async () => {
    await review.settled();
    await db.drop();
  });

  /** Feeni's task at doing, with a running run; then her hand_in. */
  const task = async (author = feeni) => {
    const t = await work.create({ projectId: project, title: "Last seen on the site page", goal: "Show it.", agentId: author });
    await work.setState(t.ref, "doing", { actorType: "owner" });
    return t.ref;
  };
  const handIn = async (ref: string, author = feeni) => {
    const t = await work.get(ref);
    const runId = (await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, status, task_id) VALUES ($1, 'task', 'running', $2) RETURNING id`, [author, t.id])).rows[0].id as string;
    const got = await ship.handIn({ runId, agentId: author }, { branch: "work", commit: COMMIT, changed: "The site page shows when each post last sent.", howToCheck: "Open a site.", docs: "nothing to change" });
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', ended_at = now() WHERE id = $1`, [runId]);
    return got;
  };
  const asks = async () => (await db.pool.query(`SELECT kind, state, payload->'keepers' AS keepers FROM ${s}.item WHERE task_ref IS NOT NULL ORDER BY created_at`)).rows;
  const entries = async (ref: string) => (await db.pool.query(`SELECT h.keeper_review FROM ${s}.hand_in h JOIN ${s}.task t ON t.id = h.task_id WHERE t.ref = $1 ORDER BY h.created_at DESC LIMIT 1`, [ref])).rows[0].keeper_review;

  it("no keeper: the owner's Ship ask at once, no look", async () => {
    const got = await handIn(await task());
    expect(got.item?.kind).toBe("ship");
    expect(got.message).toBe("Handed in. Weemuu pushed it to weemuu/feeni/wee-1 and opened pull request #7. The owner reviews it now: end your turn.");
    expect(runs).toEqual([]);
  });

  it("pass: the codebase's keeper looks first, in a no-tools review run; then the Ship ask says 'Duuni looked'", async () => {
    await keeps.setRepo((await db.pool.query(`SELECT id FROM ${s}.repo`)).rows[0].id, duuni);
    answers.set(duuni, pass("Follows the lean/ conventions; docs untouched is right."));
    const ref = await task();
    let release = () => undefined as void;
    hold = new Promise((r) => (release = r));
    const got = await handIn(ref);
    expect(got.item).toBeNull();
    expect(got.message).toBe("Handed in. Weemuu pushed it to weemuu/feeni/wee-1 and opened pull request #7. Duuni keeps the weemuu codebase and looks first, then the owner. End your turn.");
    expect(await asks()).toEqual([]);
    expect((await entries(ref))[0]).toMatchObject({ name: "Duuni", state: "looking" });
    release();
    await review.settled();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "review", agent: { id: duuni }, tools: [], profile: { args: ["--tools", "", "--setting-sources", ""] } });
    expect(runs[0]!.prompt).toContain("It touches what you keep: the weemuu codebase.");
    expect(runs[0]!.system).toContain("You are reviewing a teammate's hand-in as the keeper");
    expect(await asks()).toEqual([{ kind: "ship", state: "open", keepers: [{ name: "Duuni", state: "pass", line: "Follows the lean/ conventions; docs untouched is right." }] }]);
    expect((await work.get(ref)).state).toBe("review");
  });

  it("send back: the task returns to its author with the note, told in its thread; no ask for the owner", async () => {
    await keeps.setRepo((await db.pool.query(`SELECT id FROM ${s}.repo`)).rows[0].id, duuni);
    answers.set(duuni, back("work.ts grew a second state list; use NEXT."));
    const ref = await task();
    await handIn(ref);
    await review.settled();
    expect(await asks()).toEqual([]);
    const t = await work.get(ref);
    expect(t.state).toBe("doing");
    expect(turns).toEqual([{ chatId: t.chatId, agentId: feeni, text: 'Duuni keeps the weemuu codebase and sent your hand-in back: "work.ts grew a second state list; use NEXT." Work on what they said, commit, and hand in again.' }]);
    expect((await entries(ref))[0]).toMatchObject({ state: "send_back", line: "work.ts grew a second state list; use NEXT." });
  });

  it("never a loop: after two send backs, the third goes to the owner as 'would send it back'", async () => {
    await keeps.setRepo((await db.pool.query(`SELECT id FROM ${s}.repo`)).rows[0].id, duuni);
    answers.set(duuni, back("Still a second list."));
    const ref = await task();
    for (let i = 0; i < 3; i++) {
      await handIn(ref);
      await review.settled();
    }
    expect(turns).toHaveLength(2);
    expect((await work.get(ref)).state).toBe("review");
    expect(await asks()).toEqual([{ kind: "ship", state: "open", keepers: [{ name: "Duuni", state: "send_back", line: "Still a second list." }] }]);
    expect((await entries(ref))[0]).toMatchObject({ over: true });
  });

  it("a run that takes too long, fails or answers badly: the owner's ask says 'couldn't look'", async () => {
    await keeps.setRepo((await db.pool.query(`SELECT id FROM ${s}.repo`)).rows[0].id, duuni);
    for (const a of ["hang", "fail", "Looks good to me!"]) {
      answers.set(duuni, a);
      await db.pool.query(`DELETE FROM ${s}.item`);
      const ref = await task();
      await handIn(ref);
      await review.settled();
      expect(await asks(), a).toEqual([{ kind: "ship", state: "open", keepers: [{ name: "Duuni", state: "couldnt", line: null }] }]);
    }
  });

  it("the author keeps it: no look; another keeps the design system and a design file changed: that keeper looks; both keepers side by side", async () => {
    const repo = (await db.pool.query(`SELECT id FROM ${s}.repo`)).rows[0].id;
    await keeps.setRepo(repo, feeni);
    let got = await handIn(await task());
    expect(got.item?.kind).toBe("ship");
    expect(runs).toEqual([]);
    // A design file, and Nuvi keeps the Weemuu design system: Nuvi looks; Feeni's own codebase doesn't.
    await keeps.setBrand("weemuu", nuvi);
    files = [{ path: "packages/ui/src/tokens.ts", added: 2, removed: 0 }];
    answers.set(nuvi, pass("New token sits with the others."));
    got = await handIn(await task());
    expect(got.message).toMatch(/ #7\. Nuvi keeps the Weemuu design system and looks first, then the owner\. End your turn\.$/);
    await review.settled();
    expect(runs.map((r) => r.agent.id)).toEqual([nuvi]);
    // Duuni keeps the codebase, Nuvi the design system, Feeni hands in: both look.
    await keeps.setRepo(repo, duuni);
    answers.set(duuni, pass("Fine by the codebase."));
    await db.pool.query(`DELETE FROM ${s}.item`);
    got = await handIn(await task());
    expect(got.message).toMatch(/ #7\. Nuvi keeps the Weemuu design system; Duuni keeps the weemuu codebase and look first, then the owner\. End your turn\.$/);
    await review.settled();
    expect(await asks()).toEqual([{ kind: "ship", state: "open", keepers: [{ name: "Nuvi", state: "pass", line: "New token sits with the others." }, { name: "Duuni", state: "pass", line: "Fine by the codebase." }] }]);
  });

  it("a look a restart left hanging is swept to the owner as 'couldn't look', once", async () => {
    await keeps.setRepo((await db.pool.query(`SELECT id FROM ${s}.repo`)).rows[0].id, duuni);
    const ref = await task();
    const t = await work.get(ref);
    // As if the server stopped mid-look: the entry is there, no run will finish it.
    await db.pool.query(`INSERT INTO ${s}.hand_in (task_id, agent_id, branch, commit, repo, files, report, keeper_review, pushed_branch, pr_number, pr_url) VALUES ($1, $2, 'work', $3, 'ada/weemuu', '[]', '{"changed":"x","howToCheck":"y"}', $4, 'weemuu/feeni/x', 7, 'https://github.com/ada/weemuu/pull/7')`, [
      t.id,
      feeni,
      COMMIT,
      JSON.stringify([{ keeperId: duuni, name: "Duuni", what: ["the weemuu codebase"], state: "looking", line: null, runId: "00000000-0000-4000-8000-000000000000", at: new Date(clock).toISOString(), doneAt: null }]),
    ]);
    await work.setState(ref, "review", { actorType: "agent", agentId: feeni });
    expect(await ship.sweepReviews()).toBe(0);
    clock += SWEEP_AFTER_MS + 1000;
    expect(await ship.sweepReviews()).toBe(1);
    expect(await ship.sweepReviews()).toBe(0);
    expect(await asks()).toEqual([{ kind: "ship", state: "open", keepers: [{ name: "Duuni", state: "couldnt", line: null }] }]);
  });

  it("says each keeper's note when two send back", () => {
    const e = (name: string, what: string, line: string) => ({ keeperId: name, name, what: [what], state: "send_back" as const, line, runId: "r", at: "", doneAt: null });
    expect(sentBackText([e("Nuvi", "the Weemuu design system", "Use the token."), e("Duuni", "the weemuu codebase", "Add a test.")])).toBe(
      'Nuvi keeps the Weemuu design system and sent your hand-in back: "Use the token." Duuni keeps the weemuu codebase and sent your hand-in back: "Add a test." Work on what they said, commit, and hand in again.',
    );
  });
});
