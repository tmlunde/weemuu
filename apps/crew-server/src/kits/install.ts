// Installs Weemuu's tool kits (kits.ts) into <data>/kits/<kit>@<version>/, as the server's own
// user, never root, and never inside an agent's run (lean/kits.ts runs it in the background, one
// at a time). Every download is checked against its pinned sha256 while it streams; pip installs
// only the hashed wheels of the kit's lock (wheels only, so no package's build code runs);
// micromamba only the conda lock's packages, each with its sha256. A kit counts as installed only
// once its marker file is written, last, and its programs are there; a failed or cancelled install
// is removed, so a retry starts clean. The agent user reads and runs <data>/kits through the ACL
// scripts/agent-user.sh sets; nothing here makes a file it could write.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { access, chmod, constants, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { KITS, kitFolder, supported, type Archive, type Kit, type KitId, type Platform } from "./kits.ts";

/** Where an install is, for the Tools page: a step in words, and a download's megabytes. */
export type Progress = { step: string; doneMb?: number; totalMb?: number };
export type RunOpts = { timeoutMs?: number; env?: NodeJS.ProcessEnv; signal?: AbortSignal };

export interface InstallDeps {
  dataDir: string;
  platform: Platform | null;
  /** apps/crew-server/kits, where the locks are. */
  locksDir: string;
  /** Runs a program; resolves with its exit code and the end of what it wrote to stderr. */
  run?: (cmd: string, args: string[], o?: RunOpts) => Promise<{ code: number | null; stderr: string }>;
  fetch?: typeof fetch;
  now?: () => Date;
  /** Cancel: the running program is killed, the download stopped, the half-made folder removed. */
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
}

/** What a cancelled install throws. */
export class Cancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "Cancelled";
  }
}
const stopIf = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new Cancelled();
};

/** The largest download accepted (Blender's is the biggest, about 400 MB). */
export const MAX_DOWNLOAD_BYTES = 1024 * 2 ** 20;
const MARKER = ".weemuu-kit.json";

/** Every kit's folder lives here: <data>/kits (agent-user.sh: r-X for the agent user). */
export const kitsDir = (dataDir: string) => join(dataDir, "kits");
/** The python kit's Python: the base of cad's venv, and what unzips. */
const pythonOf = (dataDir: string) => join(kitDir(dataDir, KITS.python), "python", "bin", "python3");
export const kitDir = (dataDir: string, kit: Kit) => join(kitsDir(dataDir), kitFolder(kit));

/** The programs a kit puts on an agent's PATH, as full paths, for this platform. */
export function kitBins(dataDir: string, kit: Kit, platform: Platform): Record<string, string> {
  const dir = kitDir(dataDir, kit);
  return Object.fromEntries(Object.entries(kit.bins[platform] ?? {}).map(([name, rel]) => [name, join(dir, rel)]));
}

export function defaultRun(cmd: string, args: string[], o: RunOpts = {}): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    if (o.signal?.aborted) return resolve({ code: null, stderr: "cancelled" });
    const child = spawn(cmd, args, { env: o.env ?? process.env, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (b: Buffer) => (stderr = (stderr + b.toString("utf8")).slice(-4000)));
    const kill = () => child.kill("SIGKILL");
    const timer = setTimeout(kill, o.timeoutMs ?? 20 * 60_000);
    o.signal?.addEventListener("abort", kill, { once: true });
    const done = () => (clearTimeout(timer), o.signal?.removeEventListener("abort", kill));
    child.on("error", (e) => (done(), resolve({ code: null, stderr: e.message })));
    child.on("exit", (code) => (done(), resolve({ code, stderr })));
  });
}

/** Whether a kit is installed here: its marker names this version and every program is there. */
export async function installed(dataDir: string, kit: Kit, platform: Platform): Promise<boolean> {
  const dir = kitDir(dataDir, kit);
  try {
    const m = JSON.parse(await readFile(join(dir, MARKER), "utf8")) as { id?: string; version?: string; platform?: string };
    if (m.id !== kit.id || m.version !== kit.version || m.platform !== platform) return false;
  } catch {
    return false;
  }
  for (const path of Object.values(kitBins(dataDir, kit, platform))) {
    try {
      await access(path, constants.X_OK);
    } catch {
      return false;
    }
  }
  return true;
}

/** Streams a download to `dest`, hashing as it goes; throws unless it is the pinned file. */
export async function download(url: string, sha256: string, dest: string, f: typeof fetch = fetch, o: { signal?: AbortSignal; onBytes?: (done: number, total: number | null) => void } = {}): Promise<void> {
  stopIf(o.signal);
  const res = await f(url, { redirect: "follow", ...(o.signal ? { signal: o.signal } : {}) });
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || null;
  const hash = createHash("sha256");
  let bytes = 0;
  const body = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
  body.on("data", (b: Buffer) => {
    bytes += b.length;
    if (bytes > MAX_DOWNLOAD_BYTES) body.destroy(new Error("download too large"));
    hash.update(b);
    o.onBytes?.(bytes, total);
  });
  try {
    await pipeline(body, createWriteStream(dest, { mode: 0o600 }));
  } catch (e) {
    await rm(dest, { force: true });
    if (o.signal?.aborted) throw new Cancelled();
    throw e;
  }
  const got = hash.digest("hex");
  if (got !== sha256) {
    await rm(dest, { force: true });
    throw new Error(`the download isn't the pinned file (sha256 ${got.slice(0, 12)}…)`);
  }
}

