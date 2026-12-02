import { describe, expect, it } from "vitest";
import { planSandbox } from "./sandbox.ts";

const URL = "https://github.com/tmlunde/crew-sandbox.git";
const ROOT = "/srv/crew";
const DIR = "/home/ann/.local/share/crew/crew-sandbox";
const clone = (fetchUrls = [URL], more: Partial<{ remotes: string[]; pushUrls: string[] }> = {}) => ({ remotes: ["origin"], fetchUrls, pushUrls: fetchUrls, ...more });

describe("pnpm sandbox", () => {
  it("clones crew-sandbox into a missing or empty folder", () => {
    expect(planSandbox({ dir: DIR, url: URL, found: "missing", repoRoot: ROOT })).toEqual({ do: "clone", args: ["clone", URL, DIR] });
    expect(planSandbox({ dir: DIR, url: URL, found: "empty", repoRoot: ROOT })).toEqual({ do: "clone", args: ["clone", URL, DIR] });
  });

  it("fetches into a clone that's already there, leaving its working tree alone", () => {
    expect(planSandbox({ dir: DIR, url: URL, found: clone(["git@github.com:tmlunde/crew-sandbox.git"]), repoRoot: ROOT })).toEqual({
      do: "fetch",
      args: ["-C", DIR, "fetch", "--prune", "origin"],
    });
  });

  it("never puts the sandbox inside Weemuu's repo, or around it", () => {
    expect(planSandbox({ dir: "/srv/crew/.data/crew-sandbox", url: URL, found: "missing", repoRoot: ROOT })).toMatchObject({ do: "refuse", why: expect.stringContaining("inside Weemuu's folder") });
    expect(planSandbox({ dir: "/srv", url: URL, found: "missing", repoRoot: ROOT })).toMatchObject({ do: "refuse" });
  });

  it("refuses any other repo, and never touches a folder it didn't make", () => {
    expect(planSandbox({ dir: DIR, url: "https://github.com/example-org/photon-scan.git", found: "missing", repoRoot: ROOT })).toEqual({
      do: "refuse",
      why: "CREW_SANDBOX_REPO is https://github.com/example-org/photon-scan.git. Agents only work on tmlunde/crew-sandbox, so that's the only repo pnpm sandbox clones.",
    });
    expect(planSandbox({ dir: DIR, url: URL, found: clone(["https://github.com/example-org/photon-map.git"]), repoRoot: ROOT })).toMatchObject({ do: "refuse", why: expect.stringContaining("photon-map") });
    expect(planSandbox({ dir: DIR, url: URL, found: clone([URL], { pushUrls: ["git@github.com:example-org/photon-scan.git"] }), repoRoot: ROOT })).toMatchObject({ do: "refuse", why: expect.stringContaining("photon-scan") });
    expect(planSandbox({ dir: DIR, url: URL, found: clone([URL], { remotes: ["origin", "up"] }), repoRoot: ROOT })).toMatchObject({ do: "refuse", why: expect.stringContaining("other remotes") });
    expect(planSandbox({ dir: DIR, url: URL, found: { remotes: [], fetchUrls: [], pushUrls: [] }, repoRoot: ROOT })).toMatchObject({ do: "refuse", why: expect.stringContaining("no origin") });
    expect(planSandbox({ dir: DIR, url: URL, found: "not_git", repoRoot: ROOT })).toMatchObject({ do: "refuse", why: expect.stringContaining("isn't empty") });
  });
});
