// What a Weemuu keeps about the owner (coffee C3, lean/notes.ts): the answer checked, at most two
// notes from a chat and none from a chat where the owner said nothing, once per chat, at most 20 per
// Weemuu, a run's share (its project's and the general ones, marked used), Forget, and fading.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { checkNotes, createNotes, MAX_NOTES, promptNotes, type Notes } from "./notes.ts";

const stream = (text: string) => `${JSON.stringify({ type: "result", result: text })}\n`;

describe("notes, pure", () => {
  const ws = [{ id: "k", name: "Kooti" }, { id: "d", name: "Duuni" }];
  const ps = [{ id: "p", name: "earnest.io Weather" }];
  it("takes at most two, by a Weemuu in the chat, a known project or none", () => {
    expect(checkNotes({ notes: [{ weemuu: "Kooti", text: "Thinks clouds are earnest.io's most important layer.", project: "earnest.io Weather" }, { weemuu: "duuni", text: "Prefers one choice with a recommendation.", project: null }] }, ws, ps)).toEqual([
      { agentId: "k", text: "Thinks clouds are earnest.io's most important layer.", projectId: "p" },
      { agentId: "d", text: "Prefers one choice with a recommendation.", projectId: null },
    ]);
    expect(checkNotes({ notes: [] }, ws, ps)).toEqual([]);
  });
  it("refuses three, a stranger, an unknown project, a long line", () => {
    const n = { weemuu: "Kooti", text: "A thing.", project: null };
    expect(checkNotes({ notes: [n, n, n] }, ws, ps)).toBeNull();
    expect(checkNotes({ notes: [{ ...n, weemuu: "Bob" }] }, ws, ps)).toBeNull();
    expect(checkNotes({ notes: [{ ...n, project: "Atlantis" }] }, ws, ps)).toBeNull();
    expect(checkNotes({ notes: [{ ...n, text: "x".repeat(201) }] }, ws, ps)).toBeNull();
    expect(checkNotes("nope", ws, ps)).toBeNull();
  });
  it("a run's share fits in 1,500 characters, newest first", () => {
    expect(promptNotes(Array.from({ length: 20 }, (_, i) => `${i}${"x".repeat(150)}`)).length).toBe(9);
  });
});

describe.skipIf(!testDatabaseUrl)("notes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let notes: Notes;
  let specs: RunSpec[];
  let answer: string;
  let kooti: string;
  let project: string;
  const logs = new Map<string, string>();

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    specs = [];
    answer = JSON.stringify({ notes: [{ weemuu: "Kooti", text: "Thinks clouds are earnest.io's most important layer.", project: "earnest.io Weather" }] });
    kooti = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Kooti', 'live') RETURNING id`)).rows[0]!.id;
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name) VALUES ('earnest.io Weather') RETURNING id`)).rows[0]!.id;
    notes = createNotes({
      pool: db.pool,
      schema: s,
      model: "claude-haiku-5-5",
      runClaude: async (spec) => {
        specs.push(spec);
        const runId = `00000000-0000-4000-8000-00000000000${specs.length}`;
        logs.set(runId, answer);
        return { runId, status: "done", exitReason: "", costUsd: 0, costKnown: true, tokensIn: 1, tokensOut: 1, sessionId: null, signedOut: false } satisfies RunResult;
      },
      runs: { log: async (id, after = -1) => (after < 0 && logs.has(id) ? [{ seq: 0, chunk: stream(logs.get(id)!), at: new Date() } as never] : []) },
    });
  });
  afterEach(() => db.drop());

  async function chat(lines: [string, string][]): Promise<string> {
    const id = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title, kind) VALUES ('Coffee with Kooti', 'coffee') RETURNING id`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0)`, [id, kooti]);
    for (const [who, body] of lines) await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, agent_id, body) VALUES ($1, $2, $3, $4)`, [id, who === "owner" ? "owner" : "agent", who === "owner" ? null : kooti, body]);
    return id;
  }

  it("a chat's note step: one coffee run with no tools, the note kept with its project, once per chat", async () => {
    const id = await chat([
      ["kooti", "If earnest.io could keep only one map layer, which one?"],
      ["owner", "Clouds. People check them before every trip."],
    ]);
    expect(await notes.extract(id)).toBe(1);
    expect(specs[0]).toMatchObject({ kind: "coffee", tools: [], agent: { model: "claude-haiku-5-5" } });
    expect(specs[0]!.prompt).toContain("<<<CHAT\nKooti: If earnest.io could keep only one map layer, which one?\nOwner: Clouds.");
    expect(await notes.list(kooti)).toMatchObject([{ text: "Thinks clouds are earnest.io's most important layer.", project: { id: project, name: "earnest.io Weather" } }]);
    expect(await notes.extract(id)).toBe(0);
    expect(specs).toHaveLength(1);
  });

  it("nothing the owner said: no run, no note; a work thread: never", async () => {
    expect(await notes.extract(await chat([["kooti", "Morning."]]))).toBe(0);
    const work = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('w') RETURNING id`)).rows[0]!.id;
    expect(await notes.extract(work)).toBe(0);
    expect(specs).toEqual([]);
  });

  it("a run's share: its project's and the general ones, marked used; Forget; at most 20; a month unused, gone", async () => {
    const other = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name) VALUES ('Photon') RETURNING id`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.agent_note (agent_id, text, project_id) VALUES ($1, 'General one.', NULL), ($1, 'Weather one.', $2), ($1, 'Photon one.', $3)`, [kooti, project, other]);
    expect((await notes.forRun(kooti, project)).sort()).toEqual(["General one.", "Weather one."]);
    expect((await db.pool.query(`SELECT text FROM ${s}.agent_note WHERE used_at IS NOT NULL ORDER BY text`)).rows.map((r) => r.text)).toEqual(["General one.", "Weather one."]);
    const photon = (await notes.list(kooti)).find((n) => n.text === "Photon one.")!;
    await notes.forget(kooti, photon.id);
    expect((await notes.list(kooti)).map((n) => n.text)).not.toContain("Photon one.");
    await expect(notes.forget(kooti, photon.id)).rejects.toThrow(/not_found/);
    // At most 20 each: the 21st note pushes out the oldest unused.
    for (let i = 0; i < MAX_NOTES; i++) await db.pool.query(`INSERT INTO ${s}.agent_note (agent_id, text, created_at) VALUES ($1, $2, now() - make_interval(days => $3))`, [kooti, `Old ${i}.`, 40 - i]);
    expect(await notes.extract(await chat([["owner", "Clouds."]]))).toBe(1);
    expect((await notes.list(kooti)).length).toBe(MAX_NOTES);
    expect(await notes.fade()).toBeGreaterThan(0);
    expect((await notes.list(kooti)).every((n) => !/^Old (0|1|2|3|4|5|6|7|8|9)\.$/.test(n.text))).toBe(true);
  });
});
