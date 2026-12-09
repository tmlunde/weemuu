// The GitHub app's write side, for the hand-over: a token for one repo that may push and open
// pull requests, and the pull request itself. GitHub is a fake and so is the connection store;
// the app's key is made here, at run time.
import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Secret } from "../secret.ts";
import { GitHubError, type Fetch } from "./github.ts";
import { appManifest, CI_READ, createGitHubApp, EMPTY_SUITE_GRACE_MS, WRITE } from "./github-app.ts";
import type { LeanConnectionView } from "../lean/connections.ts";

const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }).toString();

const view: LeanConnectionView = {
  id: "conn1",
  kind: "github",
  provider: "github_app",
  label: "GitHub app (weemuu-a1b2c3)",
  config: { method: "app", appId: 4242, slug: "weemuu-a1b2c3", installationId: 77 },
  roles: ["tech_lead"],
  roleLevels: { tech_lead: "write" },
  repos: ["octo/crew-sandbox"],
  merging: {},
  noCi: {},
  grants: [],
  secretHint: null,
  status: "ok",
  statusReason: null,
  readable: true,
  testedAt: null,
  lastUsedAt: null,
  createdAt: "2026-11-23T00:00:00Z",
  updatedAt: "2026-11-23T00:00:00Z",
};

type Reply = { status: number; body?: unknown };

function setup(o: { grants?: "read" | "write"; pulls?: (method: string, path: string, body: unknown) => Reply } = {}) {
  const clock = Date.parse("2026-11-23T12:00:00Z");
  const asked: { method: string; path: string; body: unknown; auth: string }[] = [];
  const statuses: string[] = [];
  let n = 0;
  const gh: Fetch = async (url, init) => {
    const path = url.replace("https://api.github.com", "");
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    asked.push({ method, path, body, auth: init.headers.authorization ?? "" });
    const json = (r: Reply) => ({ status: r.status, json: async () => r.body ?? null });
    if (method === "POST" && path === "/app/installations/77/access_tokens") {
      const perms = (body as { permissions: Record<string, string> }).permissions;
      // GitHub's answer when a token asks for more than the installation was granted.
      if ((o.grants ?? "write") === "read" && Object.values(perms).includes("write")) return json({ status: 422, body: { message: "The permissions requested are not granted to this installation." } });
      return json({ status: 201, body: { token: `ghs_fake_${++n}`, expires_at: new Date(clock + 60 * 60_000).toISOString() } });
    }
    if ((path.startsWith("/repos/octo/crew-sandbox/pulls") || path.startsWith("/repos/octo/crew-sandbox/commits") || path.startsWith("/repos/octo/crew-sandbox/branches") || path.startsWith("/repos/octo/crew-sandbox/contents")) && o.pulls) return json(o.pulls(method, path, body));
    return json({ status: 404 });
  };
  const app = createGitHubApp({
    connections: {
      add: async () => view,
      get: async () => view,
      list: async () => [view],
      forOwner: async () => ({ secret: new Secret(pem), connection: view }),
      updateConfig: async () => view,
      setStatus: async (_id, s) => (statuses.push(s), view),
      setRepos: async () => view,
    },
    fetch: gh,
    now: () => clock,
  });
  return { app, asked, statuses };
}

const tokenAsks = (asked: { method: string; path: string; body: unknown }[]) => asked.filter((a) => a.path.endsWith("/access_tokens")).map((a) => a.body);

