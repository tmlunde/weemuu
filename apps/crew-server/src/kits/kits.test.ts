import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { KITS, OFFERED, kitFolder, platformOf, supported } from "./kits.ts";

describe("platformOf", () => {
  it("names the machines Weemuu has kits for, and only those", () => {
    expect(platformOf("linux", "x64")).toBe("linux-x64");
    expect(platformOf("linux", "arm64")).toBe("linux-arm64");
    expect(platformOf("darwin", "arm64")).toBe("darwin-arm64");
    expect(platformOf("darwin", "x64")).toBeNull();
    expect(platformOf("win32", "x64")).toBeNull();
  });
});

describe("the kits", () => {
  it("pin every download to an https URL and a sha256, and unpack to a named folder", () => {
    for (const kit of Object.values(KITS))
      for (const s of Object.values(kit.sources)) {
        if ("pip" in s || "conda" in s) continue;
        expect(s.url).toMatch(/^https:\/\//);
        expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(s.root).not.toMatch(/(^\/|\.\.)/);
      }
  });

  it("put programs on PATH only from inside the kit's own folder", () => {
    for (const kit of Object.values(KITS))
      for (const bins of Object.values(kit.bins)) for (const rel of Object.values(bins)) expect(rel).not.toMatch(/(^\/|\.\.)/);
  });

  it("say plainly where there's no build: Blender and the browser have none for Linux on arm", () => {
    expect(supported(KITS.cad, "linux-arm64")).toBe(true);
    expect(supported(KITS.see, "linux-arm64")).toBe(false);
    expect(supported(KITS.blender, "linux-arm64")).toBe(false);
    expect(supported(KITS.cad, null)).toBe(false);
    expect(OFFERED).toEqual(["cad", "solidcraft", "see", "blender", "freecad", "gmsh", "ffmpeg", "imagemagick", "pandoc", "tectonic", "jq"]);
  });

  it("keep each version in its own folder, so an update installs beside the old one", () => {
    expect(kitFolder(KITS.blender)).toBe("blender@4.5.17");
  });

  it("have a lock with hashes for every pin of the cad kit", () => {
    const dir = join(import.meta.dirname, "..", "..", "kits");
    const pins = readFileSync(join(dir, "cad.pins"), "utf8").split("\n").filter((l) => /^[a-z]/i.test(l));
    const lock = readFileSync(join(dir, "cad.lock"), "utf8");
    for (const p of pins) expect(lock).toContain(`${p} \\\n    --hash=sha256:`);
    expect(pins).toContain("cadquery==2.8.0");
    expect(pins).toContain("solidcraft==0.66.0");
  });

  it("give SolidCraft's engine at the same version as the cad kit's solidcraft package, on the Mac only so far", () => {
    const dir = join(import.meta.dirname, "..", "..", "kits");
    const pin = readFileSync(join(dir, "cad.pins"), "utf8").match(/^solidcraft==(\S+)$/m)?.[1];
    expect(KITS.solidcraft.version.startsWith(`${pin}-`)).toBe(true);
    expect(KITS.solidcraft.needs).toEqual(["cad"]);
    expect(supported(KITS.solidcraft, "darwin-arm64")).toBe(true);
    expect(supported(KITS.solidcraft, "linux-x64")).toBe(false);
    expect(KITS.solidcraft.bins["darwin-arm64"]).toEqual({ "solidcraft-cli": "SolidCraft.app/Contents/MacOS/solidcraft-cli" });
  });
});

describe("conda kits", () => {
  it("have a lock for every platform they list, each an explicit list of hashed conda-forge packages", () => {
    const dir = join(import.meta.dirname, "..", "..", "kits");
    for (const kit of Object.values(KITS))
      for (const s of Object.values(kit.sources)) {
        if (!("conda" in s)) continue;
        const lock = readFileSync(join(dir, s.conda), "utf8");
        expect(lock).toContain("@EXPLICIT");
        for (const line of lock.split("\n").filter((l) => l.startsWith("https://"))) expect(line).toMatch(/^https:\/\/conda\.anaconda\.org\/conda-forge\/\S+#sha256:[0-9a-f]{64}$/);
      }
  });

  it("come through micromamba, pinned by sha256, and put only their own programs on PATH", () => {
    for (const id of ["freecad", "gmsh", "ffmpeg", "imagemagick", "pandoc", "tectonic", "jq"] as const) {
      expect(KITS[id].needs).toEqual(["mamba"]);
      for (const bins of Object.values(KITS[id].bins)) for (const rel of Object.values(bins)) expect(rel).toMatch(/^env\/bin\/[A-Za-z]+$/);
    }
    expect(KITS.mamba.internal).toBe(true);
    expect(supported(KITS.freecad, "linux-arm64")).toBe(true);
  });
});
