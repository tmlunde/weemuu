// Weemuu's tool kits (plan "Workshop"): programs a hired Weemuu may use in its runs, installed
// by Weemuu itself, never by the agent. Every download is pinned to one URL and its sha256, and
// pip installs only the hashed wheels in the kit's lock (kits/<kit>.lock, from scripts/kit-lock.ts),
// so the same versions land on any machine. Spikes on macOS and on Ubuntu 24.04 (25 Nov 2026)
// chose these versions. A platform without a build says so instead of guessing.

export type Platform = "linux-x64" | "linux-arm64" | "darwin-arm64";
export type KitId = "python" | "mamba" | "cad" | "solidcraft" | "see" | "blender" | "freecad" | "imagemagick" | "ffmpeg" | "gmsh" | "pandoc" | "tectonic" | "jq";

/** This machine, as the kits name it; null where Weemuu has no kits. */
export function platformOf(platform: NodeJS.Platform = process.platform, arch: string = process.arch): Platform | null {
  if (platform === "linux" && arch === "x64") return "linux-x64";
  if (platform === "linux" && arch === "arm64") return "linux-arm64";
  if (platform === "darwin" && arch === "arm64") return "darwin-arm64";
  return null;
}

/** One pinned download: fetched, checked against its sha256, then unpacked. */
export interface Archive {
  url: string;
  sha256: string;
  /** "bin": the download is the program itself. */
  format: "tar.gz" | "tar.xz" | "zip" | "dmg" | "bin";
  /** The folder the archive unpacks to, inside the kit's folder ("" for the folder itself). */
  root: string;
}

export interface Kit {
  id: KitId;
  label: string;
  /** What it lets a Weemuu do, for Setup and the hire page. */
  about: string;
  version: string;
  /** Roughly, on disk once installed. */
  sizeMb: number;
  /** Kits it is built on: cad is a venv of the python kit's Python. */
  needs: KitId[];
  /** How it installs on each platform; a platform not listed has no build. */
  sources: Partial<Record<Platform, Archive | { pip: string } | { conda: string }>>;
  /** conda-forge packages, for `pnpm kit-lock` to resolve into the per-platform locks. */
  conda?: string[];
  /** Programs on the agent's PATH (name → path inside the kit's folder), per platform. */
  bins: Partial<Record<Platform, Record<string, string>>>;
  /** Only Weemuu uses it (python, the base of cad); not offered to roles. */
  internal?: boolean;
  /** The role it is listed under on the Tools page (the one it is chosen for). */
  group?: string;
  /** The browser in the see kit, which look drives. */
  browser?: Partial<Record<Platform, string>>;
  /**
   * Where an agent may run its programs itself, inside its sandbox. Elsewhere Weemuu runs them
   * for it (the look tool): macOS's sandbox blocks the GPU that Blender and Chrome start with
   * (spike, 25 Nov), while Linux's runs them fine.
   */
  inSandbox: Platform[];
}

const PY = "3.12.16+20261026";
const pbs = (triple: string, sha256: string): Archive => ({
  url: `https://github.com/astral-sh/python-build-standalone/releases/download/20261026/cpython-${PY.replace("+", "%2B")}-${triple}-install_only.tar.gz`,
  sha256,
  format: "tar.gz",
  root: "python",
});
const CHROME = "158.0.8127.88";
const cft = (plat: string, sha256: string): Archive => ({
  url: `https://storage.googleapis.com/chrome-for-testing-public/${CHROME}/${plat}/chrome-headless-shell-${plat}.zip`,
  sha256,
  format: "zip",
  root: `chrome-headless-shell-${plat}`,
});
const BLENDER = "4.5.17";
const SOLIDCRAFT = "0.66.0";

/** conda's names for Weemuu's platforms. */
export const CONDA_SUBDIR: Record<Platform, string> = { "linux-x64": "linux-64", "linux-arm64": "linux-aarch64", "darwin-arm64": "osx-arm64" };

const MAMBA = "2.10.0-0";
const mambaBin = (sub: string, sha256: string): Archive => ({ url: `https://github.com/mamba-org/micromamba-releases/releases/download/${MAMBA}/micromamba-${sub}`, sha256, format: "bin", root: "micromamba" });

/**
 * A program from conda-forge, installed by micromamba (user space, no root) from an explicit
 * lock per platform (kits/<id>.<platform>.conda: every package's URL and sha256, made by
 * `pnpm kit-lock <id>`). `bins` name programs in its env/bin.
 */
function condaKit(o: { id: KitId; label: string; about: string; version: string; sizeMb: number; group: string; conda: string[]; bins: string[]; inSandbox?: Platform[]; platforms?: Platform[] }): Kit {
  const platforms = o.platforms ?? ["linux-x64", "linux-arm64", "darwin-arm64"];
  return {
    id: o.id,
    label: o.label,
    about: o.about,
    version: o.version,
    sizeMb: o.sizeMb,
    needs: ["mamba"],
    group: o.group,
    conda: o.conda,
    inSandbox: o.inSandbox ?? platforms,
    sources: Object.fromEntries(platforms.map((p) => [p, { conda: `${o.id}.${p}.conda` }])),
    bins: Object.fromEntries(platforms.map((p) => [p, Object.fromEntries(o.bins.map((b) => [b, `env/bin/${b}`]))])),
  };
}

