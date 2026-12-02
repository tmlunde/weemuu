// Company's numbers over a seeded test schema (lean/company-numbers.ts): day one, the headline
// (asks ÷ shipped, without hand-ins, the owner's comments or the Tech Lead's answers), the six
// weeks, each guard (sent back, fix-ups after ship, after hours in the owner's zone), the trip
// rule, the one noticed card and its dismissal, a one-way team, and the owner's settings.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { CompanyError } from "./company.ts";
import { createCompanyNumbers, DAY } from "./company-numbers.ts";

const at = (iso: string) => new Date(iso);

// Wednesday 2 December 2026, 12:00 UTC.
const NOW = Date.parse("2026-12-02T12:00:00Z");
const ago = (days: number, hours = 0) => new Date(NOW - days * DAY - hours * 3_600_000);

describe.skipIf(!testDatabaseUrl)("company numbers", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let project: string;
  let n = 0;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    n = 0;
    await db.pool.query(`INSERT INTO ${s}.owner (id, name) VALUES (true, 'T')`);
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name) VALUES ('Scan') RETURNING id`)).rows[0]!.id;
  });
  afterEach(async () => {
    await db.drop();
  });

  const numbers = () => createCompanyNumbers({ pool: db.pool, schema: s, now: () => NOW, zone: () => "UTC" });
  const agent = async (name: string, role = "engineer", way: string | null = "maker") =>
    (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, way, stage) VALUES ($1, $2, $3, 'live') RETURNING id`, [role, name, way])).rows[0]!.id;
  /** A task; shipped `ended` days ago when given, else doing. Returns its ref. */
  async function task(o: { ended?: number; created?: number; agentId?: string | null; title?: string; goal?: string; state?: string }): Promise<string> {
    n += 1;
    const ref = `PHS-${n}`;
    const state = o.state ?? (o.ended !== undefined ? "done" : "doing");
    const ended = o.ended !== undefined ? ago(o.ended) : null;
    const created = ago(o.created ?? (o.ended !== undefined ? o.ended + 1 : 1));
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, goal, agent_id, state, created_at, updated_at, ended_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9)`, [ref, project, n, o.title ?? `Task ${n}`, o.goal ?? "", o.agentId ?? null, state, created, ended]);
    return ref;
  }
  async function item(o: { kind: string; created: Date; state?: string; answered?: Date; by?: "owner" | "lead" }): Promise<void> {
    const state = o.state ?? (o.answered ? "yes" : "open");
    await db.pool.query(`INSERT INTO ${s}.item (kind, title, state, created_at, answered_at, answered_by) VALUES ($1, 'x', $2, $3, $4, $5)`, [o.kind, state, o.created, o.answered ?? null, o.answered ? (o.by ?? "owner") : null]);
  }

  it("day one: not ready under 3 shipped; who shipped the first ones and who is on the next", async () => {
    const duuni = await agent("Duuni", "tech_lead", "finisher");
    const feeni = await agent("Feeni", "designer", "explorer");
    await task({ ended: 3, agentId: duuni });
    await task({ ended: 1, agentId: feeni });
    await task({ agentId: duuni });
    await task({ ended: 2, state: "dropped" });
    const o = await numbers().overview();
    expect(o.ready).toBe(false);
    expect(o.shippedEver).toBe(2);
    expect(o.firstShipped.map((p) => p?.name)).toEqual(["Duuni", "Feeni"]);
    expect(o.onIt).toMatchObject({ name: "Duuni", role: "Tech Lead" });
    expect(o.noticed).toBeNull();
    expect(o.team.map((m) => [m.name, m.way])).toEqual([["Duuni", "finisher"], ["Feeni", "explorer"]]);
  });

  it("the headline: asks of the kinds that pull the owner in, per task shipped, now and the 28 days before", async () => {
    for (const d of [1, 5, 9, 20]) await task({ ended: d });
    for (const d of [30, 40]) await task({ ended: d });
    await task({ ended: 60 });
    // Now: 6 asks count.
    for (const kind of ["question", "plan", "design_pick", "access", "change", "stuck"]) await item({ kind, created: ago(3) });
    // Not asks: the hand-in, the owner's own comment, a proposal, one the Tech Lead answered, one too old.
    await item({ kind: "ship", created: ago(2) });
    await item({ kind: "result_to_review", created: ago(2) });
    await item({ kind: "comment", created: ago(2), answered: ago(2) });
    await item({ kind: "proposal", created: ago(2) });
    await item({ kind: "question", created: ago(2), answered: ago(2), by: "lead" });
    await item({ kind: "question", created: ago(29) });
    await item({ kind: "plan", created: ago(50) });
    const o = await numbers().overview();
    expect(o.ready).toBe(true);
    expect(o.headline).toEqual({ asks: 6, shipped: 4, before: { asks: 2, shipped: 2 } });
    expect(o.week).toEqual({ shipped: 2 });
    // The 28 days ending at each of six week ends (35, 28, 21, 14, 7 and 0 days ago); the last is the headline.
    // Ships 60, 40, 30, 20, 9, 5, 1 days ago; asks 50, 29, and six 3 days ago.
    expect(o.weeks.map((w) => w.shipped)).toEqual([2, 2, 2, 3, 3, 4]);
    expect(o.weeks.map((w) => w.asks)).toEqual([1, 2, 1, 1, 1, 6]);
    expect(o.weeks[5]).toEqual({ asks: 6, shipped: 4 });
  });

  it("sent back: hand-ins answered No of those answered; 4 of 10 after 1 of 9 trips and is the one card", async () => {
    for (const d of [1, 2, 3]) await task({ ended: d });
    const answer = async (count: number, no: number, day: number) => {
      for (let i = 0; i < count; i++) await item({ kind: i % 2 ? "ship" : "result_to_review", created: ago(day + 1), state: i < no ? "no" : "yes", answered: ago(day) });
    };
    await answer(10, 4, 5);
    await answer(9, 1, 35);
    await item({ kind: "ship", created: ago(1) }); // open: not answered, not counted
    const o = await numbers().overview();
    const g = o.guards.find((x) => x.id === "sent_back")!;
    expect(g).toEqual({ id: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 }, tripped: true });
    expect(o.noticed).toEqual({ key: "sent_back:2026-11-30", kind: "guard", guard: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 }, skeptic: false });
  });

  it("fix-ups: a shipped task a later task names within 14 days, over tasks shipped in the 28 days ending 14 days ago", async () => {
    const a = await task({ ended: 20 });
    const b = await task({ ended: 25 });
    await task({ ended: 30 });
    await task({ ended: 5 }); // too recent to judge
    await task({ created: 15, title: `Fix the export after ${a}` }); // 5 days after a shipped
    await task({ created: 2, goal: `${b.toLowerCase()} broke the scan again` }); // 23 days after b: too late
    await task({ created: 15, title: `${b}0 is something else` }); // not the same ref
    const g = (await numbers().guardsAt(NOW, { start: 8, end: 17, zone: "UTC" })).find((x) => x.id === "fix_ups")!;
    expect(g.now).toEqual({ n: 1, of: 3 });
    expect(g.before).toEqual({ n: 0, of: 0 });
    expect(g.tripped).toBe(false);
  });

  it("after hours: asks answered on a weekend or outside the owner's hours, in their time zone", async () => {
    await db.pool.query(`UPDATE ${s}.owner SET time_zone = 'Europe/Oslo'`);
    const at = (iso: string) => new Date(iso);
    // Oslo is UTC+1 in November.
    await item({ kind: "question", created: at("2026-11-28T09:00:00Z"), answered: at("2026-11-28T10:00:00Z") }); // Saturday
    await item({ kind: "plan", created: at("2026-11-30T06:00:00Z"), answered: at("2026-11-30T06:30:00Z") }); // Monday 07:30 Oslo
    await item({ kind: "plan", created: at("2026-11-30T07:00:00Z"), answered: at("2026-11-30T08:00:00Z") }); // Monday 09:00 Oslo
    await item({ kind: "access", created: at("2026-11-30T15:00:00Z"), answered: at("2026-11-30T15:59:00Z") }); // 16:59 Oslo
    await item({ kind: "access", created: at("2026-11-30T15:00:00Z"), answered: at("2026-11-30T16:00:00Z") }); // 17:00 Oslo
    await item({ kind: "ship", created: at("2026-11-28T09:00:00Z"), answered: at("2026-11-28T10:00:00Z") }); // a hand-in: not an ask
    await item({ kind: "question", created: at("2026-11-28T09:00:00Z"), answered: at("2026-11-28T10:00:00Z"), by: "lead" }); // not the owner
    for (const d of [1, 2, 3]) await task({ ended: d });
    const g = (await numbers().overview()).guards.find((x) => x.id === "after_hours")!;
    expect(g.now).toEqual({ n: 3, of: 5 });
    expect(g.tripped).toBe(false); // nothing to compare with
    expect((await numbers().settings()).timeZone).toBe("Europe/Oslo");
  });

  it("one card at a time: the worst tripped guard; a dismissed card stays closed that week; a bad key is refused", async () => {
    for (const d of [1, 2, 3]) await task({ ended: d });
    for (let i = 0; i < 10; i++) await item({ kind: "ship", created: ago(6), state: i < 3 ? "no" : "yes", answered: ago(5) });
    for (let i = 0; i < 10; i++) await item({ kind: "ship", created: ago(36), state: "yes", answered: ago(35) });
    // After hours worse still: 8 of 10 on a Sunday (29 Nov) after 0 of 10 on weekdays at noon.
    for (let i = 0; i < 8; i++) await item({ kind: "question", created: new Date("2026-11-29T10:00:00Z"), answered: new Date("2026-11-29T11:00:00Z") });
    for (let i = 0; i < 2; i++) await item({ kind: "question", created: new Date("2026-11-30T10:00:00Z"), answered: new Date("2026-11-30T11:00:00Z") });
    for (let i = 0; i < 10; i++) await item({ kind: "question", created: new Date("2026-10-28T10:00:00Z"), answered: new Date("2026-10-28T12:00:00Z") });
    const c = numbers();
    const o = await c.overview();
    expect(o.guards.filter((g) => g.tripped).map((g) => g.id)).toEqual(["sent_back", "after_hours"]);
    expect(o.noticed).toMatchObject({ kind: "guard", guard: "after_hours", key: "after_hours:2026-11-30" });
    await c.dismiss({ key: "after_hours:2026-11-30" });
    expect((await c.overview()).noticed).toBeNull();
    await expect(c.dismiss({ key: "everything" })).rejects.toBeInstanceOf(CompanyError);
  });

  it("a team of one way whose ideas ran past what it shipped gets the one-way card", async () => {
    const a = await agent("Feeni", "designer", "explorer");
    await agent("Lumi", "designer", "explorer");
    for (const d of [40, 41, 42, 43]) await task({ ended: d, agentId: a });
    await task({ ended: 3, agentId: a });
    for (let i = 0; i < 6; i++) await task({ created: 4, agentId: a, state: "todo" });
    await item({ kind: "proposal", created: ago(2) });
    const o = await numbers().overview();
    expect(o.noticed).toEqual({ key: "one_way:2026-11-30", kind: "one_way", way: "explorer", size: 2, ideas: { now: 8, before: 4 }, shipped: { now: 1, before: 4 } });
  });

  it("acts: where each Weemuu acts, from its ask_agent threads, plans in steps and options per design pick; hidden under 3 tasks", async () => {
    const duuni = await agent("Duuni", "tech_lead", "finisher");
    const feeni = await agent("Feeni", "designer", "explorer");
    const kooti = await agent("Kooti", "tester", "skeptic");
    const chat = async () => (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('t') RETURNING id`)).rows[0]!.id;
    // Duuni: 4 tasks, each with a plan in steps; 2 of them asked another Weemuu.
    for (let i = 0; i < 4; i++) {
      const c = await chat();
      const ref = await task({ ended: 3 + i, agentId: duuni });
      await db.pool.query(`UPDATE ${s}.task SET chat_id = $1 WHERE ref = $2`, [c, ref]);
      const plan = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.plan (task_id, revision, summary) SELECT id, 1, 'p' FROM ${s}.task WHERE ref = $1 RETURNING id`, [ref])).rows[0]!.id;
      await db.pool.query(`INSERT INTO ${s}.step (plan_id, n, title) VALUES ($1, 1, 'a'), ($1, 2, 'b')`, [plan]);
      if (i < 2) await db.pool.query(`INSERT INTO ${s}.chat (title, parent_chat_id, peer_agent_id) VALUES ('ask', $1, $2)`, [c, kooti]);
    }
    // Feeni: 3 tasks, no plans, no asks, two design picks with 4 and 2 options.
    for (let i = 0; i < 3; i++) await task({ created: 2 + i, agentId: feeni });
    for (const n of [4, 2]) await db.pool.query(`INSERT INTO ${s}.item (kind, title, agent_id, created_at, payload) VALUES ('design_pick', 'x', $1, $2, $3)`, [feeni, ago(2), JSON.stringify({ options: Array.from({ length: n }, (_, k) => ({ id: `o${k}` })) })]);
    // Kooti: 2 tasks: too few; an old one and a dropped one don't count.
    await task({ created: 3, agentId: kooti });
    await task({ created: 4, agentId: kooti });
    await task({ ended: 40, agentId: kooti });
    await task({ ended: 2, agentId: kooti, state: "dropped" });
    const acts = await numbers().acts();
    const of = (name: string) => acts.find((a) => a.name === name)!;
    expect(of("Duuni")).toMatchObject({ tasks: 4, signals: { together: 0.5, planned: 1, options: null }, at: { x: 50, y: 90 } });
    // Feeni: options per pick 3 → 1 − 2/3 = 1/3 stable from options, 0 from plans: y = 10 + 80 × 1/6 ≈ 23.
    expect(of("Feeni")).toMatchObject({ tasks: 3, signals: { together: 0, planned: 0, options: 3 }, at: { x: 10, y: 23 } });
    expect(of("Kooti")).toMatchObject({ tasks: 2, at: null });
  });

  it("a Weemuu's number by its way: Explorer options per design pick, over four 28-day periods, ready after 3 shipped", async () => {
    const feeni = await agent("Feeni", "designer", "explorer");
    const pick = (n: number, day: number) => db.pool.query(`INSERT INTO ${s}.item (kind, title, agent_id, created_at, payload) VALUES ('design_pick', 'x', $1, $2, $3)`, [feeni, ago(day), JSON.stringify({ options: Array.from({ length: n }, (_, k) => ({ id: `o${k}` })) })]);
    await pick(4, 2);
    await pick(2, 3);
    await pick(3, 40);
    const c = numbers();
    let n = (await c.agent(feeni))!;
    expect(n).toMatchObject({ name: "Feeni", way: "explorer", measure: "options", ready: false });
    expect(n.periods).toEqual([{ value: null, n: 0, of: 0 }, { value: null, n: 0, of: 0 }, { value: 3, n: 1, of: 1 }, { value: 3, n: 2, of: 2 }]);
    for (const d of [1, 2, 3]) await task({ ended: d, agentId: feeni });
    n = (await c.agent(feeni))!;
    expect(n.ready).toBe(true);
    expect(n.more).toEqual({ shipped: 3, sentBack: { n: 0, of: 0 }, asks: 2 });
    expect(await c.agent("00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(await c.agent("nope")).toBeNull();
  });

  it("a Maker's median days from its first run to done", async () => {
    const formi = await agent("Formi", "engineer", "maker");
    for (const [startedDaysAgo, ended] of [[5, 4], [6, 3], [10, 2]] as const) {
      const ref = await task({ ended, agentId: formi });
      await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, task_id, started_at, ended_at, status) SELECT $1, 'task', id, $2, $2, 'done' FROM ${s}.task WHERE ref = $3`, [formi, ago(startedDaysAgo), ref]);
      await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, task_id, started_at, ended_at, status) SELECT $1, 'task', id, $2, $2, 'done' FROM ${s}.task WHERE ref = $3`, [formi, ago(ended + 0.5), ref]);
    }
    const n = (await numbers().agent(formi))!;
    expect(n.measure).toBe("days");
    // 1, 3 and 8 days from the first run: the median is 3.
    expect(n.periods[3]).toEqual({ value: 3, n: 3, of: 3 });
  });

  it("a Finisher's plans OK'd at the first ask, and a Skeptic's shipped tasks it checked before hand-in", async () => {
    const duuni = await agent("Duuni", "tech_lead", "finisher");
    const kooti = await agent("Kooti", "tester", "skeptic");
    for (const [i, state] of (["yes", "yes", "no", "yes"] as const).entries()) {
      const chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('t') RETURNING id`)).rows[0]!.id;
      const ref = await task({ ended: 2 + i, agentId: duuni });
      await db.pool.query(`UPDATE ${s}.task SET chat_id = $1 WHERE ref = $2`, [chat, ref]);
      const item = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.item (kind, title, state, answered_at, answered_by, created_at) VALUES ('plan', 'p', $1, $2, 'owner', $2) RETURNING id`, [state, ago(4 + i)])).rows[0]!.id;
      await db.pool.query(`INSERT INTO ${s}.plan (task_id, revision, summary, agent_id, item_id, created_at) SELECT id, 1, 'p', $1, $2, $3 FROM ${s}.task WHERE ref = $4`, [duuni, item, ago(4 + i), ref]);
      // A hand-in a day before it ended; Kooti asked on the first two tasks: before the hand-in once, after it once.
      await db.pool.query(`INSERT INTO ${s}.item (kind, title, task_ref, created_at, state, answered_at, answered_by) VALUES ('ship', 'h', $1, $2, 'yes', $3, 'owner')`, [ref, ago(3 + i), ago(2 + i)]);
      if (i === 0) await db.pool.query(`INSERT INTO ${s}.chat (title, parent_chat_id, peer_agent_id, created_at) VALUES ('ask', $1, $2, $3)`, [chat, kooti, ago(3.5)]);
      if (i === 1) await db.pool.query(`INSERT INTO ${s}.chat (title, parent_chat_id, peer_agent_id, created_at) VALUES ('ask', $1, $2, $3)`, [chat, kooti, ago(2.5)]);
    }
    const c = numbers();
    expect((await c.agent(duuni))!.periods[3]).toEqual({ value: 0.75, n: 3, of: 4 });
    const k = (await c.agent(kooti))!;
    expect(k.measure).toBe("checked");
    expect(k.periods[3]).toEqual({ value: 0.25, n: 1, of: 4 });
    // One checked and no own: not ready yet.
    expect(k.ready).toBe(false);
  });

  it("Your week: the last 7 days in the owner's zone, asks per day with those outside hours, shipped, the worst tripped guard", async () => {
    await db.pool.query(`UPDATE ${s}.owner SET time_zone = 'Europe/Oslo'`);
    // Wednesday 2 Dec 12:00 UTC: the week is Thursday 26 Nov to Wednesday 2 Dec, Oslo time.
    await item({ kind: "question", created: at("2026-11-30T09:00:00Z") }); // Monday 10:00
    await item({ kind: "plan", created: at("2026-11-30T10:00:00Z") });
    await item({ kind: "access", created: at("2026-11-29T15:00:00Z") }); // Sunday: outside
    await item({ kind: "question", created: at("2026-11-26T05:30:00Z") }); // Thursday 06:30: outside
    await item({ kind: "question", created: at("2026-11-25T22:59:00Z") }); // Wednesday 25th 23:59 Oslo: before the week
    await item({ kind: "ship", created: at("2026-11-30T09:00:00Z") }); // a hand-in: not an ask
    await task({ ended: 1, title: "Export CSV" });
    await task({ ended: 9, title: "Too old" });
    const w = await numbers().week();
    expect(w).toMatchObject({ from: "2026-11-26", to: "2026-12-02", needed: 4, outside: 2, guard: null, hours: { start: 8, end: 17 }, timeZone: "Europe/Oslo" });
    expect(w.days.map((d) => [d.date.slice(8), d.inside, d.outside])).toEqual([["26", 0, 1], ["27", 0, 0], ["28", 0, 0], ["29", 0, 1], ["30", 2, 0], ["01", 0, 0], ["02", 0, 0]]);
    expect(w.shipped).toEqual([{ ref: "PHS-1", title: "Export CSV" }]);
  });

  it("the Monday message: from 08:00 owner time, once a week, the 7 days before; not when off or not paired", async () => {
    await db.pool.query(`UPDATE ${s}.owner SET time_zone = 'Europe/Oslo'`);
    await item({ kind: "question", created: at("2026-11-29T15:00:00Z") }); // Sunday, outside hours
    await task({ ended: 8 }); // Tuesday 24 Nov
    const sent: string[] = [];
    const send = async (t: string) => (sent.push(t), true);
    const at$ = (iso: string) => createCompanyNumbers({ pool: db.pool, schema: s, now: () => Date.parse(iso), zone: () => "UTC" });
    expect(await at$("2026-11-30T06:30:00Z").weekly(send, "https://team.example.com")).toBe("not_due"); // 07:30 Oslo
    expect(await at$("2026-12-01T08:00:00Z").weekly(send, "https://team.example.com")).toBe("not_due"); // Tuesday
    expect(await at$("2026-11-30T07:05:00Z").weekly(send, "https://team.example.com")).toBe("sent"); // 08:05 Oslo
    expect(sent).toEqual(["Your week: 1 thing shipped, you were needed once.\n1 ask came outside your hours.\nhttps://team.example.com/company.html#week"]);
    expect(await at$("2026-11-30T09:00:00Z").weekly(send, "https://team.example.com")).toBe("not_due"); // once that Monday
    expect(await at$("2026-12-07T08:00:00Z").weekly(async () => false, null)).toBe("not_paired");
    await db.pool.query(`UPDATE ${s}.owner SET week_telegram = false`);
    expect(await at$("2026-12-07T08:00:00Z").weekly(send, null)).toBe("off");
    expect(sent).toHaveLength(1);
  });

  it("settings: hours and a time zone Postgres knows; the Monday message on by default", async () => {
    const c = numbers();
    expect(await c.settings()).toEqual({ hours: { start: 8, end: 17 }, timeZone: "UTC", timeZoneSaved: false, weekTelegram: true });
    expect(await c.setSettings({ hours: { start: 7, end: 15 }, timeZone: "Europe/Oslo", weekTelegram: false })).toEqual({ hours: { start: 7, end: 15 }, timeZone: "Europe/Oslo", timeZoneSaved: true, weekTelegram: false });
    for (const bad of [{ hours: { start: 17, end: 8 } }, { hours: { start: 8.5, end: 17 } }, { timeZone: "Mars/Olympus" }, { weekTelegram: "yes" }, {}]) await expect(c.setSettings(bad)).rejects.toBeInstanceOf(CompanyError);
  });
});
