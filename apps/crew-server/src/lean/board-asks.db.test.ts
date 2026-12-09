// A board's questions in Needs you (lean/board-asks.ts): a card per question, under the board's
// task; answered on the board, the card closes; on the card, the answer goes on the board and, once
// all are in, to the maker; a new version's questions replace the old cards.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createBoardAsks } from "./board-asks.ts";
import { createBoards } from "./boards.ts";
import { createItems } from "./items.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("a board's questions in Needs you", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let kiko: string;
  let project: string;
  const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = await mkdtemp(join(tmpdir(), "board-asks-"));
    kiko = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Kiko', 'live') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).id!;
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it("raises a card per question under the board's task; on the board or on the card, one answer; a new version replaces them", async () => {
    const items = createItems({ pool: db.pool, schema: s });
    const work = createWork({ pool: db.pool, schema: s, items });
    const said: { chat: string; text: string }[] = [];
    const asks = createBoardAsks({ pool: db.pool, schema: s, items, told: async (chat, text) => void said.push({ chat, text }) });
    const boards = createBoards({ pool: db.pool, schema: s, dataDir: dir, asks });
    const t = await work.create({ projectId: project, title: "Stand there", agentId: kiko });
    const ctx = { projectId: project, chatId: t.chatId, agentId: kiko };
    const QS = [
      { text: "How close should Stand get to the A3 sketch?", options: ["Match the sketch", "Ship it as built"] },
      { text: "Which phone first?", options: ["iPhone", "Android"] },
    ];
    const b = await boards.create({ kind: "prototype", title: "Sketch beside the build", screens: [{ title: "A3", html: "<p>A3</p>" }], asks: QS }, ctx);
    let cards = await items.ofTask(t.ref);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ kind: "question", state: "open", taskRef: t.ref, chatId: t.chatId, title: `Kiko asks on ${b.ref}: How close should Stand get to the A3 sketch?`, payload: { options: ["Match the sketch", "Ship it as built"], board: b.ref, askId: "q1", v: 1 } });

    // On the board: its card closes with that answer, the owner's.
    await boards.answer(b.ref, "q1", "Match the sketch");
    cards = await items.ofTask(t.ref);
    expect(cards.find((c) => c.payload.askId === "q1")).toMatchObject({ state: "yes", answer: { choice: "Match the sketch", onBoard: true }, answeredBy: "owner" });

    // On the card: on the board too, and once all are in, to the maker in the board's thread.
    const q2 = await items.answer(cards.find((c) => c.payload.askId === "q2")!.id, { choice: "iPhone" }, "web");
    expect(await asks.fromItem(q2, boards)).toBe(true);
    expect((await boards.get(b.ref)).answers).toEqual({ q1: "Match the sketch", q2: "iPhone" });
    expect(said).toEqual([{ chat: t.chatId, text: `@Kiko My answers on ${b.ref}: How close should Stand get to the A3 sketch? → Match the sketch; Which phone first? → iPhone` }]);

    // A new version with a question: the open cards of the old one go, its own come.
    const b2 = await boards.create({ kind: "images", title: "Blooms", files: [{ path: "a.png", bytes: Buffer.from("png") }], asks: [QS[1]!] }, ctx);
    await boards.addVersion(b2.ref, { files: [{ path: "b.png", bytes: Buffer.from("png") }], asks: [QS[0]!] } as never, ctx);
    const of2 = (await items.ofTask(t.ref)).filter((c) => c.payload.board === b2.ref);
    expect(of2.map((c) => [c.payload.v, c.state, c.answer])).toEqual([[1, "yes", { covered: `${b2.ref} v2`, superseded: true }], [2, "open", null]]);
    // The owner answered two (q1 on the board, q2 on its card); the superseded card isn't theirs.
    expect((await work.touches(t.ref)).answers).toBe(2);

    // A board that asked before its questions came to Needs you: a card at start, once.
    const quiet = createBoards({ pool: db.pool, schema: s, dataDir: dir });
    const old = await quiet.create({ kind: "images", title: "Old", files: [{ path: "c.png", bytes: Buffer.from("png") }], asks: [QS[1]!] }, ctx);
    expect(await asks.backfill(boards)).toBe(1);
    expect(await asks.backfill(boards)).toBe(0);
    expect((await items.ofTask(t.ref)).filter((c) => c.payload.board === old.ref && c.state === "open")).toHaveLength(1);

    // A card that isn't a board's is not one.
    const plain = await items.raise({ kind: "question", title: "Q?", taskRef: t.ref, payload: { options: ["a", "b"] } });
    expect(await asks.fromItem(plain, boards)).toBe(false);
  });
});