export const KITS: Record<KitId, Kit> = {
  python: {
    id: "python",
    label: "Python 3.12",
    about: "The Python the other kits run on, so no machine needs its own.",
    version: PY,
    sizeMb: 230,
    needs: [],
    internal: true,
    inSandbox: [],
    sources: {
      "linux-x64": pbs("x86_64-unknown-linux-gnu", "6a79e922e50006b601f29e688407659da1c2b86ebcd4e9c7254cf234be8b89de"),
      "linux-arm64": pbs("aarch64-unknown-linux-gnu", "a945427411dc6851a1393533b74a4a1ac434321ae397f2ec69897a9b4fde032b"),
      "darwin-arm64": pbs("aarch64-apple-darwin", "fbf4afef53c2a6b72bb741bc06d5671a9dfaf87bd84e5aa73ac9b3d0d589f14e"),
    },
    // Not put on agents' PATH (it is internal): listed so an install is checked to have it.
    bins: { "linux-x64": { "python3.12": "python/bin/python3" }, "linux-arm64": { "python3.12": "python/bin/python3" }, "darwin-arm64": { "python3.12": "python/bin/python3" } },
  },
  cad: {
    id: "cad",
    label: "CAD",
    about: "Parametric 3D models in code (CadQuery 2.8): STEP and STL files, drawings and renders (VTK 9.6). Its Python also drives SolidCraft.",
    version: "2.8.0-2",
    sizeMb: 1800,
    needs: ["python"],
    group: "industrial_designer",
    inSandbox: ["linux-x64", "linux-arm64", "darwin-arm64"],
    sources: { "linux-x64": { pip: "cad.lock" }, "linux-arm64": { pip: "cad.lock" }, "darwin-arm64": { pip: "cad.lock" } },
    bins: {
      "linux-x64": { python: "venv/bin/python", python3: "venv/bin/python" },
      "linux-arm64": { python: "venv/bin/python", python3: "venv/bin/python" },
      "darwin-arm64": { python: "venv/bin/python", python3: "venv/bin/python" },
    },
  },
  solidcraft: {
    id: "solidcraft",
    label: "SolidCraft",
    about: "Parametric 3D CAD driven from Python (SolidCraft 0.66): named parameters, measured as it builds, STEP and STL, pictures of the part.",
    version: `${SOLIDCRAFT}-1`,
    sizeMb: 450,
    // The cad kit's Python carries the solidcraft package (cad.pins); this kit is its engine,
    // solidcraft-cli, which the package runs headless. The run names it (SOLIDCRAFT_CLI) and
    // turns the package's own download off (hire/runconfig.ts), so only this pinned build runs.
    needs: ["cad"],
    group: "industrial_designer",
    // Spike 17 Dec: runs in the macOS sandbox, its pictures drawn by the CPU when the GPU is
    // blocked, nothing written outside the run's folders. Linux not tried yet, so no build there.
    inSandbox: ["darwin-arm64"],
    sources: {
      "darwin-arm64": {
        url: `https://github.com/tangency-labs/solidcraft/releases/download/v${SOLIDCRAFT}/solidcraft-${SOLIDCRAFT}-macos-aarch64.dmg`,
        sha256: "e6d7540f79c5afd00178169dffc54c3b6635bc9ff1297cc36801f039c4371b98",
        format: "dmg",
        root: "SolidCraft.app",
      },
    },
    bins: { "darwin-arm64": { "solidcraft-cli": "SolidCraft.app/Contents/MacOS/solidcraft-cli" } },
  },
  see: {
    id: "see",
    label: "See your work",
    about: "look: pictures of a page, a built app or a 3D model the Weemuu made: tapped through at phone or big-screen size, with real data, to check it before handing it in.",
    // The browser's version, then look.py's: bump the last part when look.py changes.
    version: `${CHROME}-3`,
    sizeMb: 290,
    browser: { "linux-x64": "chrome-headless-shell-linux64/chrome-headless-shell", "darwin-arm64": "chrome-headless-shell-mac-arm64/chrome-headless-shell" },
    // Its zip is unpacked with the python kit (servers often lack unzip).
    needs: ["python"],
    group: "designer",
    // look runs in the agent's sandbox on Linux; macOS's blocks the browser (spike, 25 Nov).
    inSandbox: ["linux-x64"],
    sources: {
      "linux-x64": cft("linux64", "63401333cc587645bfaeea7f0c90958b327d249251e23954a47f30112ca23d5b"),
      "darwin-arm64": cft("mac-arm64", "69320f6869c4defbbdac8b8fa83aef65dc63975e83bbd06899b75dbea5c464b3"),
    },
    // look (kits/look.py, written in at install) is the one program agents run.
    bins: { "linux-x64": { look: "look" }, "darwin-arm64": { look: "look" } },
  },
  blender: {
    id: "blender",
    label: "Blender",
    about: "3D scenes, materials, renders and animation from a script, without a screen (Blender 4.5 LTS).",
    version: BLENDER,
    sizeMb: 1200,
    needs: [],
    group: "industrial_designer",
    inSandbox: ["linux-x64"],
    sources: {
      "linux-x64": {
        url: `https://download.blender.org/release/Blender4.5/blender-${BLENDER}-linux-x64.tar.xz`,
        sha256: "b7d09d1aa7c346fed1e56390e815dbf1589d47324734fbad9e2007fe75ca0b8d",
        format: "tar.xz",
        root: `blender-${BLENDER}-linux-x64`,
      },
      "darwin-arm64": {
        url: `https://download.blender.org/release/Blender4.5/blender-${BLENDER}-macos-arm64.dmg`,
        sha256: "42e93c32d8c7a2eff057139de332fbab029ba21d08163b14269e7c342163e406",
        format: "dmg",
        root: "Blender.app",
      },
    },
    bins: {
      "linux-x64": { blender: `blender-${BLENDER}-linux-x64/blender` },
      "darwin-arm64": { blender: "Blender.app/Contents/MacOS/Blender" },
    },
  },

  mamba: {
    id: "mamba",
    label: "micromamba",
    about: "Installs programs from conda-forge for the other kits, in user space.",
    version: MAMBA,
    sizeMb: 20,
    needs: [],
    internal: true,
    inSandbox: [],
    sources: {
      "linux-x64": mambaBin("linux-64", "701f39c06f8e6a670a0e186c8479b9e5c0502a2f0cda6cef65d83bdd2875e8bd"),
      "linux-arm64": mambaBin("linux-aarch64", "3bb56786e21b9b24024f599fe9185b4a59dc3f9f59937a42311ee583adbbb23c"),
      "darwin-arm64": mambaBin("osx-arm64", "c547639f5caf742236641c362746abb4a3505774753ecd08fe341643670c4c01"),
    },
    bins: { "linux-x64": { micromamba: "micromamba" }, "linux-arm64": { micromamba: "micromamba" }, "darwin-arm64": { micromamba: "micromamba" } },
  },
  freecad: condaKit({ id: "freecad", label: "FreeCAD", about: "Assemblies, sheet metal and technical drawings, from a script without a screen (FreeCADCmd).", version: "1-1", sizeMb: 2200, group: "industrial_designer", conda: ["freecad"], bins: ["FreeCADCmd"], inSandbox: ["linux-x64", "linux-arm64"] }),
  gmsh: condaKit({ id: "gmsh", label: "gmsh", about: "Meshes for strength and flow simulations, from STEP files.", version: "1-1", sizeMb: 300, group: "industrial_designer", conda: ["gmsh"], bins: ["gmsh"] }),
  ffmpeg: condaKit({ id: "ffmpeg", label: "ffmpeg", about: "Turns rendered frames into a video, and trims and converts video.", version: "1-1", sizeMb: 150, group: "industrial_designer", conda: ["ffmpeg"], bins: ["ffmpeg", "ffprobe"] }),
  imagemagick: condaKit({ id: "imagemagick", label: "ImageMagick", about: "Resizes, crops and combines pictures; contact sheets of design versions.", version: "1-1", sizeMb: 150, group: "designer", conda: ["imagemagick"], bins: ["magick"] }),
  pandoc: condaKit({ id: "pandoc", label: "Pandoc", about: "Turns docs into PDF, Word and web pages.", version: "1-1", sizeMb: 200, group: "writer", conda: ["pandoc"], bins: ["pandoc"] }),
  tectonic: condaKit({ id: "tectonic", label: "Tectonic (LaTeX)", about: "Typesets papers and manuals with formulas, to PDF.", version: "1-1", sizeMb: 100, group: "writer", conda: ["tectonic"], bins: ["tectonic"] }),
  jq: condaKit({ id: "jq", label: "jq and yq", about: "Reads and reshapes JSON and YAML, such as Weemuu's read-only server checks.", version: "1-1", sizeMb: 20, group: "ops", conda: ["jq", "go-yq"], bins: ["jq", "yq"] }),
};

/** The kits a role may be given, in the order Setup lists them. */


export const OFFERED: KitId[] = ["cad", "solidcraft", "see", "blender", "freecad", "gmsh", "ffmpeg", "imagemagick", "pandoc", "tectonic", "jq"];

/** Whether a kit has a build for this platform (and so do the kits it needs). */
export function supported(kit: Kit, platform: Platform | null): boolean {
  return platform !== null && kit.sources[platform] !== undefined && kit.needs.every((n) => supported(KITS[n], platform));
}

/** The kit's own folder name: its id and version, so a new version installs beside the old. */
export const kitFolder = (kit: Kit) => `${kit.id}@${kit.version}`;
