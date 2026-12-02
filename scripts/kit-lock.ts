// Makes a kit's locks, the exact files Weemuu may install for it, each with its sha256:
// - a pip kit: apps/crew-server/kits/<kit>.pins → <kit>.lock, every wheel for Python 3.12 on
//   Linux (x64, arm64) and macOS arm64, read from PyPI;
// - a conda kit: its conda-forge packages resolved by the pinned micromamba for each platform
//   it has → <kit>.<platform>.conda (an explicit list: URL#sha256 per package).
// Run it when a kit's pins or version change. Usage: pnpm kit-lock <kit>
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONDA_SUBDIR, KITS, platformOf, type KitId, type Platform } from "../apps/crew-server/src/kits/kits.ts";
import { condaLock, parsePins, renderLock, type PypiFile } from "./lib/kit-lock.ts";
import { ROOT } from "./lib/run.ts";

const id = process.argv[2] as KitId | undefined;
if (!id || !KITS[id]) {
  console.error(`Usage: pnpm kit-lock <kit>  (one of: ${Object.keys(KITS).join(", ")})`);
  process.exit(2);
}
const kit = KITS[id];
const dir = join(ROOT, "apps", "crew-server", "kits");

if (kit.conda) {
  // The pinned micromamba for this machine, checked against its sha256.
  const here = platformOf();
  const src = here ? KITS.mamba.sources[here] : undefined;
  if (!src || !("url" in src)) throw new Error("kit-lock runs on Linux x64/arm64 or macOS arm64");
  const tmp = mkdtempSync(join(tmpdir(), "kit-lock-"));
  try {
    const res = await fetch(src.url);
    const bin = Buffer.from(await res.arrayBuffer());
    if (createHash("sha256").update(bin).digest("hex") !== src.sha256) throw new Error("micromamba isn't the pinned file");
    const mamba = join(tmp, "micromamba");
    writeFileSync(mamba, bin);
    chmodSync(mamba, 0o755);
    for (const platform of Object.keys(kit.sources) as Platform[]) {
      // A fresh cache each time, so the dry run lists every package, none taken as there.
      const root = mkdtempSync(join(tmp, "root-"));
      const out = spawnSync(mamba, ["create", "--dry-run", "--json", "--no-rc", "--override-channels", "-c", "conda-forge", "--prefix", join(root, "env"), ...kit.conda], {
        env: { PATH: process.env.PATH, MAMBA_ROOT_PREFIX: root, CONDA_SUBDIR: CONDA_SUBDIR[platform], HOME: root },
        encoding: "utf8",
        maxBuffer: 64 * 2 ** 20,
      });
      const text = out.stdout;
      const json = JSON.parse(text.slice(text.indexOf("{"))) as unknown;
      const file = `${id}.${platform}.conda`;
      const lock = condaLock(`The ${id} kit for ${platform}: ${kit.conda.join(", ")} from conda-forge.`, json);
      writeFileSync(join(dir, file), lock.text);
      console.log(`${file}: ${lock.count} packages, ${Math.round(lock.bytes / 2 ** 20)} MB to download`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
} else {
  const pins = parsePins(readFileSync(join(dir, `${id}.pins`), "utf8"));
  const entries = [];
  for (const pin of pins) {
    const res = await fetch(`https://pypi.org/pypi/${encodeURIComponent(pin.name)}/${encodeURIComponent(pin.version)}/json`);
    if (!res.ok) throw new Error(`PyPI has no ${pin.name}==${pin.version} (${res.status})`);
    const body = (await res.json()) as { urls: PypiFile[] };
    entries.push({ pin, files: body.urls });
  }
  writeFileSync(join(dir, `${id}.lock`), renderLock(`The ${id} kit, from ${id}.pins.`, entries));
  console.log(`${id}.lock: ${pins.length} packages`);
}