async function must(run: NonNullable<InstallDeps["run"]>, what: string, cmd: string, args: string[], o?: RunOpts) {
  const r = await run(cmd, args, o);
  stopIf(o?.signal);
  if (r.code !== 0) throw new Error(`${what} failed${r.stderr.trim() ? `: ${r.stderr.trim().split("\n").slice(-3).join(" ")}` : ""}`);
}

/**
 * Unzips with the python kit's Python, keeping each file's mode (Chrome's programs must stay
 * runnable) and refusing any name that would land outside the folder. Servers often lack
 * unzip; tar is everywhere.
 */
export const UNZIP_PY = `import os, stat, sys, zipfile
src, dest = sys.argv[1], os.path.realpath(sys.argv[2])
with zipfile.ZipFile(src) as z:
    for i in z.infolist():
        out = os.path.realpath(os.path.join(dest, i.filename))
        if out != dest and not out.startswith(dest + os.sep):
            sys.exit("unsafe name in the zip: " + i.filename)
        mode = (i.external_attr >> 16) & 0o777
        if stat.S_ISLNK(i.external_attr >> 16):
            sys.exit("links in the zip aren't allowed: " + i.filename)
        if i.is_dir():
            os.makedirs(out, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with z.open(i) as r, open(out, "wb") as w:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                w.write(b)
        os.chmod(out, (mode or 0o644) & 0o755)
`;

