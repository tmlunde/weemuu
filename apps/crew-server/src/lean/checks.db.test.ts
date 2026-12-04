// Checks on this machine (lean/checks.ts): exactly the handed-in commit, taken out of its keep repo,
// the repo's command run in a fresh folder, one at a time, the last lines kept and the start and end
// logged; refused while the agent user's self-check refuses runs; a restart's check is lost.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { ChecksError, checksOf, createChecks, tailOf } from "./checks.ts";
import { createWork } from "./work.ts";

describe("checks: the owner's setting and the record's tail", () => {
  it("checkBy is github, machine or none; machine needs one short line", () => {
    expect(checksOf({ checkBy: "github", checkCmd: "x" })).toEqual({ checkBy: "github", checkCmd: null });
    expect(checksOf({ checkBy: "machine", checkCmd: "  pnpm test  " })).toEqual({ checkBy: "machine", checkCmd: "pnpm test" });
    for (const bad of [{}, { checkBy: "ci" }, { checkBy: "machine" }, { checkBy: "machine", checkCmd: "a\nb" }, { checkBy: "machine", checkCmd: "x".repeat(501) }]) expect(() => checksOf(bad)).toThrow(ChecksError);
  });

  it("keeps the last lines", () => {
    expect(tailOf("out", "err")).toBe("out\nerr");
    expect(tailOf("x".repeat(5000), "")).toMatch(/^…x{4000}$/);
  });
});

describe.skipIf(!testDatabaseUrl)("checks on this machine (part 3)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let keep: string;
  let commit: string;
  let repoId: string;
  let ref: string;
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.org", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.org" } }).trim();
  const one = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const checks = (o: { runAs?: () => null | "refused"; timeoutMs?: number } = {}) =>
    createChecks({ pool: db.pool, schema: s, keepDir: () => keep, checkDir: (r) => join(dir, "tasks", ".checks", r.toLowerCase()), runAs: o.runAs ?? (() => null), env: () => ({ PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: dir }), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
  const checkOf = async () => (await one<{ machine_check: Record<string, unknown> | null }>(`SELECT machine_check FROM ${s}.hand_in ORDER BY created_at DESC LIMIT 1`)).machine_check;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = await mkdtemp(join(tmpdir(), "crew-checks-"));
    const work = join(dir, "work");
    execFileSync("git", ["init", "-q", "-b", "main", work]);
    await writeFile(join(work, "hello.txt"), "hello\n");
    git(work, "add", ".");
    git(work, "commit", "-q", "-m", "first");
    commit = git(work, "rev-parse", "HEAD");
    keep = join(dir, "keep.git");
    execFileSync("git", ["clone", "-q", "--bare", work, keep]);
    const duuni = (await one<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('builder', 'Duuni', 'live', 'manual') RETURNING id`)).id;
    const project = (await one<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('Photon Scan', 'PHS', 'ship') RETURNING id`)).id;
    repoId = (await one<{ id: string }>(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 0, 'photon/scan') RETURNING id`, [project])).id;
    const w = createWork({ pool: db.pool, schema: s });
    const t = await w.create({ projectId: project, title: "Fix the preview", agentId: duuni });
    ref = t.ref;
    await w.addHandIn(t, { agentId: duuni, branch: "work", commit, repo: "photon/scan", files: [], moreFiles: false, report: { changed: "c", howToCheck: "h" } });
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it("runs the command in a copy of exactly the handed-in commit, keeps the tail and logs start and end", async () => {
    const c = checks();
    const started = await c.start(ref, commit, "test -f hello.txt && test ! -e .git && echo all good");
    expect(started).toMatchObject({ commit, state: "running", command: "test -f hello.txt && test ! -e .git && echo all good" });
    await c.settled();
    expect(await checkOf()).toMatchObject({ commit, state: "passed", code: 0, tail: "all good" });
    expect((await db.pool.query(`SELECT action, summary FROM audit_event WHERE action LIKE 'check.%' ORDER BY seq`)).rows).toEqual([
      { action: "check.start", summary: `Weemuu checks ${ref} at ${commit.slice(0, 7)} on this machine: test -f hello.txt && test ! -e .git && echo all good` },
      { action: "check.end", summary: `The check of ${ref} at ${commit.slice(0, 7)} passed` },
    ]);
    // The folder is gone after.
    expect(existsSync(join(dir, "tasks", ".checks", ref.toLowerCase()))).toBe(false);
  });

  it("a failing command fails with its exit code and output; a slow one is stopped", async () => {
    const c = checks();
    await c.start(ref, commit, "echo nope >&2; exit 3");
    await c.settled();
    expect(await checkOf()).toMatchObject({ state: "failed", code: 3, tail: "nope" });
    const slow = checks({ timeoutMs: 300 });
    await slow.start(ref, commit, "sleep 5");
    await slow.settled();
    expect(await checkOf()).toMatchObject({ state: "failed", tail: expect.stringContaining("Stopped after") });
  });

  it("runs nothing while the agent user's self-check refuses runs", async () => {
    const c = checks({ runAs: () => "refused" });
    await c.start(ref, commit, "touch ran");
    await c.settled();
    expect(await checkOf()).toMatchObject({ state: "failed", code: null, tail: expect.stringContaining("refuses runs") });
  });

  it("a commit that isn't in the hand-in fails without running anything", async () => {
    const c = checks();
    await c.start(ref, "b".repeat(40), "echo ran");
    await c.settled();
    expect(await checkOf()).toMatchObject({ state: "failed", code: null, tail: expect.stringContaining("couldn't take commit bbbbbbb") });
  });

  it("a restart's running check is lost; the owner's setting is logged", async () => {
    await db.pool.query(`UPDATE ${s}.hand_in SET machine_check = $1`, [JSON.stringify({ commit, command: "x", state: "running", startedAt: "x", endedAt: null, code: null, tail: "" })]);
    expect(await checks().recover()).toBe(1);
    expect(await checkOf()).toMatchObject({ state: "lost" });
    const c = checks();
    expect(await c.setRepo(repoId, { checkBy: "machine", checkCmd: "pnpm test" })).toEqual({ id: repoId, fullName: "photon/scan", checkBy: "machine", checkCmd: "pnpm test" });
    expect(await c.forRepo("Photon/Scan")).toEqual({ checkBy: "machine", checkCmd: "pnpm test" });
    expect(await c.forRepo("other/repo")).toEqual({ checkBy: "github", checkCmd: null });
    expect((await one(`SELECT summary FROM audit_event WHERE action = 'repo.checks'`)).summary).toBe("The owner set scan to be checked with `pnpm test` on this machine");
    await expect(c.setRepo("00000000-0000-4000-8000-000000000000", { checkBy: "none" })).rejects.toMatchObject({ code: "not_found" });
  });
});
