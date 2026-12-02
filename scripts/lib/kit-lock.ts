// A kit's pip lock (plan "Workshop", step 1): from its pins (name==version, as pip resolved
// them) to a requirements file with the sha256 of every wheel Weemuu may install, for the
// platforms it supports. pip then installs with --only-binary :all: --require-hashes: wheels
// only (no build scripts run) and nothing that isn't exactly these files. Pure; the fetching
// is scripts/kit-lock.ts.

export interface Pin {
  name: string;
  version: string;
}

/** name==version lines; # comments and blank lines skipped. Throws on anything else. */
export function parsePins(text: string): Pin[] {
  const out: Pin[] = [];
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)==([A-Za-z0-9.+!-]+)$/.exec(line);
    if (!m) throw new Error(`line ${i + 1}: not name==version: ${raw}`);
    out.push({ name: m[1]!, version: m[2]! });
  }
  return out;
}

/** A PyPI file, as https://pypi.org/pypi/<name>/<version>/json lists it. */
export interface PypiFile {
  filename: string;
  packagetype: string;
  digests: { sha256: string };
}

/** Linux x64 and arm64, macOS arm64. */
const PLATFORM = /^(any|manylinux[0-9_]*_(x86_64|aarch64)|musllinux_[0-9_]+_(x86_64|aarch64)|macosx_[0-9_]+_(arm64|universal2))$/;

/** Whether a wheel's tags fit Python 3.12 on a platform Weemuu supports. */
export function wheelFits(filename: string): boolean {
  const m = /^(.+)-([^-]+)-([^-]+)-([^-]+)\.whl$/.exec(filename);
  if (!m) return false;
  const [, , py, abi, plat] = m;
  const pyOk = py!.split(".").some((t) => t === "cp312" || t === "py3" || (/^cp3\d+$/.test(t) && abi === "abi3"));
  const abiOk = ["cp312", "abi3", "none"].includes(abi!);
  const platOk = plat!.split(".").some((p) => PLATFORM.test(p));
  return pyOk && abiOk && platOk;
}

/** pip's requirements format: each pin with the sha256 of every wheel that fits. Throws when a pin has none. */
export function renderLock(header: string, entries: { pin: Pin; files: PypiFile[] }[]): string {
  const lines = [`# ${header}`, "# Made by scripts/kit-lock.ts; don't edit by hand."];
  for (const { pin, files } of entries) {
    const hashes = [...new Set(files.filter((f) => f.packagetype === "bdist_wheel" && wheelFits(f.filename)).map((f) => f.digests.sha256))].sort();
    if (!hashes.length) throw new Error(`${pin.name}==${pin.version} has no wheel for Python 3.12 on Linux or macOS arm64`);
    lines.push(`${pin.name}==${pin.version} \\`, ...hashes.map((h, i) => `    --hash=sha256:${h}${i < hashes.length - 1 ? " \\" : ""}`));
  }
  return `${lines.join("\n")}\n`;
}


export { condaLock } from "../../apps/crew-server/src/kits/conda.ts";
