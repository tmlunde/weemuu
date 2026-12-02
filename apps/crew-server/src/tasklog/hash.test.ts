import { describe, expect, it } from "vitest";
import { GENESIS, canonicalJson, hashEntry, verifyChain, type ChainedEntry } from "./hash.ts";

const entry = (seq: number, prevHash: string): Omit<ChainedEntry, "hash"> => ({
  seq,
  at: "2026-11-16T22:00:00.000Z",
  actorType: "agent",
  actorId: "a1",
  agentId: "a1",
  runId: null,
  taskId: "i1",
  action: "issue.updated",
  targetType: "issue",
  targetId: "i1",
  summary: "moved to todo",
  details: { b: 2, a: [1, { d: null, c: "x" }] },
  decision: null,
  source: "paperclip",
  sourceId: `ev${seq}`,
  prevHash,
});

/** A valid chain of n entries. */
function chain(n: number): ChainedEntry[] {
  const out: ChainedEntry[] = [];
  for (let seq = 1; seq <= n; seq++) {
    const e = entry(seq, out.at(-1)?.hash ?? GENESIS);
    out.push({ ...e, hash: hashEntry(e) });
  }
  return out;
}

describe("canonicalJson", () => {
  it("sorts keys at every level so the same data always hashes the same", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe('{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}');
  });

  it("leaves out undefined like JSON does, and keeps null", () => {
    expect(canonicalJson({ a: undefined, b: null })).toBe('{"b":null}');
  });
});

describe("hashEntry", () => {
  it("is a sha256 hex digest that depends on every field, including the previous hash", () => {
    const base = entry(1, GENESIS);
    const h = hashEntry(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEntry({ ...base })).toBe(h);
    for (const change of [{ summary: "other" }, { prevHash: "f".repeat(64) }, { seq: 2 }, { details: { b: 3 } }, { decision: "approved" }]) {
      expect(hashEntry({ ...base, ...change })).not.toBe(h);
    }
  });

  it("doesn't depend on key order inside details", () => {
    const base = entry(1, GENESIS);
    expect(hashEntry({ ...base, details: { a: 1, b: 2 } })).toBe(hashEntry({ ...base, details: { b: 2, a: 1 } }));
  });
});

describe("verifyChain", () => {
  it("accepts an empty log and a valid chain", () => {
    expect(verifyChain([])).toEqual({ ok: true, checked: 0 });
    expect(verifyChain(chain(5))).toEqual({ ok: true, checked: 5 });
  });

  it("finds an edited row", () => {
    const rows = chain(5);
    rows[2] = { ...rows[2]!, summary: "rewritten" };
    expect(verifyChain(rows)).toMatchObject({ ok: false, badSeq: 3, reason: "hash" });
  });

  it("finds a removed row", () => {
    const rows = chain(5);
    rows.splice(1, 1);
    expect(verifyChain(rows)).toMatchObject({ ok: false, badSeq: 3 });
  });

  it("finds a row whose hash was recomputed after an edit, at the next row", () => {
    const rows = chain(4);
    const edited = { ...rows[1]!, summary: "rewritten" };
    rows[1] = { ...edited, hash: hashEntry(edited) };
    expect(verifyChain(rows)).toMatchObject({ ok: false, badSeq: 3, reason: "link" });
  });
});
