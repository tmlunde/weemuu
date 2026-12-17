// Watch the work in SolidCraft (owner.solidcraft_view, 149): while a run of a Weemuu with the
// solidcraft kit lives, each design it saves (a .sc file in its folder) is shown in a read-only
// SolidCraft window on this Mac, stage by stage. Weemuu drives the window, never the Weemuu: the
// run stays in its sandbox and only writes files in its own folder.
//   1. The file: a regular file (never a link), in the run's folder, at most MAX_DESIGN_MB, read
//      through one descriptor (O_NOFOLLOW) and copied to <data>/view/current.sc, Weemuu's own
//      folder that no run may read or write. The window never opens a path a Weemuu can change.
//   2. The window: the solidcraft kit's own app, --new-instance --read-only, with its own settings
//      folder and a control port whose token stays in <data>/view/control. The first stage opens
//      it; each later stage reloads it (file.revert_saved through kits/solidcraft-control.ts).
//      Closed by the owner during a run, it stays closed until the next run.
//   3. Never in the run's way: debounced (the newest file wins), one show at a time, the run's
//      last save shown when it ends, and a failure is one line on the server's log, once a run.
import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { constants, watch as fsWatch } from "node:fs";
import { mkdir, open, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { controlCall } from "../kits/solidcraft-control.ts";

export const MAX_DESIGN_MB = 50;
export const DEBOUNCE_MS = 1500;
/** How long a new window has to write its control token before a reload gives up. */
export const TOKEN_WAIT_MS = 20_000;

export class DesignRefused extends Error {}

/** A design a run saved, read safely: the bytes, or why not (DesignRefused). */
export async function readDesign(cwd: string, file: string): Promise<Buffer> {
  if (!file.endsWith(".sc")) throw new DesignRefused("not a .sc design");
  const root = await realpath(cwd);
  const abs = resolve(cwd, file);
  const within = (p: string) => {
    const r = relative(root, p);
    return r === "" || (!r.startsWith("..") && !isAbsolute(r));
  };
  // Its folder, with every link in it resolved, is the run's folder or inside it; the file itself is no link.
  const dir = await realpath(dirname(abs)).catch(() => null);
  if (!dir || !within(dir)) throw new DesignRefused("outside the run's folder");
  const fh = await open(join(dir, basename(abs)), constants.O_RDONLY | constants.O_NOFOLLOW).catch((e: NodeJS.ErrnoException) => {
    throw new DesignRefused(e.code === "ELOOP" ? "a link, not a file" : `can't read it (${e.code ?? e.message})`);
  });
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new DesignRefused("not a file");
    if (st.size > MAX_DESIGN_MB * 2 ** 20) throw new DesignRefused(`bigger than ${MAX_DESIGN_MB} MB`);
    return await fh.readFile();
  } finally {
    await fh.close();
  }
}

export interface SolidcraftViewDeps {
  dataDir: string;
  /** HOME for the window and its engine. */
  home: string;
  /** The owner's switch, on and offered here (lean/kits.ts viewOn). */
  on: () => Promise<boolean>;
  /** The solidcraft kit's engine for this Weemuu's runs, when it has the kit installed; else null. */
  engineOf: (agentId: string) => Promise<string | null>;
  log: (line: string) => void;
  debounceMs?: number;
  spawn?: typeof nodeSpawn;
  control?: typeof controlCall;
  watchFs?: (dir: string, onFile: (name: string) => void) => { close: () => void };
  freePort?: () => Promise<number>;
  tokenWaitMs?: number;
}

type Viewer = { child: ChildProcess; port: number; cli: string; gone: boolean };

