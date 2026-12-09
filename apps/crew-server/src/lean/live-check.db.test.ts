// The live check after Ship (EAR-1 part 5): merged at the owner's Ship yes, a whole task whose OK'd
// setup names a site stays at Ship with a Tester until went_live: ok when the site answers (fetched
// by Weemuu), else what is wrong becomes a fix part. No site, no check: done as before.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createGate, stepWords } from "./gate.ts";
import { createItems } from "./items.ts";
import { createWork, WorkError } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("the live check", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let kooti: string;
  let pemi: string;
  let project: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof WorkError ? `${e.code}: ${e.message}` : String(e)));

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const add = async (role: string, name: string) => (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).id!;
    duuni = await add("tech_lead", "Duuni");
    kooti = await add("tester", "Kooti");
    pemi = await add("engineer", "Pemi");
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).id!;
  });
  afterEach(async () => db.drop());

  it("keeps a merged task with a site at Ship with its Tester, and done only once the site answers; not right is a fix part", async () => {
    let up = false;
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const gate = createGate({ pool: db.pool, schema: s, work, chats: { turn: async () => undefined }, workspace: async () => ({ cwd: "/tmp", profile: { args: [] }, repo: "x" }), siteUp: async () => (up ? { ok: true } : { ok: false, why: "it answers 404" }) });
    const merged = async (title: string, site: boolean) => {
      const t = await work.create({ projectId: project, title, agentId: duuni });
      await db.pool.query(`UPDATE ${s}.task SET state = 'review', step = 'ship', setup = $2 WHERE id = $1`, [t.id, JSON.stringify({ brief: "b", project: null, repo: null, reads: [], site: site ? { url: "https://app.earnest.io/", host: "AWS Amplify" } : null, servers: [] })]);
      return work.get(t.ref);
    };

    // No site: no live check (ship.ts goes on to done).
    expect(await gate.liveCheck(await merged("No site", false))).toBe(false);

    const t = await merged("Fresh look", true);
    expect(await gate.liveCheck(t)).toBe(true);
    let now = await work.get(t.ref);
    expect(now).toMatchObject({ state: "doing", step: "ship", agent: { id: kooti }, turnDue: true });
    expect(stepWords(now)).toMatch(/^Ship, live: Weemuu merged it .* at https:\/\/app\.earnest\.io\/, changing nothing\..* went_live/);

    // The site doesn't answer yet: not done.
    expect(await code(gate.wentLive(now, { ok: true, what: "Map and strip match A." }))).toBe("bad_state: https://app.earnest.io/ doesn't answer yet (it answers 404). Wait and look again, or went_live ok false with what is wrong.");
    expect((await work.get(t.ref)).state).toBe("doing");

    // Not right live: a fix part with the Engineer; the whole task waits for it at build.
    expect(await gate.wentLive(now, { ok: false, what: "The light strip is thin on a phone." })).toMatch(/^EAR-\d+\.1 fixes it/);
    now = await work.get(t.ref);
    expect(now).toMatchObject({ state: "doing", step: "build", agent: null });
    expect(now.parts).toEqual([expect.objectContaining({ title: "Live: The light strip is thin on a phone.", step: "build", agent: "Pemi" })]);
    expect(await code(gate.wentLive(now, { ok: true, what: "x" }))).toMatch(/^bad_state: .* isn't at its live check/);

    // Right live, and the site answers: done, with what was seen.
    const u = await merged("Second", true);
    await gate.liveCheck(u);
    up = true;
    expect(await gate.wentLive(await work.get(u.ref), { ok: true, what: "Map and strip match A on phone and desktop." })).toMatch(/is live and done/);
    expect(await work.get(u.ref)).toMatchObject({ state: "done", note: "Live at https://app.earnest.io/: Map and strip match A on phone and desktop." });
    void pemi;
  });

  it("an address that doesn't answer at all (no DNS yet) waits on a For you card, whose Done starts the tester's look", async () => {
    let answers = false;
    const items = createItems({ pool: db.pool, schema: s });
    const work = createWork({ pool: db.pool, schema: s, items });
    const gate = createGate({ pool: db.pool, schema: s, work, chats: { turn: async () => undefined }, workspace: async () => ({ cwd: "/tmp", profile: { args: [] }, repo: "x" }), raise: (o) => items.raise(o), siteUp: async () => (answers ? { ok: true } : { ok: false, why: "no answer" }) });
    const t = await work.create({ projectId: project, title: "Fresh look", agentId: duuni });
    await db.pool.query(`UPDATE ${s}.task SET state = 'review', step = 'ship', setup = $2 WHERE id = $1`, [t.id, JSON.stringify({ brief: "b", project: null, repo: null, reads: [], site: { url: "https://app.earnest.io/", host: "AWS Amplify" }, servers: [] })]);
    expect(await gate.liveCheck(await work.get(t.ref))).toBe(true);
    expect(await work.get(t.ref)).toMatchObject({ state: "doing", step: "ship", agent: { id: kooti }, turnDue: false });
    const cards = await items.list();
    const card = cards.open.find((i) => i.kind === "for_you")!;
    expect(card).toMatchObject({ title: "For you: make app.earnest.io answer, so " + t.ref + " can go live", taskRef: t.ref, payload: { live: true, check: { kind: "site_up", url: "https://app.earnest.io/" }, options: ["Done", "I can't"] } });
    expect((card.payload.steps as string[])[1]).toBe("Add the domain app.earnest.io there, and the DNS record it gives you at your domain's DNS provider.");
    // Again: still one card.
    await gate.liveCheck(await work.get(t.ref));
    expect((await items.list()).open.filter((i) => i.kind === "for_you")).toHaveLength(1);
    // Done (its site_up check passed in items.ts): the tester's turn is due.
    answers = true;
    await gate.onAnswer({ ...card, answer: { choice: "Done" } }, "yes");
    expect(await work.get(t.ref)).toMatchObject({ state: "doing", step: "ship", agent: { id: kooti }, turnDue: true });
  });
});
