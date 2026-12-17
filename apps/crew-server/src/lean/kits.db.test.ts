// Kits on the lean server: the page's one read, an install in the background with
// its progress, cancel and failure, one at a time, the disk it needs, Remove; who has a kit (its
// role's default, given or taken by the owner, each logged); what a run gets; and request_tool's
// ask: a tool item whose Install gives the kit and installs it, and whose Undo takes it back. The
// install itself is faked here (kits/install.test.ts installs with a fake micromamba): tests
// never reach the internet.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { Cancelled, type Progress } from "../kits/install.ts";
import { KITS, kitFolder, type KitId } from "../kits/kits.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createLeanKits, kitOfProgram, pinnedVersion, roleKits, type KitsDeps } from "./kits.ts";

const until = async (f: () => Promise<boolean> | boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe("kits, pure", () => {
  it("a role's default kits are its profile's (roles.ts), offered ones only", () => {
    expect(roleKits("designer")).toEqual(["see", "imagemagick"]);
    expect(roleKits("ops")).toEqual(["jq"]);
    expect(roleKits("engineer")).toEqual(["see"]);
  });
  it("finds the kit a program is in", () => {
    expect(kitOfProgram("magick", "linux-x64")).toBe("imagemagick");
    expect(kitOfProgram("yq", "darwin-arm64")).toBe("jq");
    expect(kitOfProgram("blender", "linux-arm64")).toBe("blender");
    expect(kitOfProgram("rm", "linux-x64")).toBeNull();
    expect(kitOfProgram("python3.12", "linux-x64")).toBeNull();
  });
  it("reads the pinned version from the lock Weemuu installs", () => {
    const lock = "https://conda.anaconda.org/conda-forge/linux-64/jq-1.8.1-h1234_0.conda#sha256:ab\n";
    expect(pinnedVersion("jq", "linux-x64", () => lock)).toBe("1.8.1");
    expect(pinnedVersion("jq", "linux-x64", () => null)).toBeNull();
    expect(pinnedVersion("blender", "linux-x64", () => null)).toBe(KITS.blender.version);
    expect(pinnedVersion("blender", "linux-arm64", () => null)).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("kits (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let data: string;
  let lena: string;
  let otso: string;
  /** What is installed, for the fake. */
  let there: Set<KitId>;
  /** The fake install: waits for `go` to settle it. */
  let go: { ok: () => void; fail: (e: Error) => void } | null;
  let started: KitId[];

  const make = (o: Partial<KitsDeps> = {}) =>
    createLeanKits({
      pool: db.pool,
      schema: s,
      dataDir: data,
      platform: "linux-x64",
      locksDir: join(import.meta.dirname, "..", "..", "kits"),
      isInstalled: async (id) => there.has(id),
      install: (id: KitId, x: { signal: AbortSignal; onProgress: (p: Progress) => void }) =>
        new Promise<void>((resolve, reject) => {
          started.push(id);
          x.onProgress({ step: `Downloading ${KITS[id].label}`, doneMb: 3, totalMb: 10 });
          x.signal.addEventListener("abort", () => reject(new Cancelled()));
          go = { ok: () => (there.add(id), resolve()), fail: reject };
        }),
      sizeOf: async () => 42,
      freeMb: async () => 50_000,
      ...o,
    });
  const log = async (action: string) => (await db.pool.query<{ summary: string }>(`SELECT summary FROM audit_event WHERE action = $1 ORDER BY at`, [action])).rows.map((r) => r.summary);

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    data = await mkdtemp(join(tmpdir(), "kits-db-"));
    there = new Set(["mamba"]);
    go = null;
    started = [];
    lena = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Lena', 'live') RETURNING id`)).rows[0]!.id;
    otso = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Otso', 'live') RETURNING id`)).rows[0]!.id;
  });
  afterEach(async () => {
    await db.drop();
    await rm(data, { recursive: true, force: true });
  });

  it("watching the work in SolidCraft: offered on a Mac once the kit is installed, off by default, each change logged", async () => {
    const mac = make({ platform: "darwin-arm64" });
    expect((await mac.page()).view).toEqual({ offered: false, on: false });
    await expect(mac.setView(true)).rejects.toMatchObject({ code: "unsupported" });
    there.add("solidcraft");
    expect((await mac.page()).view).toEqual({ offered: true, on: false });
    expect(await mac.viewOn()).toBe(false);
    expect(await mac.setView(true)).toEqual({ offered: true, on: true });
    expect(await mac.viewOn()).toBe(true);
    // The same switch on a Linux machine, or once the kit is removed, is off: nothing is watched.
    expect(await make({ platform: "linux-x64" }).viewOn()).toBe(false);
    there.delete("solidcraft");
    expect(await mac.viewOn()).toBe(false);
    there.add("solidcraft");
    await mac.setView(false);
    expect(await mac.viewOn()).toBe(false);
    await expect(mac.setView("on")).rejects.toMatchObject({ code: "bad_input" });
    expect(await log("kit.view_on")).toEqual(["The owner turned on watching the work in SolidCraft"]);
    expect(await log("kit.view_off")).toEqual(["The owner turned off watching the work in SolidCraft"]);
  });

  it("reads every offered kit: its state here, what it needs on disk, and who has it by role", async () => {
    const page = await make().page();
    expect(page.kits.map((k) => k.id)).toEqual(["cad", "solidcraft", "see", "blender", "freecad", "gmsh", "ffmpeg", "imagemagick", "pandoc", "tectonic", "jq"]);
    const im = page.kits.find((k) => k.id === "imagemagick")!;
    expect(im).toMatchObject({ state: "missing", needMb: KITS.imagemagick.sizeMb, programs: ["magick"], agents: [{ id: lena, byRole: true }], roles: ["Designer"], progress: null, sizeMb: null });
    // cad needs the python kit too, which isn't here.
    expect(page.kits.find((k) => k.id === "cad")!.needMb).toBe(KITS.cad.sizeMb + KITS.python.sizeMb);
    expect(page.agents.map((a) => a.name)).toEqual(["Lena", "Otso"]);
    expect(page.disk).toEqual({ freeMb: 50_000, kitsMb: 0 });
    // A machine with no build of a kit says so.
    expect((await make({ platform: "linux-arm64" }).page()).kits.find((k) => k.id === "blender")!.state).toBe("unsupported");
  });

  it("installs in the background with its progress, one at a time; then it's installed, its size known, logged", async () => {
    const kits = make();
    expect((await kits.install("jq")).state).toBe("installing");
    expect((await kits.page()).kits.find((k) => k.id === "jq")!.progress).toEqual({ step: "Downloading jq and yq", doneMb: 3, totalMb: 10 });
    await expect(kits.install("pandoc")).rejects.toMatchObject({ code: "busy" });
    go!.ok();
    await until(async () => (await kits.page()).kits.find((k) => k.id === "jq")!.state === "installed");
    await until(async () => (await db.pool.query(`SELECT 1 FROM ${s}.kit_install WHERE kit = 'jq' AND state = 'installed' AND size_mb = 42`)).rowCount === 1);
    expect((await kits.page()).disk.kitsMb).toBe(42);
    expect(await log("kit.installed")).toEqual(["jq and yq installed (42 MB)"]);
    // Installing what is there does nothing.
    await kits.install("jq");
    expect(started).toEqual(["jq"]);
  });

  it("a cancel stops it and leaves nothing; a failure says why; no room refuses before it starts; Remove takes the folder", async () => {
    const kits = make();
    await kits.install("jq");
    await kits.cancel("jq");
    await until(async () => (await kits.page()).installing === null);
    expect((await kits.page()).kits.find((k) => k.id === "jq")!.state).toBe("missing");
    await expect(kits.cancel("jq")).rejects.toMatchObject({ code: "not_installing" });
    await kits.install("jq");
    go!.fail(new Error("installing the packages failed: no network"));
    await until(async () => (await kits.page()).kits.find((k) => k.id === "jq")!.state === "failed");
    expect((await kits.page()).kits.find((k) => k.id === "jq")!.error).toBe("installing the packages failed: no network");
    await expect(make({ freeMb: async () => 500 }).install("blender")).rejects.toMatchObject({ code: "no_space" });
    await expect(kits.install("nope")).rejects.toMatchObject({ code: "not_found" });
    await expect(make({ platform: "linux-arm64" }).install("blender")).rejects.toMatchObject({ code: "unsupported" });
    there.add("jq");
    await kits.remove("jq");
    expect(await log("kit.removed")).toEqual(["The owner removed jq and yq"]);
  });

  it("who has a kit: its role's by default; the owner gives and takes, against that default, each logged; a run gets only installed kits' programs", async () => {
    const kits = make();
    expect(await kits.kitsOf(lena)).toEqual(["see", "imagemagick"]);
    // Give Otso ImageMagick, take it from Lena.
    const v = await kits.setAgents("imagemagick", [otso]);
    expect(v.agents).toEqual([{ id: otso, byRole: false }]);
    expect(await kits.kitsOf(lena)).toEqual(["see"]);
    expect(await kits.kitsOf(otso)).toEqual(["imagemagick", "jq"]);
    expect((await log("kit.granted")).concat(await log("kit.taken"))).toEqual(["The owner gave Otso ImageMagick, from the next run", "The owner took ImageMagick from Lena"]);
    // Back to the role's default: no row left.
    await kits.setAgents("imagemagick", [lena]);
    expect((await db.pool.query(`SELECT * FROM ${s}.kit_grant`)).rowCount).toBe(0);
    await expect(kits.setAgents("imagemagick", ["0b6d3a8e-1f2c-4c3d-9e8f-123456789abc"])).rejects.toMatchObject({ code: "bad_input" });
    // A run: nothing until installed; then its programs by full path inside <data>/kits.
    expect(await kits.forRun(otso, true)).toBeUndefined();
    there.add("jq");
    const kd = join(data, "kits", kitFolder(KITS.jq));
    expect(await kits.forRun(otso, true)).toEqual({ programs: { jq: join(kd, "env/bin/jq"), yq: join(kd, "env/bin/yq") }, readDirs: [join(data, "kits", kitFolder(KITS.mamba)), kd].sort(), toolsDir: join(data, "kits") });
    expect(await kits.ofAgent(otso)).toEqual([{ id: "jq", label: "jq and yq", installed: true }]);
    // A gone Weemuu has nothing.
    await db.pool.query(`UPDATE ${s}.agent SET stage = 'gone', left_at = now() WHERE id = $1`, [otso]);
    expect(await kits.forRun(otso, true)).toBeUndefined();
  });

  it("request_tool: a tool item for a kit or a program; Install gives it and installs it; Undo takes it back; asking twice joins", async () => {
    let kits: ReturnType<typeof make> | null = null;
    const items = createItems({ pool: db.pool, schema: s, resume: async (item, outcome) => (item.kind === "tool" && outcome === "yes" ? kits!.approved(item.payload.kit) : undefined) });
    kits = make({ raise: (o) => items.raise(o) });
    const run = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, cwd, model, status) VALUES ($1, 'task', '/x', 'm', 'running') RETURNING id`, [otso])).rows[0]!.id;
    const caller = { runId: run, agentId: otso };
    const ctx = { chatId: null, taskRef: null, projectId: null };
    expect(await kits.request(caller, { program: "rm", why: "clean up" }, ctx)).toMatchObject({ itemId: null, shown: "No kit has that" });
    expect(await kits.request(caller, { program: "magick" }, ctx)).toMatchObject({ itemId: null });
    const asked = await kits.request(caller, { program: "magick", why: "Contact sheets of the logo versions." }, ctx);
    expect(asked).toMatchObject({ shown: "Asked for ImageMagick" });
    const item = await items.get(asked.itemId!);
    expect(item).toMatchObject({ kind: "tool", state: "open", title: "Otso asks for ImageMagick", why: "Contact sheets of the logo versions.", payload: { kit: "imagemagick", programs: ["magick"], installed: false } });
    expect(await kits.request(caller, { kit: "imagemagick", why: "again" }, ctx)).toMatchObject({ itemId: item.id, shown: "Asked for ImageMagick already" });
    // Install: given to Otso in the answer's transaction, and installing after.
    await items.answer(item.id, { choice: "yes" }, "web");
    expect(await kits.kitsOf(otso)).toContain("imagemagick");
    await until(() => started.includes("imagemagick"));
    go!.ok();
    await until(async () => (await kits.page()).kits.find((k) => k.id === "imagemagick")!.state === "installed");
    expect(await kits.request(caller, { program: "magick", why: "x" }, ctx)).toMatchObject({ itemId: null, shown: "ImageMagick is yours already" });
    // Undo takes the kit back; the install stays.
    await items.undo(item.id, "web");
    expect(await kits.kitsOf(otso)).toEqual(["jq"]);
    expect((await kits.page()).kits.find((k) => k.id === "imagemagick")!.state).toBe("installed");
    // Not now: nothing given, nothing installed.
    await items.answer(item.id, { choice: "no" }, "web");
    expect(await kits.kitsOf(otso)).toEqual(["jq"]);
  });

  it("the Weemuu who asked goes on once its kit is ready (or failed), once; an Install of one that's there wakes it at once", async () => {
    const ready: [KitId, boolean, string | null][] = [];
    let kits: ReturnType<typeof make> | null = null;
    const items = createItems({ pool: db.pool, schema: s, resume: async (item, outcome) => (item.kind === "tool" && outcome === "yes" ? kits!.approved(item.payload.kit) : undefined) });
    kits = make({ raise: (o) => items.raise(o), onReady: (k, ok, why) => void ready.push([k, ok, why]) });
    const run = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, cwd, model, status) VALUES ($1, 'task', '/x', 'm', 'running') RETURNING id`, [otso])).rows[0]!.id;
    const chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('EAR-1') RETURNING id`)).rows[0]!.id;
    const asked = await kits.request({ runId: run, agentId: otso }, { kit: "see", why: "To tap through the screens." }, { chatId: chat, taskRef: null, projectId: null });
    expect(asked.message).toContain("Weemuu wakes you here once it is ready");
    await items.answer(asked.itemId!, { choice: "yes" }, "web");
    await until(() => started.includes("see"));
    expect(ready).toEqual([]);
    go!.ok();
    await until(() => ready.length === 1);
    expect(ready).toEqual([["see", true, null]]);
    expect(await kits.wake("see")).toEqual([asked.itemId]);
    expect(await kits.wake("see")).toEqual([]);
    // A failed install says why.
    const again = await kits.request({ runId: run, agentId: lena }, { kit: "pandoc", why: "Docs to PDF." }, { chatId: chat, taskRef: null, projectId: null });
    await items.answer(again.itemId!, { choice: "yes" }, "web");
    await until(() => started.includes("pandoc"));
    go!.fail(new Error("checksum mismatch"));
    await until(() => ready.length === 2);
    expect(ready[1]).toEqual(["pandoc", false, "checksum mismatch"]);
    // There already: woken at the answer.
    there.add("ffmpeg");
    const third = await kits.request({ runId: run, agentId: lena }, { kit: "ffmpeg", why: "Cut the clip." }, { chatId: chat, taskRef: null, projectId: null });
    await items.answer(third.itemId!, { choice: "yes" }, "web");
    await until(() => ready.length === 3);
    expect(ready[2]).toEqual(["ffmpeg", true, null]);
  });

  it("a kit installed at an older pinned version installs its new one at start; the current one is left (stuck-work §13)", async () => {
    await db.pool.query(`INSERT INTO ${s}.kit_install (kit, version, state) VALUES ('see', 'old-2', 'installed'), ('jq', $1, 'installed')`, [KITS.jq.version]);
    there.add("jq");
    const kits = make();
    await kits.resume();
    await until(() => started.includes("see"));
    expect(started).toEqual(["see"]);
    go!.ok();
    await until(async () => (await db.pool.query<{ version: string; state: string }>(`SELECT version, state FROM ${s}.kit_install WHERE kit = 'see'`)).rows[0]!.version === KITS.see.version);
  });

  it("an install a restart broke off says so", async () => {
    await db.pool.query(`INSERT INTO ${s}.kit_install (kit, version, state) VALUES ('jq', '1-1', 'installing')`);
    const kits = make();
    await kits.resume();
    expect((await kits.page()).kits.find((k) => k.id === "jq")).toMatchObject({ state: "failed", error: "Weemuu restarted during the install. Install it again." });
  });
});
