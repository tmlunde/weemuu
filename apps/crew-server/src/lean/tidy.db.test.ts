// Tidy (tidy.ts): what goes when, and above all what stays.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { runKeyOf, runTmpPath } from "../hire/runconfig.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { AGENT_TMP_SCRIPT, createTidy, rebuildables, TIDY } from "./tidy.ts";
import { createWork } from "./work.ts";

const DAY = 24 * 3_600_000;
const NOW = Date.parse("2026-12-15T12:00:00Z");
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" }).toString().trim();
const ago = (ms: number) => new Date(NOW - ms);

describe("rebuildables", () => {
  it("finds node_modules and the like, not inside .git, and not below one it found", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tidy-walk-"));
    await mkdir(join(dir, "node_modules", "x", "node_modules"), { recursive: true });
    await mkdir(join(dir, "apps", "web", ".venv"), { recursive: true });
    await mkdir(join(dir, ".git", "node_modules"), { recursive: true });
    await mkdir(join(dir, "src", "dist"), { recursive: true });
    expect((await rebuildables(dir)).map((p) => p.slice(dir.length + 1)).sort()).toEqual(["apps/web/.venv", "node_modules"]);
    await rm(dir, { recursive: true, force: true });
  });
});

describe.skipIf(!testDatabaseUrl)("tidy", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let tmp: string;
  let origin: string;
  let agent: string;
  let project: string;
  let work: ReturnType<typeof createWork>;
  let space: { free: number; total: number };
  let asAgent: string[];
  let agentTmp: number;
  const tidy = (agentUser: string | null = null) =>
    createTidy({
      pool: db.pool,
      schema: s,
      dataDir: dir,
      agentUser,
      tmpRoot: tmp,
      now: () => NOW,
      space: async () => space,
      // The agent user, who made the files: may open its own folders to remove them.
      removeAsAgent: async (_u, p) => (asAgent.push(p), execFileSync("chmod", ["-R", "u+rwx", p]), await rm(p, { recursive: true, force: true }), true),
      tmpAsAgent: async () => void agentTmp++,
    });

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = await realpath(await mkdtemp(join(tmpdir(), "tidy-data-")));
    tmp = await realpath(await mkdtemp(join(tmpdir(), "tidy-tmp-")));
    origin = join(dir, "origin.git");
    git(dir, "init", "--quiet", "--bare", origin);
    const seed = join(dir, "seed");
    git(dir, "clone", "--quiet", origin, seed);
    await writeFile(join(seed, "README.md"), "hi\n");
    await writeFile(join(seed, ".gitignore"), "node_modules\n");
    git(seed, "add", ".");
    git(seed, "commit", "--quiet", "-m", "first");
    git(seed, "push", "--quiet", "origin", "HEAD:main");
    await rm(seed, { recursive: true, force: true });
    agent = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('builder', 'Kiko', 'live', 'manual') RETURNING id`)).rows[0].id;
    project = (await db.pool.query(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'read') RETURNING id`)).rows[0].id;
    work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    space = { free: 50 * 2 ** 30, total: 100 * 2 ** 30 };
    asAgent = [];
    agentTmp = 0;
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
    await rm(tmp, { recursive: true, force: true });
  });

  /** A task with its copy (a clone of origin, pushed) and node_modules in it, ended `endedMs` ago. */
  async function task(endedMs: number | null, o: { state?: "done" | "dropped" } = {}) {
    const t = await work.create({ projectId: project, title: "Sun through fog", agentId: agent }, { actorType: "owner" });
    const copy = join(dir, "tasks", t.ref.toLowerCase());
    await mkdir(join(dir, "tasks"), { recursive: true });
    git(dir, "clone", "--quiet", origin, copy);
    git(copy, "checkout", "--quiet", "-b", `plan/${t.ref}`);
    await writeFile(join(copy, "a.js"), "x\n");
    git(copy, "add", ".");
    git(copy, "commit", "--quiet", "-m", "work");
    git(copy, "push", "--quiet", "origin", `plan/${t.ref}`);
    await mkdir(join(copy, "node_modules", "maplibre-gl"), { recursive: true });
    await writeFile(join(copy, "node_modules", "maplibre-gl", "index.js"), "x");
    if (endedMs !== null) await db.pool.query(`UPDATE ${s}.task SET state = $2, ended_at = $3 WHERE id = $1`, [t.id, o.state ?? "done", ago(endedMs)]);
    return { t, copy };
  }

  it("leaves an ended task's copy alone for a day, then takes its node_modules and keeps the work", async () => {
    const young = await task(DAY / 2);
    const old = await task(2 * DAY);
    const r = await tidy().run();
    expect(existsSync(join(young.copy, "node_modules"))).toBe(true);
    expect(existsSync(join(old.copy, "node_modules"))).toBe(false);
    expect(existsSync(join(old.copy, "a.js"))).toBe(true);
    expect(r!.removed).toEqual([`tasks/${old.t.ref.toLowerCase()}/node_modules`]);
  });

  it("never touches an open task, one with an open part, or one with a repo left to ship", async () => {
    const open = await task(null);
    await db.pool.query(`UPDATE ${s}.task SET updated_at = $2 WHERE id = $1`, [open.t.id, ago(60 * DAY)]);
    const withPart = await task(30 * DAY);
    await work.createPart(withPart.t.ref, { title: "Fix", story: "As a photographer…", tests: ["It opens"], step: "build" }, { actorType: "owner" }).catch(async () => {
      // A part of an ended task: made as the gate makes a fix part, straight in the table.
      await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, parent_id, part_n) SELECT ref || '.1', project_id, n + 100, 'Fix', agent_id, id, 1 FROM ${s}.task WHERE id = $1`, [withPart.t.id]);
    });
    const left = await task(30 * DAY);
    await db.pool.query(`UPDATE ${s}.task SET ship_left = '["acme/x"]' WHERE id = $1`, [left.t.id]);
    const r = await tidy().run();
    expect(r!.removed).toEqual([]);
    for (const c of [open, withPart, left]) expect(existsSync(join(c.copy, "node_modules"))).toBe(true);
  });

  it("removes a copy whole 14 days after, when all of it is on GitHub, its -repos too; its other folders keep their files", async () => {
    const { t, copy } = await task(15 * DAY);
    const repos = `${copy}-repos`;
    git(dir, "clone", "--quiet", origin, join(repos, "acme__api"));
    await mkdir(join(`${copy}-shots`), { recursive: true });
    await writeFile(join(`${copy}-shots`, "phone.png"), "png");
    const r = await tidy().run();
    expect(existsSync(copy)).toBe(false);
    expect(existsSync(repos)).toBe(false);
    expect(existsSync(join(`${copy}-shots`, "phone.png"))).toBe(true);
    expect(r!.kept).toEqual([]);
    expect(r!.removed).toContain(`tasks/${t.ref.toLowerCase()}`);
  });

  it("keeps a copy with uncommitted work, an untracked file, or a commit only here, and says why", async () => {
    const dirty = await task(15 * DAY);
    await writeFile(join(dirty.copy, "a.js"), "changed\n");
    const untracked = await task(15 * DAY);
    await writeFile(join(untracked.copy, "notes.md"), "mine\n");
    const ahead = await task(15 * DAY);
    await writeFile(join(ahead.copy, "b.js"), "b\n");
    git(ahead.copy, "add", ".");
    git(ahead.copy, "commit", "--quiet", "-m", "not pushed");
    const r = await tidy().run();
    for (const c of [dirty, untracked, ahead]) {
      expect(existsSync(join(c.copy, "a.js"))).toBe(true);
      expect(existsSync(join(c.copy, "node_modules"))).toBe(false);
    }
    const why = Object.fromEntries(r!.kept.map((k) => [k.path, k.why]));
    expect(why[`tasks/${dirty.t.ref.toLowerCase()}`]).toMatch(/uncommitted changes/);
    expect(why[`tasks/${untracked.t.ref.toLowerCase()}`]).toMatch(/uncommitted changes/);
    expect(why[`tasks/${ahead.t.ref.toLowerCase()}`]).toMatch(/commit [0-9a-f]{8} is only here/);
  });

  it("counts a commit in the task's kept hand-in as saved", async () => {
    const { t, copy } = await task(15 * DAY);
    await writeFile(join(copy, "b.js"), "b\n");
    git(copy, "add", ".");
    git(copy, "commit", "--quiet", "-m", "handed in, not pushed");
    const keep = join(dir, "handover", t.ref);
    git(dir, "init", "--quiet", "--bare", keep);
    git(copy, "push", "--quiet", keep, "HEAD:refs/heads/hand-in");
    const r = await tidy().run();
    expect(existsSync(copy)).toBe(false);
    expect(r!.kept).toEqual([]);
  });

  it("removes what Weemuu may not as the agent user", async () => {
    const { copy } = await task(4 * DAY);
    const locked = join(copy, "node_modules", "maplibre-gl");
    await chmod(locked, 0o500);
    await writeFile(join(copy, "node_modules", "x.js"), "x").catch(() => undefined);
    await chmod(join(copy, "node_modules"), 0o500);
    await tidy("weemuu-agent").run();
    expect(existsSync(join(copy, "node_modules"))).toBe(false);
    expect(asAgent).toEqual([join(copy, "node_modules")]);
  });

  it("starts after an hour when the disk is low, but never removes a copy whole sooner", async () => {
    space = { free: 2 * 2 ** 30, total: 100 * 2 ** 30 };
    const { copy } = await task(2 * 3_600_000);
    const r = await tidy().run();
    expect(r!.low).toBe(true);
    expect(existsSync(join(copy, "node_modules"))).toBe(false);
    expect(existsSync(join(copy, "a.js"))).toBe(true);
  });

  describe("threads' folders", () => {
    async function thread(lastMs: number) {
      const id = (await db.pool.query(`INSERT INTO ${s}.chat (title, last_activity_at) VALUES ('t', $1) RETURNING id`, [ago(lastMs)])).rows[0].id as string;
      const folder = join(dir, "tasks", "_chats", id);
      await mkdir(folder, { recursive: true });
      git(dir, "clone", "--quiet", origin, join(folder, "acme__app"));
      await mkdir(join(folder, "acme__app", "node_modules"), { recursive: true });
      await writeFile(join(folder, "plan.md"), "the agent's own notes\n");
      return { id, folder };
    }

    it("take node_modules after an idle day; after 14 a saved repo copy goes and the thread's own files stay", async () => {
      const recent = await thread(DAY / 2);
      const idle = await thread(2 * DAY);
      const long = await thread(20 * DAY);
      const dirty = await thread(20 * DAY);
      await writeFile(join(dirty.folder, "acme__app", "README.md"), "changed\n");
      const r = await tidy().run();
      expect(existsSync(join(recent.folder, "acme__app", "node_modules"))).toBe(true);
      expect(existsSync(join(idle.folder, "acme__app", "node_modules"))).toBe(false);
      expect(existsSync(join(idle.folder, "acme__app", "README.md"))).toBe(true);
      expect(existsSync(join(long.folder, "acme__app"))).toBe(false);
      expect(existsSync(join(long.folder, "plan.md"))).toBe(true);
      expect(existsSync(join(dirty.folder, "acme__app", "README.md"))).toBe(true);
      expect(r!.kept.map((k) => k.path)).toEqual([`tasks/_chats/${dirty.id}/acme__app`]);
    });

    it("never touch a thread whose run is on", async () => {
      const busy = await thread(20 * DAY);
      await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, chat_id) VALUES ($1, 'chat', $2)`, [agent, busy.id]);
      await tidy().run();
      expect(existsSync(join(busy.folder, "acme__app", "node_modules"))).toBe(true);
    });

    it("go whole for a thread that is gone, once its folder is old and all saved", async () => {
      const gone = await thread(20 * DAY);
      await db.pool.query(`DELETE FROM ${s}.chat WHERE id = $1`, [gone.id]);
      await utimes(gone.folder, ago(20 * DAY), ago(20 * DAY));
      await tidy().run();
      expect(existsSync(gone.folder)).toBe(false);
    });
  });

  describe("/tmp", () => {
    const old = async (p: string, ms: number) => {
      await mkdir(p, { recursive: true });
      await writeFile(join(p, "f"), "x");
      await utimes(join(p, "f"), ago(ms), ago(ms));
      await utimes(p, ago(ms), ago(ms));
    };

    it("removes Weemuu's own old temp folders, not a running run's, not young ones, not others'", async () => {
      const t = await work.create({ projectId: project, title: "Busy", agentId: agent }, { actorType: "owner" });
      await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, task_id, sandboxed) VALUES ($1, 'task', $2, true)`, [agent, t.id]);
      const busy = runTmpPath(dir, `${agent}-${runKeyOf("task", t.id)}`, tmp);
      await old(busy, 5 * DAY);
      await old(join(tmp, "crew-0123456789"), 5 * DAY);
      await old(join(tmp, "weemuu-chat-AbC123"), 5 * DAY);
      await old(join(tmp, "crew-aaaaaaaaaa"), DAY);
      await old(join(tmp, "someone-elses"), 5 * DAY);
      await tidy("weemuu-agent").run();
      expect(existsSync(busy)).toBe(true);
      expect(existsSync(join(tmp, "crew-0123456789"))).toBe(false);
      expect(existsSync(join(tmp, "weemuu-chat-AbC123"))).toBe(false);
      expect(existsSync(join(tmp, "crew-aaaaaaaaaa"))).toBe(true);
      expect(existsSync(join(tmp, "someone-elses"))).toBe(true);
      // Its run is sandboxed: the agent user's own leftovers may go.
      expect(agentTmp).toBe(1);
    });

    it("sweeps the agent user's /tmp while one of its runs is on, not with no agent user", async () => {
      await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, sandboxed) VALUES ($1, 'describe', false)`, [agent]);
      await tidy("weemuu-agent").run();
      expect(agentTmp).toBe(1);
      await tidy(null).run();
      expect(agentTmp).toBe(1);
    });

    it("the agent user's sweep takes only what nothing changed in, inside either", async () => {
      // find's clock is the real one, not NOW.
      const me = execFileSync("id", ["-un"]).toString().trim();
      const aged = async (p: string, ms: number) => {
        const when = new Date(Date.now() - ms);
        await mkdir(p, { recursive: true });
        await writeFile(join(p, "f"), "x");
        await utimes(join(p, "f"), when, when);
        await utimes(p, when, when);
      };
      await aged(join(tmp, "venv-old"), 5 * DAY);
      await aged(join(tmp, "build-in-use"), 5 * DAY);
      await mkdir(join(tmp, "build-in-use", "out"), { recursive: true });
      await writeFile(join(tmp, "build-in-use", "out", "new.js"), "x");
      await utimes(join(tmp, "build-in-use"), new Date(Date.now() - 5 * DAY), new Date(Date.now() - 5 * DAY));
      await aged(join(tmp, "young"), DAY);
      execFileSync("/bin/bash", ["-c", AGENT_TMP_SCRIPT, "tidy", tmp, me, String(3 * 24 * 60)]);
      expect(existsSync(join(tmp, "venv-old"))).toBe(false);
      expect(existsSync(join(tmp, "build-in-use", "out", "new.js"))).toBe(true);
      expect(existsSync(join(tmp, "young"))).toBe(true);
    });
  });

  it("runs one sweep at a time", async () => {
    const t = tidy();
    const [a, b] = await Promise.all([t.run(), t.run()]);
    expect([a, b].filter((x) => x === null)).toHaveLength(1);
    expect(TIDY.wholeAfterMs).toBe(14 * DAY);
  });
});
