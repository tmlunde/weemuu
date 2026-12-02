import { describe, expect, it } from "vitest";
import { parsePins, renderLock, wheelFits } from "./kit-lock.ts";

describe("kit locks", () => {
  it("read name==version pins and refuse anything looser", () => {
    expect(parsePins("# c\ncadquery==2.8.0\n\nvtk==9.6.2  # note\n")).toEqual([{ name: "cadquery", version: "2.8.0" }, { name: "vtk", version: "9.6.2" }]);
    expect(() => parsePins("vtk>=9")).toThrow(/line 1/);
  });

  it("take wheels for Python 3.12 on Linux x64/arm64 and macOS arm64, and nothing else", () => {
    expect(wheelFits("vtk-9.6.2-cp312-cp312-manylinux_2_17_x86_64.manylinux2014_x86_64.whl")).toBe(true);
    expect(wheelFits("vtk-9.6.2-cp312-cp312-macosx_11_0_arm64.whl")).toBe(true);
    expect(wheelFits("ezdxf-1.4-py3-none-any.whl")).toBe(true);
    expect(wheelFits("cryptography-46-cp311-abi3-manylinux_2_34_aarch64.whl")).toBe(true);
    expect(wheelFits("vtk-9.6.2-cp313-cp313-manylinux_2_17_x86_64.whl")).toBe(false);
    expect(wheelFits("vtk-9.6.2-cp312-cp312-win_amd64.whl")).toBe(false);
    expect(wheelFits("vtk-9.6.2-cp312-cp312-macosx_10_10_x86_64.whl")).toBe(false);
    expect(wheelFits("vtk-9.6.2.tar.gz")).toBe(false);
  });

  it("list every fitting wheel's hash, and refuse a pin with none", () => {
    const f = (filename: string, sha256: string) => ({ filename, packagetype: filename.endsWith(".whl") ? "bdist_wheel" : "sdist", digests: { sha256 } });
    const lock = renderLock("t", [{ pin: { name: "a", version: "1" }, files: [f("a-1-py3-none-any.whl", "bb"), f("a-1.tar.gz", "cc"), f("a-1-cp312-cp312-macosx_11_0_arm64.whl", "aa")] }]);
    expect(lock).toContain("a==1 \\\n    --hash=sha256:aa \\\n    --hash=sha256:bb\n");
    expect(lock).not.toContain("cc");
    expect(() => renderLock("t", [{ pin: { name: "a", version: "1" }, files: [f("a-1.tar.gz", "cc")] }])).toThrow(/no wheel/);
  });
});

describe("conda locks", async () => {
  const { condaLock } = await import("./kit-lock.ts");
  const pkg = (name: string, sha = "a".repeat(64)) => ({ url: `https://conda.anaconda.org/conda-forge/linux-64/${name}-1-0.conda`, sha256: sha, size: 1024 * 1024 });
  it("list every package to fetch with its sha256, sorted, as an explicit file", () => {
    const l = condaLock("h", { success: true, actions: { FETCH: [pkg("b"), pkg("a")] } });
    expect(l.text).toBe(`# h\n# Made by scripts/kit-lock.ts; don't edit by hand.\n@EXPLICIT\n${pkg("a").url}#sha256:${"a".repeat(64)}\n${pkg("b").url}#sha256:${"a".repeat(64)}\n`);
    expect([l.count, l.bytes]).toEqual([2, 2 * 1024 * 1024]);
  });
  it("refuse a failed solve, an empty one, another channel or a missing hash", () => {
    expect(() => condaLock("h", { success: false, solver_problems: ["unsupported request"] })).toThrow(/couldn't solve/);
    expect(() => condaLock("h", { success: true, actions: { FETCH: [] } })).toThrow(/nothing/);
    expect(() => condaLock("h", { success: true, actions: { FETCH: [{ ...pkg("a"), url: "https://evil.example/a.conda" }] } })).toThrow(/not a hashed conda-forge/);
    expect(() => condaLock("h", { success: true, actions: { FETCH: [pkg("a", "x")] } })).toThrow(/not a hashed conda-forge/);
  });
});
