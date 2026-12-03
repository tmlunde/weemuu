import { describe, expect, it } from "vitest";
import { asOnboarded, createBody, defaultKeeper, mergeRepos, isLinkedServers, isOnboarding, keeperChoices, nameFromRepo, onboardingError, overall, runsPage, stepLine, type Onboarding, type OnboardingStep } from "./onboarding-view.ts";

const step = (id: OnboardingStep["id"], state: OnboardingStep["state"], reason: string | null = null): OnboardingStep => ({ id, state, reason, at: null });
const ob = (...steps: OnboardingStep[]): Onboarding => ({ projectId: "forecast", steps, projectHref: "/projects/forecast" });
const OFF = "The project is Off: nobody reads it. Set it to Read or more and this goes on by itself.";

describe("onboarding shapes", () => {
  it("accepts crew-server's onboarding only: clone, scan, servers, server map", () => {
    const o = ob(step("clone", "done"), step("scan", "running"), step("servers", "todo", "Link the servers it runs on, or skip it."), step("server_map", "todo"));
    expect(isOnboarding(o)).toBe(true);
    expect(asOnboarded({ projectId: "forecast", onboarding: o })).toEqual({ projectId: "forecast", onboarding: o });
    expect(isOnboarding({ ...o, steps: [{ ...step("clone", "done"), state: "maybe" }] })).toBe(false);
    // The read-yes step is gone: the level picked on Create is the yes.
    expect(isOnboarding({ ...o, steps: [{ ...step("clone", "done"), id: "read" }] })).toBe(false);
    expect(asOnboarded({ projectId: "forecast" })).toBeNull();
    expect(isOnboarding({ ...o, repos: ["octo/hello"], keepers: { architecture: { agentId: "a1", name: "Duuni" }, designs: null } })).toBe(true);
    expect(isOnboarding({ ...o, keepers: { designs: { name: "Feeni" } } })).toBe(false);
    expect(isOnboarding({ ...o, designFiles: 3 })).toBe(true);
    expect(isOnboarding({ ...o, designFiles: -1 })).toBe(false);
  });

  it("takes the linked servers without per-role levels", () => {
    const linked = { servers: [{ connection: { id: "s1", label: "earnest03", config: { host: "203.0.113.7", user: "weemuu" }, status: "ok", kind: "server" }, roles: [], checks: true, deployDirs: ["/srv/scan"] }], suggestions: [] };
    expect(isLinkedServers(linked)).toBe(true);
    expect(isLinkedServers({ ...linked, servers: [{ ...linked.servers[0], checks: "yes" }] })).toBe(false);
    expect(isLinkedServers({ servers: [] })).toBe(false);
  });
});

