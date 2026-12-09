import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { chmod, mkdir } from "node:fs/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Cancelled, download, installed, installKit, kitDir, runKits, UNZIP_PY, type RunOpts } from "./install.ts";
import { KITS, kitFolder, platformOf } from "./kits.ts";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "kit-install-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

const python = spawnSync("python3", ["--version"]).status === 0 ? "python3" : null;
/** Makes a zip with Python's zipfile: [name, mode, text] entries. */
function zip(path: string, entries: [string, number, string][]) {
  const script = `import sys, zipfile, json
with zipfile.ZipFile(sys.argv[1], "w") as z:
    for name, mode, text in json.loads(sys.argv[2]):
        i = zipfile.ZipInfo(name); i.external_attr = mode << 16; z.writestr(i, text)`;
  execFileSync("python3", ["-c", script, path, JSON.stringify(entries)]);
}

describe.skipIf(!python)("unzipping a kit", () => {
  it("keeps a program runnable and the rest plain", async () => {
    const z = join(dir, "k.zip");
    zip(z, [["app/run", 0o100755, "#!/bin/sh\n"], ["app/data.txt", 0o100644, "x"]]);
    execFileSync("python3", ["-I", "-c", UNZIP_PY, z, join(dir, "out")]);
    expect(statSync(join(dir, "out/app/run")).mode & 0o777).toBe(0o755);
    expect(statSync(join(dir, "out/app/data.txt")).mode & 0o777).toBe(0o644);
  });

  it("refuses a name that would land outside the folder, and links", () => {
    const z = join(dir, "bad.zip");
    zip(z, [["../escape.txt", 0o100644, "x"]]);
    expect(spawnSync("python3", ["-I", "-c", UNZIP_PY, z, join(dir, "out")]).status).not.toBe(0);
    expect(existsSync(join(dir, "escape.txt"))).toBe(false);
    const l = join(dir, "link.zip");
    zip(l, [["app/link", 0o120777, "/etc/passwd"]]);
    expect(spawnSync("python3", ["-I", "-c", UNZIP_PY, l, join(dir, "out2")]).status).not.toBe(0);
  });
});