export function createSolidcraftView(d: SolidcraftViewDeps) {
  const viewDir = join(d.dataDir, "view");
  const controlDir = join(viewDir, "control");
  const current = join(viewDir, "current.sc");
  const spawn = d.spawn ?? nodeSpawn;
  const control = d.control ?? controlCall;
  const watchFs = d.watchFs ?? ((dir, onFile) => fsWatch(dir, { recursive: true }, (_e, name) => name && onFile(String(name))));
  const freePort = d.freePort ?? loopbackPort;
  let viewer: Viewer | null = null;
  let queue: Promise<void> = Promise.resolve();

  async function token(port: number): Promise<string> {
    const until = Date.now() + (d.tokenWaitMs ?? TOKEN_WAIT_MS);
    for (;;) {
      const t = (await readFile(join(controlDir, `${port}.token`), "utf8").catch(() => "")).trim();
      if (t) return t;
      if (Date.now() > until) throw new Error("SolidCraft's window didn't open its control port");
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  /** Copies the design in, then opens the window or reloads it. */
  async function show(run: { cwd: string; cli: string; used: { window: boolean } }, file: string): Promise<void> {
    const bytes = await readDesign(run.cwd, file);
    await mkdir(controlDir, { recursive: true, mode: 0o700 });
    await mkdir(join(viewDir, "settings"), { recursive: true, mode: 0o700 });
    const tmp = `${current}.${process.pid}.tmp`;
    await writeFile(tmp, bytes, { mode: 0o600 });
    await rename(tmp, current);
    if (viewer && !viewer.gone) {
      run.used.window = true;
      await control({ cli: viewer.cli, port: viewer.port, token: await token(viewer.port), allowPath: viewDir, command: "file.revert_saved", home: d.home });
      return;
    }
    // The owner closed this run's window: it stays closed until the next run.
    if (run.used.window) return;
    const port = await freePort();
    const app = join(dirname(run.cli), "SolidCraft");
    const child = spawn(app, ["--new-instance", "--read-only", "--control", String(port), current], {
      env: { HOME: d.home, PATH: "/usr/bin:/bin", SOLIDCRAFT_CONTROL_DIR: controlDir, SOLIDCRAFT_SETTINGS_DIR: join(viewDir, "settings") },
      stdio: "ignore",
    });
    const v: Viewer = { child, port, cli: run.cli, gone: false };
    child.on("exit", () => (v.gone = true));
    child.on("error", () => (v.gone = true));
    viewer = v;
    run.used.window = true;
  }

  return {
    /** For runs/runner.ts watch: follows one run while it lives. */
    watch(run: { runId: string; agentId: string; cwd: string }): () => void {
      let stopped = false;
      let pending: string | null = null;
      let timer: NodeJS.Timeout | undefined;
      let watcher: { close: () => void } | null = null;
      let told = false;
      const state = { cwd: run.cwd, cli: "", used: { window: false } };
      const fail = (e: unknown) => {
        if (told) return;
        told = true;
        d.log(`solidcraft view: couldn't show ${run.runId}'s design: ${(e as Error).message}`);
      };
      const flush = () => {
        clearTimeout(timer);
        const file = pending;
        pending = null;
        if (!file || !state.cli) return;
        queue = queue.then(() => show(state, file)).catch(fail);
      };
      void (async () => {
        if (!(await d.on())) return;
        const cli = await d.engineOf(run.agentId);
        if (!cli || stopped) return;
        state.cli = cli;
        watcher = watchFs(run.cwd, (name) => {
          if (stopped || !name.endsWith(".sc")) return;
          pending = name;
          clearTimeout(timer);
          timer = setTimeout(flush, d.debounceMs ?? DEBOUNCE_MS);
        });
      })().catch(fail);
      return () => {
        stopped = true;
        // The run's last stage is shown too, then the folder is let go.
        flush();
        watcher?.close();
      };
    },
    /** What the window is now, for tests and the server's own shutdown. */
    viewer: () => (viewer && !viewer.gone ? { port: viewer.port, pid: viewer.child.pid ?? null } : null),
    /** Waits for the shows in flight (tests). */
    settled: () => queue,
  };
}

/** A free port on 127.0.0.1, from the system. */
function loopbackPort(): Promise<number> {
  return new Promise((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      s.close(() => (typeof a === "object" && a ? ok(a.port) : fail(new Error("no port"))));
    });
  });
}