describe("GitHub app, merge side (S8)", () => {
  it("reads CI with a token that may only read checks and statuses", async () => {
    const { app, asked } = setup({
      pulls: () => ({ status: 404 }),
    });
    await expect(app.ci(view, "octo/crew-sandbox", "a".repeat(40))).rejects.toMatchObject({ code: "not_found" });
    expect(tokenAsks(asked)).toEqual([{ repositories: ["crew-sandbox"], permissions: CI_READ }]);
  });

  it("reads every page of check runs, the check suites and the statuses (M3)", async () => {
    const sha = "a".repeat(40);
    const at = `/repos/octo/crew-sandbox/commits/${sha}`;
    const passed = (i: number) => ({ name: `job ${i}`, status: "completed", conclusion: "success" });
    const { app, asked } = setup({
      pulls: (_m, path) => {
        if (path === `${at}/check-runs?per_page=100&page=1`) return { status: 200, body: { total_count: 101, check_runs: Array.from({ length: 100 }, (_, i) => passed(i)) } };
        if (path === `${at}/check-runs?per_page=100&page=2`) return { status: 200, body: { total_count: 101, check_runs: [{ name: "e2e", status: "completed", conclusion: "failure" }] } };
        if (path === `${at}/check-suites?per_page=100&page=1`) return { status: 200, body: { total_count: 1, check_suites: [{ status: "completed", conclusion: "failure", app: { name: "GitHub Actions" } }] } };
        if (path === `${at}/status?per_page=100`) return { status: 200, body: { statuses: [] } };
        return { status: 404 };
      },
    });
    expect(await app.ci(view, "octo/crew-sandbox", sha)).toMatchObject({ state: "failed", failing: ["e2e", "GitHub Actions (suite)"], count: 102 });
    expect(asked.filter((a) => a.path.startsWith(at)).map((a) => a.path.slice(at.length))).toEqual(["/check-runs?per_page=100&page=1", "/check-runs?per_page=100&page=2", "/check-suites?per_page=100&page=1", "/status?per_page=100"]);
  });

  const suitesOnly = (suites: unknown[], runs: unknown[] = []) => {
    const sha = "a".repeat(40);
    const at = `/repos/octo/crew-sandbox/commits/${sha}`;
    const { app } = setup({
      pulls: (_m, path) => {
        if (path.startsWith(`${at}/check-runs`)) return { status: 200, body: { total_count: runs.length, check_runs: runs } };
        if (path.startsWith(`${at}/check-suites`)) return { status: 200, body: { total_count: suites.length, check_suites: suites } };
        if (path === `${at}/status?per_page=100`) return { status: 200, body: { statuses: [] } };
        return { status: 404 };
      },
    });
    return app.ci(view, "octo/crew-sandbox", sha);
  };
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

  it("a queued check suite with no runs yet is still running, not no CI (M3)", async () => {
    expect(await suitesOnly([{ status: "queued", conclusion: null, latest_check_runs_count: 0, created_at: ago(60_000), app: { name: "GitHub Actions" } }])).toMatchObject({ state: "pending", pending: ["GitHub Actions (suite)"] });
    // Without a creation time Weemuu can't tell how long it has waited: still running.
    expect(await suitesOnly([{ status: "queued", conclusion: null, app: { name: "GitHub Actions" } }])).toMatchObject({ state: "pending" });
  });

  it("a suite still queued with no runs past the grace is an app that runs nothing, and doesn't count (WEEM-1)", async () => {
    const idle = (name: string) => ({ status: "queued", conclusion: null, latest_check_runs_count: 0, created_at: ago(EMPTY_SUITE_GRACE_MS + 1000), app: { name } });
    const actions = { status: "completed", conclusion: "success", latest_check_runs_count: 1, created_at: ago(20 * 60_000), app: { name: "GitHub Actions" } };
    const ci = await suitesOnly([idle("AWS Amplify (eu-north-1)"), idle("Claude"), idle("Weemuu 47e5ae"), actions], [{ name: "check", status: "completed", conclusion: "success" }]);
    expect(ci).toMatchObject({ state: "passed", pending: [], failing: [], count: 2 });
    // Only idle suites and nothing else is no CI, never passed.
    expect(await suitesOnly([idle("Claude")])).toMatchObject({ state: "none", count: 0 });
  });

  it("a suite with runs still counts, however old it is", async () => {
    const old = { status: "in_progress", conclusion: null, latest_check_runs_count: 3, created_at: ago(60 * 60_000), app: { name: "GitHub Actions" } };
    expect(await suitesOnly([old])).toMatchObject({ state: "pending", pending: ["GitHub Actions (suite)"] });
  });

  it("merges at exactly one sha with a merge commit, and nothing else", async () => {
    const { app, asked } = setup({ pulls: (method, path) => (method === "PUT" && path === "/repos/octo/crew-sandbox/pulls/52/merge" ? { status: 200, body: { merged: true, sha: "c".repeat(40) } } : { status: 404 }) });
    const r = await app.mergePullRequest(view, "octo/crew-sandbox", 52, "a".repeat(40), "PHO-21: Upload health (#52)");
    expect(r).toEqual({ mergeCommit: "c".repeat(40) });
    const put = asked.filter((a) => a.method === "PUT");
    expect(put).toHaveLength(1);
    expect(put[0]!.body).toEqual({ sha: "a".repeat(40), merge_method: "merge", commit_title: "PHO-21: Upload health (#52)" });
    expect(asked.some((a) => a.method === "DELETE" || a.path.includes("/git/refs"))).toBe(false);
  });

  it("says when the head moved (409) or GitHub can't merge it (405)", async () => {
    let status = 409;
    const { app } = setup({ pulls: () => ({ status }) });
    await expect(app.mergePullRequest(view, "octo/crew-sandbox", 52, "a".repeat(40), "t")).rejects.toMatchObject({ code: "conflict" });
    status = 405;
    await expect(app.mergePullRequest(view, "octo/crew-sandbox", 52, "a".repeat(40), "t")).rejects.toMatchObject({ code: "not_mergeable" });
    await expect(app.mergePullRequest(view, "octo/crew-sandbox", 52, "not-a-sha", "t")).rejects.toMatchObject({ code: "bad_repo" });
  });

  it("reads a pull request's state and head", async () => {
    const { app } = setup({ pulls: () => ({ status: 200, body: { state: "open", merged: false, draft: false, head: { sha: "a".repeat(40) }, merge_commit_sha: null } }) });
    expect(await app.pullRequest(view, "octo/crew-sandbox", 52)).toEqual({ state: "open", merged: false, draft: false, head: "a".repeat(40), mergeCommit: null });
  });
});