describe("downloading a kit", () => {
  const body = Buffer.from("the pinned file");
  const sha = createHash("sha256").update(body).digest("hex");
  const fake = (b: Buffer, status = 200) => (async () => new Response(new Uint8Array(b), { status })) as unknown as typeof fetch;

  it("keeps the file only when it is exactly the pinned one", async () => {
    const dest = join(dir, "f");
    await download("https://example.invalid/f", sha, dest, fake(body));
    expect(await readFile(dest, "utf8")).toBe("the pinned file");
    await writeFile(dest, "");
    await expect(download("https://example.invalid/f", sha, dest, fake(Buffer.from("something else")))).rejects.toThrow(/isn't the pinned file/);
    expect(existsSync(dest)).toBe(false);
    await expect(download("https://example.invalid/f", sha, dest, fake(body, 404))).rejects.toThrow(/download failed \(404\)/);
  });

  it("says how far it is, and a cancel stops it with nothing left behind", async () => {
    const dest = join(dir, "g");
    const seen: [number, number | null][] = [];
    const sized = (async () => new Response(new Uint8Array(body), { headers: { "content-length": String(body.length) } })) as unknown as typeof fetch;
    await download("https://example.invalid/g", sha, dest, sized, { onBytes: (d, t) => seen.push([d, t]) });
    expect(seen.at(-1)).toEqual([body.length, body.length]);
    const stop = new AbortController();
    stop.abort();
    await expect(download("https://example.invalid/g", sha, join(dir, "h"), sized, { signal: stop.signal })).rejects.toBeInstanceOf(Cancelled);
    expect(existsSync(join(dir, "h"))).toBe(false);
  });
});

describe("installing a conda kit (jq), with micromamba already there and a fake micromamba run", () => {
  const platform = "linux-x64" as const;
  const locksDir = join(import.meta.dirname, "..", "..", "kits");
  /** micromamba, installed: its marker and its program. */
  async function mambaThere(data: string) {
    const m = kitDir(data, KITS.mamba);
    await mkdir(m, { recursive: true });
    await writeFile(join(m, "micromamba"), "#!/bin/sh\n");
    await chmod(join(m, "micromamba"), 0o755);
    await writeFile(join(m, ".weemuu-kit.json"), JSON.stringify({ id: "mamba", version: KITS.mamba.version, platform }));
  }
  /** A micromamba that makes env/bin/jq and env/bin/yq, as the lock would. */
  const fakeRun = (calls: string[][]) => async (cmd: string, args: string[], o?: RunOpts) => {
    calls.push([cmd, ...args]);
    if (o?.signal?.aborted) return { code: null, stderr: "killed" };
    const prefix = args[args.indexOf("--prefix") + 1]!;
    await mkdir(join(prefix, "bin"), { recursive: true });
    for (const b of ["jq", "yq"]) {
      await writeFile(join(prefix, "bin", b), "#!/bin/sh\n");
      await chmod(join(prefix, "bin", b), 0o755);
    }
    return { code: 0, stderr: "" };
  };

  it("installs exactly the lock's packages into <data>/kits/jq@<version>, with its download cache inside and gone after; then it counts as installed", async () => {
    await mambaThere(dir);
    const calls: string[][] = [];
    const steps: string[] = [];
    await installKit("jq", { dataDir: dir, platform, locksDir, run: fakeRun(calls), onProgress: (p) => steps.push(p.step) });
    const kd = join(dir, "kits", kitFolder(KITS.jq));
    expect(calls).toEqual([[join(dir, "kits", kitFolder(KITS.mamba), "micromamba"), "create", "--yes", "--quiet", "--no-rc", "--prefix", join(kd, "env"), "--file", join(locksDir, "jq.linux-x64.conda")]]);
    expect(existsSync(join(kd, ".mamba"))).toBe(false);
    expect(await installed(dir, KITS.jq, platform)).toBe(true);
    expect(steps).toEqual(["Installing jq and yq from conda-forge", "Checking jq and yq"]);
    // Its programs, by full path, on a run's PATH; never an internal kit's.
    expect(runKits(["jq", "python"], dir, platform, { boxed: true })).toEqual({ programs: { jq: join(kd, "env/bin/jq"), yq: join(kd, "env/bin/yq") }, readDirs: [join(dir, "kits", kitFolder(KITS.mamba)), kd].sort(), toolsDir: join(dir, "kits") });
  });

  it("a failed or cancelled install leaves no folder behind, so a retry starts clean", async () => {
    await mambaThere(dir);
    const kd = join(dir, "kits", kitFolder(KITS.jq));
    await expect(installKit("jq", { dataDir: dir, platform, locksDir, run: async () => ({ code: 1, stderr: "solver said no" }) })).rejects.toThrow("installing the packages failed: solver said no");
    expect(existsSync(kd)).toBe(false);
    const stop = new AbortController();
    const run = async (cmd: string, args: string[], o?: RunOpts) => (stop.abort(), fakeRun([])(cmd, args, o));
    await expect(installKit("jq", { dataDir: dir, platform, locksDir, run, signal: stop.signal })).rejects.toBeInstanceOf(Cancelled);
    expect(existsSync(kd)).toBe(false);
  });

  it("a kit with no build here says so; a sandboxed run on macOS leaves out what its sandbox can't run, an unsandboxed one doesn't", async () => {
    await expect(installKit("blender", { dataDir: dir, platform: "linux-arm64", locksDir })).rejects.toThrow("Blender has no build for this machine");
    const all = () => true;
    expect(runKits(["blender"], dir, "darwin-arm64", { boxed: true, isInstalled: all })).toBeUndefined();
    expect(runKits(["blender"], dir, "darwin-arm64", { boxed: false, isInstalled: all })?.programs).toEqual({ blender: join(dir, "kits", kitFolder(KITS.blender), "Blender.app/Contents/MacOS/Blender") });
    expect(platformOf("linux", "x64")).toBe("linux-x64");
  });
});

describe.skipIf(!python)("look", () => {
  const look = join(import.meta.dirname, "..", "..", "kits", "look.py");
  const run = (...args: string[]) => spawnSync("python3", ["-I", look, ...args], { encoding: "utf8", env: { PATH: process.env.PATH ?? "" } });

  it("says what it shows, and refuses what it can't", async () => {
    await writeFile(join(dir, "notes.txt"), "x");
    await writeFile(join(dir, "sheet.html"), "<p>x</p>");
    expect(run("--help").stdout).toContain("look <file | folder | http(s)://address>");
    expect(run(join(dir, "missing.svg")).stderr).toContain("no such file");
    expect(run(join(dir, "notes.txt")).stderr).toContain("look shows .htm, .html, .obj, .ply, .step, .stl, .stp, .svg files, a folder with index.html, or an http(s) address");
    expect(run(dir).stderr).toContain("the folder has no index.html");
    expect(run(join(dir, "sheet.html"), "--pass", "https://api.example.com/x").stderr).toContain("--pass takes a host");
    expect(run(join(dir, "sheet.html"), "--phone", "--size", "800x600").stderr).toContain("--phone or --size, not both");
    expect(run(join(dir, "sheet.html"), "--at", "95,5").stderr).toContain("--at is lat,lon");
    expect(run(join(dir, "sheet.html"), "--size", "10x10").stderr).toContain("between 100x100 and 4000x4000");
    expect(run(join(dir, "sheet.html"), "--out", join(dir, "a.jpg")).stderr).toContain("must be a .png");
    // Without the kit's browser it says so, rather than failing somewhere deep.
    const r = run(join(dir, "sheet.html"));
    expect([r.status, r.stderr]).toEqual([2, "look: the See your work kit's browser isn't there; ask the owner to install it\n"]);
  });
});
