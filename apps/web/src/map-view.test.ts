import { describe, expect, it } from "vitest";
import { isRuns, isServerMap, issueWords, linkServersHref, mapByServer, mapHeadline, partWords, runsHref, type MapPart } from "./map-view.ts";

describe("What runs where", () => {
  const part = (over: Partial<MapPart>): MapPart => ({ name: "api", fromRepo: true, server: { id: "s1", label: "photon01" }, service: "api", state: "running", deploy: null, issue: null, ...over });
  const map = { projectId: "scan", checkedAt: "2026-11-22T06:20:00.000Z", parts: [part({}), part({ name: "analyzer", fromRepo: false, issue: "not_in_repo" }), part({ name: "worker", server: null, service: null, state: "unknown", issue: "missing" }), part({ name: "tiles", server: { id: "s2", label: "earnest03" } })] };

  it("checks the shape", () => {
    expect(isServerMap(map)).toBe(true);
    expect(isServerMap({ ...map, parts: [{ ...part({}), issue: "odd" }] })).toBe(false);
  });

  it("groups by server, the parts no server runs last", () => {
    expect(mapByServer(map).map((g) => g.server?.label ?? null)).toEqual(["earnest03", "photon01", null]);
  });

  it("says what differs", () => {
    expect(mapHeadline(map)).toBe("2 things differ from the repo.");
    expect(mapHeadline({ ...map, parts: [part({})] })).toBe("Everything matches the repo.");
    expect(mapHeadline({ ...map, checkedAt: null })).toMatch(/No server is checked/);
    expect(issueWords(part({ name: "analyzer", fromRepo: false, issue: "not_in_repo" }))).toBe("api runs on photon01, but the repo doesn't mention it, so a redeploy won't bring it back.");
    expect(issueWords(part({ name: "worker", server: null, issue: "missing" }))).toBe("The repo has worker, but no checked server runs it.");
    expect(issueWords(part({ issue: "behind_main", deploy: { commit: "abc", behindMain: 3 } }))).toBe("api on photon01 is 3 commits behind main.");
    expect(issueWords(part({ issue: "behind_main", deploy: null }))).toBe("api on photon01 is behind main.");
    expect(issueWords(part({}))).toBeNull();
  });
});

describe("Where it runs, on Made of", () => {
  const part = (over: Partial<MapPart>): MapPart => ({ name: "api", fromRepo: true, server: { id: "s1", label: "photon01" }, service: "api", state: "running", deploy: null, issue: null, declaredIn: "docker-compose.yml", ...over });

  it("takes the architecture's runs only with the servers it was read from", () => {
    const runs = { projectId: "scan", checkedAt: null, parts: [part({ state: "unknown", server: null })], servers: [{ id: "s1", label: "earnest03", checkedAt: null }] };
    expect(isRuns(runs)).toBe(true);
    expect(isRuns({ ...runs, servers: undefined })).toBe(false);
    expect(isRuns({ ...runs, servers: [{ id: "s1" }] })).toBe(false);
  });

  it("says each part as map.html did", () => {
    expect(partWords(part({}))).toEqual({ runsAs: null, notInRepo: false, pill: { text: "Running", tone: "ok" }, deploy: null, declaredIn: "docker-compose.yml", issue: null });
    expect(partWords(part({ state: "unknown", server: null })).pill.text).toBe("Not checked");
    expect(partWords(part({ name: "worker", issue: "missing", server: null })).pill).toEqual({ text: "Not running", tone: "failed" });
    expect(partWords(part({ name: "analyzer", service: "analyzer-1", fromRepo: false, issue: "not_in_repo" }))).toMatchObject({ runsAs: "analyzer-1", notInRepo: true, pill: { text: "Differs", tone: "warn" } });
    expect(partWords(part({ deploy: { commit: "abcdef123456", behindMain: 0 } })).deploy).toBe("Deploy abcdef1 · up to date");
    expect(partWords(part({ issue: "behind_main", deploy: { commit: "abcdef123456", behindMain: 2 } }))).toMatchObject({ deploy: null, pill: { text: "Behind main" } });
  });

  it("links to the section and to linking servers", () => {
    expect(runsHref("p 1")).toBe("/project.html?id=p%201&view=architecture#runs");
    expect(linkServersHref("p1")).toBe("/new-project.html#servers/p1");
  });
});
