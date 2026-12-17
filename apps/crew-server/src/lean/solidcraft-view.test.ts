// Watch the work in SolidCraft (lean/solidcraft-view.ts), with a fake window, control and folder
// watcher: which designs are read (never a link, never outside the run's folder, never too big),
// that the window only ever opens Weemuu's own copy, opens once and reloads after, stays closed
// once the owner closes it during a run, and that nothing happens with the switch off or no kit.
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSolidcraftView, DesignRefused, MAX_DESIGN_MB, readDesign, type SolidcraftViewDeps } from "./solidcraft-view.ts";

let root: string;
let cwd: string;
let data: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "sc-view-"));
  cwd = join(root, "run");
  data = join(root, "data");
  await mkdir(join(cwd, "cad", "clip"), { recursive: true });
  await mkdir(data);
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe("readDesign", () => {
  it("reads a .sc design in the run's folder, at any depth", async () => {
    await writeFile(join(cwd, "cad/clip/clip.sc"), "design");
    expect((await readDesign(cwd, "cad/clip/clip.sc")).toString()).toBe("design");
  });

  it("safety: refuses a link, a file outside the run's folder, a linked folder, a big file, and anything but .sc", async () => {
    await writeFile(join(root, "secret.sc"), "not the run's");
    await symlink(join(root, "secret.sc"), join(cwd, "cad/clip/link.sc"));
    await symlink(root, join(cwd, "cad/out"));
    await writeFile(join(cwd, "big.sc"), "");
    await truncate(join(cwd, "big.sc"), MAX_DESIGN_MB * 2 ** 20 + 1);
    await writeFile(join(cwd, "notes.txt"), "x");
    await mkdir(join(cwd, "folder.sc"));
    for (const [file, why] of [
      ["cad/clip/link.sc", /link/],
      ["../secret.sc", /outside/],
      [join(root, "secret.sc"), /outside/],
      ["cad/out/secret.sc", /outside/],
      ["big.sc", /bigger than/],
      ["notes.txt", /not a \.sc/],
      ["folder.sc", /not a file|can't read/],
      ["gone.sc", /can't read/],
    ] as const) {
      await expect(readDesign(cwd, file), file).rejects.toBeInstanceOf(DesignRefused);
      await expect(readDesign(cwd, file), file).rejects.toThrow(why);
    }
  });
});

describe("watching a run", () => {
  type Spawned = { cmd: string; args: string[]; env: Record<string, string>; child: EventEmitter & { pid: number } };
  let spawned: Spawned[];
  let calls: { command: string; port: number; token: string; allowPath: string }[];
  let fire: ((name: string) => void) | null;
  let closed: number;
  let logs: string[];
  let on: boolean;
  let kit: string | null;

  beforeEach(() => {
    spawned = [];
    calls = [];
    fire = null;
    closed = 0;
    logs = [];
    on = true;
    kit = "/kits/solidcraft@0.66.0-1/SolidCraft.app/Contents/MacOS/solidcraft-cli";
  });

  const make = (o: Partial<SolidcraftViewDeps> = {}) =>
    createSolidcraftView({
      dataDir: data,
      home: "/home/owner",
      on: async () => on,
      engineOf: async () => kit,
      log: (l) => logs.push(l),
      debounceMs: 20,
      tokenWaitMs: 500,
      freePort: async () => 40_000 + spawned.length,
      spawn: ((cmd: string, args: string[], o: { env: Record<string, string> }) => {
        const child = Object.assign(new EventEmitter(), { pid: 4242 + spawned.length });
        spawned.push({ cmd, args, env: o.env, child });
        // The window writes its token in Weemuu's control folder.
        void writeFile(join(o.env.SOLIDCRAFT_CONTROL_DIR!, `${args[3]}.token`), "t0ken\n");
        return child;
      }) as unknown as NonNullable<SolidcraftViewDeps["spawn"]>,
      control: async (c) => (calls.push({ command: c.command, port: c.port, token: c.token, allowPath: c.allowPath }), {}),
      watchFs: (_dir, onFile) => ((fire = onFile), { close: () => void closed++ }),
      ...o,
    });
  const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const save = async (name: string, text: string) => {
    await writeFile(join(cwd, name), text);
    fire!(name);
  };

  it("opens Weemuu's own copy of the first stage read-only, then reloads it for each later stage", async () => {
    const view = make();
    const stop = view.watch({ runId: "r1", agentId: "formi", cwd });
    await tick(10);
    await save("cad/clip/clip.sc", "stage 1");
    await tick();
    await view.settled();
    expect(spawned).toHaveLength(1);
    const current = join(data, "view", "current.sc");
    expect(spawned[0]).toMatchObject({ cmd: "/kits/solidcraft@0.66.0-1/SolidCraft.app/Contents/MacOS/SolidCraft", args: ["--new-instance", "--read-only", "--control", "40000", current] });
    expect(spawned[0]!.env).toEqual({ HOME: "/home/owner", PATH: "/usr/bin:/bin", SOLIDCRAFT_CONTROL_DIR: join(data, "view", "control"), SOLIDCRAFT_SETTINGS_DIR: join(data, "view", "settings") });
    expect(await readFile(current, "utf8")).toBe("stage 1");
    await save("cad/clip/clip.sc", "stage 2");
    await tick();
    await view.settled();
    expect(spawned).toHaveLength(1);
    expect(calls).toEqual([{ command: "file.revert_saved", port: 40000, token: "t0ken", allowPath: join(data, "view") }]);
    expect(await readFile(current, "utf8")).toBe("stage 2");
    stop();
    expect(closed).toBe(1);
  });

  it("shows only the newest of quick saves, and the last one when the run ends", async () => {
    const view = make({ debounceMs: 10_000 });
    const stop = view.watch({ runId: "r1", agentId: "formi", cwd });
    await tick(10);
    await save("cad/clip/a.sc", "first");
    await save("cad/clip/b.sc", "newest");
    await save("cad/clip/notes.md", "not a design");
    expect(spawned).toHaveLength(0);
    stop();
    await view.settled();
    expect(spawned).toHaveLength(1);
    expect(await readFile(join(data, "view", "current.sc"), "utf8")).toBe("newest");
  });

  it("once the owner closes the window, it stays closed for the rest of the run; the next run opens it again", async () => {
    const view = make();
    const stop = view.watch({ runId: "r1", agentId: "formi", cwd });
    await tick(10);
    await save("clip.sc", "stage 1");
    await tick();
    await view.settled();
    spawned[0]!.child.emit("exit", 0);
    await save("clip.sc", "stage 2");
    await tick();
    await view.settled();
    expect(spawned).toHaveLength(1);
    stop();
    const next = view.watch({ runId: "r2", agentId: "formi", cwd });
    await tick(10);
    await save("clip.sc", "next run");
    await tick();
    await view.settled();
    expect(spawned).toHaveLength(2);
    next();
  });

  it("safety: nothing is watched with the switch off or for a Weemuu without the kit", async () => {
    on = false;
    make().watch({ runId: "r1", agentId: "formi", cwd });
    on = true;
    kit = null;
    make().watch({ runId: "r2", agentId: "lena", cwd });
    await tick(10);
    expect(fire).toBeNull();
    expect(spawned).toHaveLength(0);
  });

  it("safety: a link the run saved is never shown, and a failure is one line on the log, once a run", async () => {
    await writeFile(join(root, "secret.sc"), "not the run's");
    await symlink(join(root, "secret.sc"), join(cwd, "clip.sc"));
    const view = make();
    const stop = view.watch({ runId: "r1", agentId: "formi", cwd });
    await tick(10);
    fire!("clip.sc");
    await tick();
    fire!("clip.sc");
    await tick();
    await view.settled();
    stop();
    expect(spawned).toHaveLength(0);
    expect(logs).toEqual(["solidcraft view: couldn't show r1's design: a link, not a file"]);
  });
});