/** Unpacks a checked archive into `dir`: tar for tarballs, the python kit for zips, hdiutil for macOS disk images. */
async function unpack(run: NonNullable<InstallDeps["run"]>, a: Archive, file: string, dir: string, python: string, signal?: AbortSignal): Promise<void> {
  if (a.format === "bin") {
    await rename(file, join(dir, a.root));
    await chmod(join(dir, a.root), 0o755);
    return;
  }
  const o = signal ? { signal } : undefined;
  if (a.format === "tar.gz") return must(run, "unpacking", "tar", ["-xzf", file, "-C", dir], o);
  if (a.format === "tar.xz") return must(run, "unpacking", "tar", ["-xJf", file, "-C", dir], o);
  if (a.format === "zip") return must(run, "unpacking", python, ["-I", "-c", UNZIP_PY, file, dir], o);
  // A macOS disk image: mount it read-only where nobody sees it, copy the app, let it go.
  const mnt = await mkdtemp(join(dir, ".mnt-"));
  await must(run, "opening the disk image", "hdiutil", ["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mnt, file]);
  try {
    await must(run, "copying the app", "cp", ["-R", join(mnt, a.root), dir]);
  } finally {
    await run("hdiutil", ["detach", mnt, "-force"]);
    await rm(mnt, { recursive: true, force: true });
  }
}

/**
 * The see kit's `look` (kits/look.py): copied into the kit, with a small script that runs it
 * with the cad kit's Python when the agent has that kit (3D models need VTK), else with the
 * python kit's, and names the browser. Full paths only: it runs inside the agent's sandbox.
 */
async function writeLook(deps: InstallDeps, kit: Kit, platform: Platform, dir: string): Promise<void> {
  const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  const script = join(dir, "look.py");
  await writeFile(script, await readFile(join(deps.locksDir, "look.py")), { mode: 0o644 });
  const cad = join(kitDir(deps.dataDir, KITS.cad), "venv", "bin", "python");
  const lines = [
    "#!/bin/sh",
    "# look: a picture of your work (written by Weemuu when it installed See your work).",
    `LOOK_CHROME=${q(join(dir, kit.browser![platform]!))}; export LOOK_CHROME`,
    `if [ -x ${q(cad)} ]; then exec ${q(cad)} -I ${q(script)} "$@"; fi`,
    `exec ${q(pythonOf(deps.dataDir))} -I ${q(script)} "$@"`,
    "",
  ];
  await writeFile(join(dir, "look"), lines.join("\n"), { mode: 0o755 });
}

/**
 * Installs one kit (and the kits it needs) unless it is already there. Throws with a plain
 * reason; the half-made folder is removed then.
 */
export async function installKit(id: KitId, deps: InstallDeps): Promise<void> {
  const kit = KITS[id];
  const platform = deps.platform;
  if (!platform || !supported(kit, platform)) throw new Error(`${kit.label} has no build for this machine`);
  for (const n of kit.needs) await installKit(n, deps);
  if (await installed(deps.dataDir, kit, platform)) return;
  stopIf(deps.signal);
  const run = deps.run ?? defaultRun;
  const signal = deps.signal;
  const step = (s: string) => deps.onProgress?.({ step: s });
  const dir = kitDir(deps.dataDir, kit);
  await mkdir(kitsDir(deps.dataDir), { recursive: true, mode: 0o750 });
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true, mode: 0o755 });
  try {
    const source = kit.sources[platform]!;
    if ("conda" in source) {
      // micromamba installs exactly the lock's packages, each checked against its sha256,
      // with its download cache inside the kit (removed after), never in the home folder.
      const lock = join(deps.locksDir, source.conda);
      if (!existsSync(lock)) throw new Error(`the lock ${source.conda} is missing`);
      const mamba = join(kitDir(deps.dataDir, KITS.mamba), "micromamba");
      const cache = join(dir, ".mamba");
      step(`Installing ${kit.label} from conda-forge`);
      await must(run, "installing the packages", mamba, ["create", "--yes", "--quiet", "--no-rc", "--prefix", join(dir, "env"), "--file", lock], {
        env: { PATH: process.env.PATH ?? "/usr/bin:/bin", MAMBA_ROOT_PREFIX: cache, CONDA_PKGS_DIRS: join(cache, "pkgs"), HOME: cache },
        timeoutMs: 30 * 60_000,
        ...(signal ? { signal } : {}),
      });
      await rm(cache, { recursive: true, force: true });
    } else if ("pip" in source) {
      const python = pythonOf(deps.dataDir);
      const lock = join(deps.locksDir, source.pip);
      if (!existsSync(lock)) throw new Error(`the lock ${source.pip} is missing`);
      step(`Making ${kit.label}'s Python`);
      await must(run, "making the Python environment", python, ["-m", "venv", join(dir, "venv")], signal ? { signal } : undefined);
      step(`Installing ${kit.label}'s packages`);
      await must(run, "installing the packages", join(dir, "venv", "bin", "python"), [
        "-m",
        "pip",
        "install",
        "--disable-pip-version-check",
        "--no-input",
        "--no-cache-dir",
        "--only-binary",
        ":all:",
        "--require-hashes",
        "--no-deps",
        "-r",
        lock,
      ], signal ? { signal } : undefined);
    } else {
      const file = join(dir, `.download.${source.format}`);
      const mb = (b: number) => Math.round(b / 2 ** 20);
      step(`Downloading ${kit.label}`);
      await download(source.url, source.sha256, file, deps.fetch, { ...(signal ? { signal } : {}), onBytes: (done, total) => deps.onProgress?.({ step: `Downloading ${kit.label}`, doneMb: mb(done), ...(total ? { totalMb: mb(total) } : {}) }) });
      step(`Unpacking ${kit.label}`);
      await unpack(run, source, file, dir, pythonOf(deps.dataDir), signal);
      await rm(file, { force: true });
      if (!existsSync(join(dir, source.root))) throw new Error("the download didn't hold what was expected");
    }
    stopIf(signal);
    if (kit.browser) await writeLook(deps, kit, platform, dir);
    step(`Checking ${kit.label}`);
    for (const path of Object.values(kitBins(deps.dataDir, kit, platform))) await access(path, constants.X_OK);
    await writeFile(join(dir, MARKER), JSON.stringify({ id: kit.id, version: kit.version, platform, installedAt: (deps.now?.() ?? new Date()).toISOString() }));
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}

/** installed(), without waiting: for the gate, which builds a run's settings synchronously. */
export function installedNow(dataDir: string, kit: Kit, platform: Platform): boolean {
  try {
    const m = JSON.parse(readFileSync(join(kitDir(dataDir, kit), MARKER), "utf8")) as { id?: string; version?: string; platform?: string };
    return m.id === kit.id && m.version === kit.version && m.platform === platform && Object.values(kitBins(dataDir, kit, platform)).every((p) => existsSync(p));
  } catch {
    return false;
  }
}

/**
 * What a run gets from these kits (runconfig's `kits`): the programs of each one that is
 * installed (and, for a sandboxed run, may run inside the sandbox on this platform: macOS's
 * blocks the GPU Blender and Chrome start with), and the folders they read (theirs and the kits
 * they need). Undefined when that is nothing.
 */
export function runKits(ids: readonly KitId[], dataDir: string, platform: Platform | null, o: { boxed: boolean; isInstalled?: (kit: Kit) => boolean }) {
  const isInstalled = o.isInstalled ?? ((k: Kit) => !!platform && installedNow(dataDir, k, platform));
  if (!platform) return undefined;
  const programs: Record<string, string> = {};
  const readDirs = new Set<string>();
  const add = (kit: Kit) => {
    readDirs.add(kitDir(dataDir, kit));
    for (const n of kit.needs) add(KITS[n]);
  };
  for (const id of new Set(ids)) {
    const kit = KITS[id];
    if (!kit || kit.internal || (o.boxed && !kit.inSandbox.includes(platform)) || !isInstalled(kit) || !kit.needs.every((n) => isInstalled(KITS[n]))) continue;
    Object.assign(programs, kitBins(dataDir, kit, platform));
    add(kit);
  }
  return Object.keys(programs).length ? { programs, readDirs: [...readDirs].sort(), toolsDir: kitsDir(dataDir) } : undefined;
}