describe("GitHub app, write side", () => {
  it("asks new installs for contents and pull requests write, checks and statuses read (CI), metadata read, and says when it merges", () => {
    const m = appManifest("https://weemuu.example", "a1b2c3");
    expect(m.default_permissions).toEqual({ contents: "write", pull_requests: "write", checks: "read", statuses: "read", metadata: "read" });
    expect(m.description).toMatch(/It merges only after your yes, when you turn that on for a repo\.$/);
    expect(m.default_events).toEqual([]);
  });

  it("asks for a write token for one repo only, and keeps it apart from the read token", async () => {
    const { app, asked } = setup();
    const read = await app.token(view, "read", ["octo/crew-sandbox"]);
    const write = await app.writeToken(view, "octo/crew-sandbox");
    expect(write.reveal()).not.toBe(read.reveal());
    expect(tokenAsks(asked)).toEqual([
      { repositories: ["crew-sandbox"], permissions: { contents: "read" } },
      { repositories: ["crew-sandbox"], permissions: WRITE },
    ]);
    // Both stay in memory for their hour: asking again asks GitHub for nothing.
    expect((await app.token(view, "read", ["octo/crew-sandbox"])).reveal()).toBe(read.reveal());
    expect((await app.writeToken(view, "octo/crew-sandbox")).reveal()).toBe(write.reveal());
    expect(tokenAsks(asked)).toHaveLength(2);
    // Forgetting the connection forgets both.
    app.forget(view.id);
    await app.writeToken(view, "octo/crew-sandbox");
    expect(tokenAsks(asked)).toHaveLength(3);
  });

  it("says plainly when the install may only read, without marking the connection expired", async () => {
    const { app, statuses } = setup({ grants: "read" });
    const e = await app.writeToken(view, "octo/crew-sandbox").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GitHubError);
    expect((e as GitHubError).code).toBe("no_permission");
    expect(statuses).toEqual([]);
    // Reading still works.
    await expect(app.token(view, "read", ["octo/crew-sandbox"])).resolves.toBeInstanceOf(Secret);
  });

  it("refuses a write token for a bad repo name before asking GitHub", async () => {
    const { app, asked } = setup();
    await expect(app.writeToken(view, "octo/../x")).rejects.toMatchObject({ code: "bad_repo" });
    expect(asked).toEqual([]);
  });

  it("makes an empty repo's first commit file by file, and leaves a repo with a branch alone", async () => {
    let branches: unknown[] = [];
    const { app, asked } = setup({ pulls: (m, path) => (path.includes("/branches") ? { status: 200, body: branches } : m === "PUT" ? { status: 201, body: { content: {} } } : { status: 404 }) });
    const files = [{ path: "README.md", text: "# x" }, { path: "docs/README.md", text: "# docs" }];
    expect(await app.seedEmpty(view, "octo/crew-sandbox", files, "EAR-1: README and docs from the brief")).toBe("seeded");
    const puts = asked.filter((a) => a.method === "PUT");
    expect(puts.map((a) => a.path)).toEqual(["/repos/octo/crew-sandbox/contents/README.md", "/repos/octo/crew-sandbox/contents/docs/README.md"]);
    expect(puts[0]!.body).toEqual({ message: "EAR-1: README and docs from the brief", content: Buffer.from("# x").toString("base64") });
    branches = [{ name: "main" }];
    expect(await app.seedEmpty(view, "octo/crew-sandbox", files, "again")).toBe("not_empty");
    expect(asked.filter((a) => a.method === "PUT")).toHaveLength(2);
    await expect(app.seedEmpty(view, "octo/crew-sandbox", [{ path: ".github/workflows/x.yml", text: "" }], "no")).rejects.toMatchObject({ code: "bad_repo" });
  });

  it("opens a pull request with the write token and answers its address and number", async () => {
    const { app, asked } = setup({ pulls: (m) => (m === "POST" ? { status: 201, body: { html_url: "https://github.com/octo/crew-sandbox/pull/7", number: 7 } } : { status: 404 }) });
    const pr = await app.openPullRequest(view, { repo: "octo/crew-sandbox", head: "weemuu/feeni/docs/rules", base: "main", title: "Agent working rules", body: "What changed" });
    expect(pr).toEqual({ url: "https://github.com/octo/crew-sandbox/pull/7", number: 7, existed: false });
    const post = asked.find((a) => a.method === "POST" && a.path === "/repos/octo/crew-sandbox/pulls")!;
    expect(post.body).toEqual({ title: "Agent working rules", head: "weemuu/feeni/docs/rules", base: "main", body: "What changed", maintainer_can_modify: false });
    expect(post.auth).toBe("Bearer ghs_fake_1");
    expect(tokenAsks(asked)).toEqual([{ repositories: ["crew-sandbox"], permissions: WRITE }]);
  });

  it("answers the pull request already open for that branch instead of a second one", async () => {
    const { app, asked } = setup({
      pulls: (m, path) =>
        m === "POST"
          ? { status: 422, body: { message: "Validation Failed", errors: [{ message: "A pull request already exists for octo:weemuu/feeni/docs/rules." }] } }
          : path === "/repos/octo/crew-sandbox/pulls?head=octo%3Aweemuu%2Ffeeni%2Fdocs%2Frules&state=open"
            ? { status: 200, body: [{ html_url: "https://github.com/octo/crew-sandbox/pull/5", number: 5 }] }
            : { status: 404 },
    });
    const pr = await app.openPullRequest(view, { repo: "octo/crew-sandbox", head: "weemuu/feeni/docs/rules", base: "main", title: "t", body: "b" });
    expect(pr).toEqual({ url: "https://github.com/octo/crew-sandbox/pull/5", number: 5, existed: true });
    expect(asked.filter((a) => a.path.includes("/pulls")).map((a) => a.method)).toEqual(["POST", "GET"]);
  });

  it("opens a draft when asked, and a plain one when GitHub refuses drafts on the repo", async () => {
    const { app, asked } = setup({
      pulls: (m, _p, body) =>
        m === "POST"
          ? (body as { draft?: boolean }).draft
            ? { status: 422, body: { message: "Draft pull requests are not supported in this repository." } }
            : { status: 201, body: { html_url: "https://github.com/octo/crew-sandbox/pull/8", number: 8 } }
          : { status: 200, body: [] },
    });
    const pr = await app.openPullRequest(view, { repo: "octo/crew-sandbox", head: "weemuu/a/b", base: "main", title: "t", body: "b", draft: true });
    expect(pr).toEqual({ url: "https://github.com/octo/crew-sandbox/pull/8", number: 8, existed: false });
    const posts = asked.filter((a) => a.method === "POST" && a.path === "/repos/octo/crew-sandbox/pulls").map((a) => (a.body as { draft?: boolean }).draft);
    expect(posts).toEqual([true, undefined]);
  });

  it("fails when GitHub refuses the pull request and none is open, or answers an address off github.com", async () => {
    const refused = setup({ pulls: (m) => (m === "POST" ? { status: 422, body: { message: "Validation Failed" } } : { status: 200, body: [] }) });
    await expect(refused.app.openPullRequest(view, { repo: "octo/crew-sandbox", head: "weemuu/a/b", base: "main", title: "t", body: "b" })).rejects.toMatchObject({ code: "invalid" });
    const odd = setup({ pulls: () => ({ status: 201, body: { html_url: "https://evil.example/pull/1", number: 1 } }) });
    await expect(odd.app.openPullRequest(view, { repo: "octo/crew-sandbox", head: "weemuu/a/b", base: "main", title: "t", body: "b" })).rejects.toMatchObject({ code: "unreachable" });
    const forbidden = setup({ pulls: () => ({ status: 403, body: { message: "Resource not accessible by integration" } }) });
    await expect(forbidden.app.openPullRequest(view, { repo: "octo/crew-sandbox", head: "weemuu/a/b", base: "main", title: "t", body: "b" })).rejects.toMatchObject({ code: "no_permission" });
  });
});
