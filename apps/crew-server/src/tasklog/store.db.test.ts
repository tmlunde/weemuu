import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { migrate } from "../db/migrate.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { TaskLog, type NewEntry } from "./store.ts";

const entry = (n: number, sourceId: string | null = `ev${n}`): NewEntry => ({
  at: new Date(Date.UTC(2026, 10, 16, 22, 0, n)).toISOString(),
  actorType: "agent",
  actorId: "a1",
  agentId: "a1",
  runId: null,
  taskId: "i1",
  action: "issue.updated",
  targetType: "issue",
  targetId: "i1",
  summary: `event ${n}`,
  details: { n, nested: { z: 1, a: [true, null, "x"] } },
  decision: null,
  source: sourceId ? "paperclip" : "crew",
  sourceId,
});

describe.skipIf(!testDatabaseUrl)("task log in Postgres", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let pool: pg.Pool;
  let log: TaskLog;

  beforeEach(async () => {
    db = await freshSchema();
    pool = db.pool;
    log = new TaskLog(pool);
  });
  afterEach(() => db.drop());

  it("migrations run once", async () => {
    expect(await migrate(pool)).toEqual([]);
  });

  it("appends in order with an intact chain that survives the round trip", async () => {
    expect(await log.append([entry(1), entry(2), entry(3)])).toEqual({ appended: 3, skipped: 0 });
    const rows = [];
    for await (const r of log.rows()) rows.push(r);
    expect(rows.map((r) => r.seq)).toEqual([1, 2, 3]);
    expect(rows[1]?.details).toEqual(entry(2).details);
    expect(await log.verify()).toEqual({ ok: true, checked: 3 });
  });

  it("logs each Paperclip event once, however often it is offered", async () => {
    await log.append([entry(1), entry(2)]);
    expect(await log.append([entry(1), entry(2), entry(3)])).toEqual({ appended: 1, skipped: 2 });
    expect(await log.count({ source: "paperclip", sourceId: "ev2" })).toBe(1);
    expect(await log.verify()).toEqual({ ok: true, checked: 3 });
  });

  it("keeps Crew's own events without a source id", async () => {
    await log.append([entry(1, null), entry(2, null)]);
    expect(await log.count({ source: "crew" })).toBe(2);
  });

  it("refuses updates, deletes and truncation", async () => {
    await log.append([entry(1)]);
    await expect(pool.query("UPDATE audit_event SET summary = 'x'")).rejects.toThrow(/append-only/);
    await expect(pool.query("DELETE FROM audit_event")).rejects.toThrow(/append-only/);
    await expect(pool.query("TRUNCATE audit_event")).rejects.toThrow(/append-only/);
    expect(await log.count()).toBe(1);
  });

  it("detects a row changed behind its back", async () => {
    await log.append([entry(1), entry(2), entry(3)]);
    await pool.query("ALTER TABLE audit_event DISABLE TRIGGER audit_event_no_update");
    await pool.query("UPDATE audit_event SET summary = 'rewritten' WHERE seq = 2");
    await pool.query("ALTER TABLE audit_event ENABLE TRIGGER audit_event_no_update");
    expect(await log.verify()).toMatchObject({ ok: false, badSeq: 2, reason: "hash" });
  });

  it("keeps one unbroken chain under concurrent writers", async () => {
    const writers = Array.from({ length: 5 }, (_, w) =>
      Promise.all(Array.from({ length: 8 }, (_, i) => log.append([entry(w * 100 + i), entry(w * 100 + i, null)]))),
    );
    await Promise.all(writers);
    expect(await log.count()).toBe(80);
    expect(await log.verify()).toEqual({ ok: true, checked: 80 });
  });

  it("moves the worker cursor with the events, in one transaction", async () => {
    await log.append([entry(1)], { cursor: { companyId: "c1", at: entry(1).at, id: "ev1" } });
    expect(await log.getCursor("c1")).toEqual({ at: entry(1).at, id: "ev1" });
    // A failing batch rolls back both the events and the cursor.
    const bad = { ...entry(2), actorType: "robot" as never };
    await expect(log.append([entry(3), bad], { cursor: { companyId: "c1", at: entry(3).at, id: "ev3" } })).rejects.toThrow();
    expect(await log.getCursor("c1")).toEqual({ at: entry(1).at, id: "ev1" });
    expect(await log.count()).toBe(1);
  });
});