describe("the New project wizard", () => {
  it("offers the team as keepers, by role in words or as an id", () => {
    const c = keeperChoices([
      { id: "a1", name: "Duuni", role: "Tech Lead" },
      { id: "a2", name: "Feeni", role: "Designer" },
    ]);
    expect(c.map((x) => x.name)).toEqual(["Duuni", "Feeni"]);
    expect(defaultKeeper(c, "tech_lead")).toBe("a1");
    expect(defaultKeeper(c, "designer")).toBe("a2");
    expect(defaultKeeper(c, "writer")).toBeNull();
  });

  it("sends the level, and keepers and the main project only when picked", () => {
    expect(createBody({ connectionId: "gh", repos: ["a/b"], name: " Scan ", brandId: "", architecture: "", designs: "", access: "read" })).toEqual({ connectionId: "gh", repos: ["a/b"], name: "Scan", access: "read" });
    expect(createBody({ connectionId: "gh", repos: ["a/b"], name: "Scan", brandId: "b1", architecture: "a1", designs: "", access: "off" })).toEqual({ connectionId: "gh", repos: ["a/b"], name: "Scan", brandId: "b1", keepers: { architecture: "a1" }, access: "off" });
    // A repo through a token (repos on other accounts) names its connection; one through connectionId doesn't.
    expect(createBody({ connectionId: "app", via: { "me/a": "app", "josue/topp3": "tok" }, repos: ["me/a", "josue/topp3"], name: "Topp3", brandId: "", architecture: "", designs: "", access: "read" }).repoConnections).toEqual({ "josue/topp3": "tok" });
    expect(createBody({ connectionId: "app", via: { "me/a": "app" }, repos: ["me/a"], name: "A", brandId: "", architecture: "", designs: "", access: "read" }).repoConnections).toBeUndefined();
  });

  it("names the project from its first repo", () => {
    expect(nameFromRepo("brightframe/reports-api")).toBe("Reports api");
    expect(nameFromRepo("octo/hello_world.js")).toBe("Hello world js");
  });

  it("says each step with words, the reason when it failed or waits, and a skipped server step as skipped", () => {
    expect(stepLine(step("clone", "running"))).toEqual({ label: "Copy the repos from GitHub", state: "Working…", tone: "testing", reason: null });
    expect(stepLine(step("server_map", "done", "It runs from git: no server to link or map."))).toEqual({ label: "Map what runs where on the servers", state: "Not needed", tone: "none", reason: "It runs from git: no server to link or map." });
    expect(stepLine(step("clone", "failed", "photon/broken: GitHub said no"))).toMatchObject({ state: "Didn't work", tone: "failed", reason: "photon/broken: GitHub said no" });
    expect(stepLine(step("clone", "todo", OFF))).toMatchObject({ state: "Not yet", reason: OFF });
    expect(stepLine(step("servers", "todo"))).toMatchObject({ state: "Skipped", reason: "Link servers any time from the project." });
    expect(stepLine(step("server_map", "todo"))).toMatchObject({ label: "Map what runs where on the servers", state: "Not yet", reason: expect.stringMatching(/Check this server/) });
    expect(stepLine(step("server_map", "todo", "Waiting for a check of a linked server (Servers › Check now)."))).toMatchObject({ reason: "Waiting for a check of a linked server (Servers › Check now)." });
  });

  it("tells where onboarding stands: Off waits, done once copied and read", () => {
    expect(overall(ob(step("clone", "todo", OFF), step("scan", "todo"), step("servers", "todo"), step("server_map", "todo")))).toBe("off");
    expect(overall(ob(step("clone", "todo"), step("scan", "todo")))).toBe("working");
    expect(overall(ob(step("clone", "done"), step("scan", "running")))).toBe("working");
    expect(overall(ob(step("clone", "failed", "no"), step("scan", "todo")))).toBe("failed");
    expect(overall(ob(step("clone", "done"), step("scan", "done"), step("servers", "todo"), step("server_map", "todo")))).toBe("done");
  });

  it("links What runs where to Made of's section", () => {
    expect(runsPage("p1")).toBe("/project.html?id=p1&view=architecture#runs");
  });

  it("says errors in plain words, a refusal's own first", () => {
    expect(onboardingError(409, { error: "repo_taken", field: "repos", message: "photon/scan is in another project already." })).toBe("photon/scan is in another project already.");
    expect(onboardingError(409, { error: "repo_taken" })).toMatch(/another project/);
    expect(onboardingError(400, { error: "not_github", field: "connectionId" })).toMatch(/Connect GitHub/);
    expect(onboardingError(400, { error: "bad_input", field: "access" })).toMatch(/Off, Read, Work or Ship/);
    expect(onboardingError(400, { error: "bad_input", field: "deployDirs" })).toMatch(/full paths/);
    expect(onboardingError(404, { error: "not_found" })).toMatch(/can't find that/);
    expect(onboardingError(0, null)).toMatch(/can't reach/);
  });
});

describe("New project: the repos of every GitHub connection", () => {
  it("lists the app's first, then a token's, a repo both see once: through the one that shares it", () => {
    const got = mergeRepos([
      { connectionId: "app", repos: [{ fullName: "me/a", allowed: true }, { fullName: "me/b", allowed: false }] },
      { connectionId: "tok", repos: [{ fullName: "Me/A", allowed: true }, { fullName: "me/b", allowed: true }, { fullName: "josue/topp3", allowed: true }] },
    ]);
    expect(got.map((r) => `${r.fullName}@${r.connectionId}`)).toEqual(["me/a@app", "me/b@tok", "josue/topp3@tok"]);
  });
});
