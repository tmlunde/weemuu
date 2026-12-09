// AWS Amplify through createApp: the key added in Connections (its two parts as one sealed secret,
// the region beside it, tested with listApps: "Sees 2 apps: …", never a role), and the project
// page's Hosting line (GET /api/projects/:id/hosting), connecting a repo to its app and taking it
// off (PUT and DELETE /api/repos/:id/amplify), from an allowed origin only. Owner only: who-may.test.ts.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createConnectionActions } from "../connections/actions.ts";
import { createAmplify, type AmplifyFetch } from "../connections/amplify.ts";
import { createGemini } from "../connections/gemini.ts";
import { createGitHub } from "../connections/github.ts";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createAmplifyHosting } from "./amplify.ts";
import { amplifyRoutes } from "./amplify-routes.ts";
import { connectionRoutes } from "./connection-routes.ts";
import { createLeanConnections } from "./connections.ts";
import { createItems } from "./items.ts";
import { leanOwnerHash } from "./owner.ts";
import { createLeanServers } from "./servers.ts";
import { createWork } from "./work.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
const KEY = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

const APPS = {
  apps: [
    { appId: "d1a2b3c4", name: "earnestio-app", repository: "https://github.com/example-org/earnestio-app", defaultDomain: "d1a2b3c4.amplifyapp.com", productionBranch: { branchName: "main" } },
    { appId: "e9f8a7b6", name: "light-site", repository: "https://github.com/example-org/light-site", defaultDomain: "e9f8a7b6.amplifyapp.com", productionBranch: { branchName: "main" } },
  ],
};

describe.skipIf(!testDatabaseUrl)("AWS Amplify routes", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let app: Running;
  let cookie: string;
  let project: string;
  let repo: string;
  /** Every call to AWS, as AWS would see it (the fake answers like Amplify). */
  const aws: { method: string; url: string; auth: string; body: string | undefined }[] = [];
  let status = 200;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "amplify-routes-"));
    aws.length = 0;
    status = 200;
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    project = (await db.pool.query(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'ship') RETURNING id`)).rows[0].id;
    repo = (await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name, default_branch) VALUES ($1, 0, 'example-org/earnestio-app', 'main') RETURNING id`, [project])).rows[0].id;
    const fetch: AmplifyFetch = async (url, init) => {
      aws.push({ method: init.method ?? "GET", url, auth: init.headers.authorization ?? "", body: init.body });
      const path = new URL(url).pathname;
      const body = status !== 200 ? { __type: "UnrecognizedClientException", message: "The security token included in the request is invalid." } : path === "/apps" ? APPS : path === "/apps/d1a2b3c4" ? { app: APPS.apps[0] } : path === "/apps/d1a2b3c4/branches" ? { branches: [{ branchName: "main", enableAutoBuild: true }] } : path.endsWith("/domains") ? { domainAssociations: [] } : {};
      return { status, text: async () => JSON.stringify(body), headers: { get: () => null } };
    };
    const amplify = createAmplify({ fetch });
    const connections = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(join(dir, "vault")), roles: ["designer"] });
    const noFetch = () => Promise.reject(new Error("no network in tests"));
    const actions = createConnectionActions({ pool: db.pool, connections, github: createGitHub({ fetch: noFetch }), gemini: createGemini({ fetch: noFetch }), amplify, run: () => Promise.reject(new Error("no")), reposDir: join(dir, "repos"), companyId: () => null, saveProject: () => Promise.reject(new Error("part 3")) });
    const servers = createLeanServers({ pool: db.pool, schema: s, connections, exec: async () => ({ code: 1, stdout: "", stderr: "", tooBig: false, timedOut: false }), hostname: () => "h", agentUser: () => ({ name: null, ready: false }) });
    const items = createItems({ pool: db.pool, schema: s });
    const hosting = createAmplifyHosting({ pool: db.pool, schema: s, connections, amplify, items, work: createWork({ pool: db.pool, schema: s, items }), liveCheck: async () => false, siteUp: async () => ({ ok: false, why: "no answer" }) });
    const routes = [...connectionRoutes({ connections, actions, githubApp: null, servers, map: null, roles: [{ id: "designer", label: "Designer" }], agents: async () => [], repoProjects: async () => new Map(), allowedOrigins: [ORIGIN] }), ...amplifyRoutes({ hosting, allowedOrigins: [ORIGIN] })];
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await globalThis.fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (method: string, path: string, body?: unknown, origin = ORIGIN) => {
    const r = await globalThis.fetch(`${app.base}${path}`, { method, headers: { cookie, "content-type": "application/json", origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Body };
  };

  it("adds the AWS key: one sealed secret, the region and key id beside it, tested with listApps; never a role", async () => {
    expect((await call("POST", "/api/connections", { kind: "api_key", provider: "amplify", secret: KEY, config: { region: "mars-1" } })).body).toEqual({ error: "bad_input", field: "region" });
    expect((await call("POST", "/api/connections", { kind: "api_key", provider: "amplify", secret: { ...KEY, secretAccessKey: "x" } })).body).toEqual({ error: "bad_input", field: "secret" });
    expect((await call("POST", "/api/connections", { kind: "api_key", provider: "amplify", secret: KEY, roles: ["designer"] })).body).toEqual({ error: "bad_input", field: "roles" });
    expect(aws).toEqual([]);
    const added = await call("POST", "/api/connections", { kind: "api_key", provider: "amplify", label: "Anything", secret: KEY, config: { region: "eu-north-1" } });
    expect(added.status).toBe(201);
    expect(added.body.connection).toMatchObject({ kind: "api_key", provider: "amplify", label: "AWS Amplify", status: "ok", secretHint: null, roles: [], config: { region: "eu-north-1", accessKeyId: KEY.accessKeyId, sees: "Sees 2 apps: earnestio-app (example-org/earnestio-app, main), light-site (example-org/light-site, main)" } });
    expect(aws).toHaveLength(1);
    expect(aws[0]!.url).toBe("https://amplify.eu-north-1.amazonaws.com/apps?maxResults=50");
    expect(aws[0]!.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/\d{8}\/eu-north-1\/amplify\/aws4_request/);
    const id = added.body.connection.id as string;
    const everything = JSON.stringify((await call("GET", "/api/connections")).body) + JSON.stringify(aws) + JSON.stringify((await db.pool.query(`SELECT * FROM ${s}.connection`)).rows) + JSON.stringify((await db.pool.query("SELECT * FROM audit_event")).rows);
    expect(everything).not.toContain(KEY.secretAccessKey);
    expect((await call("PATCH", `/api/connections/${id}`, { roles: ["designer"] })).body).toEqual({ error: "bad_input", field: "roles" });
    // A key AWS doesn't know: Failed, in the owner's words.
    status = 403;
    const t = await call("POST", `/api/connections/${id}/test`);
    expect(t.body.connection).toMatchObject({ status: "failed", statusReason: "AWS says this access key isn't valid. Check both parts and paste them again." });
    // A new key: its two parts again, its id beside it.
    status = 200;
    const replaced = await call("PATCH", `/api/connections/${id}`, { secret: { accessKeyId: "AKIAI44QH8DHBEXAMPLE", secretAccessKey: "je7MtGbClwBF/2Zp9Utk/h3yCo8nvbEXAMPLEKEY" } });
    expect(replaced.body.connection).toMatchObject({ status: "untested", config: { accessKeyId: "AKIAI44QH8DHBEXAMPLE" } });
    expect(replaced.body.connection.config.sees).toBeUndefined();
  });

  it("the Hosting line, and connecting the repo to its app; writes from an allowed origin only", async () => {
    expect((await call("GET", `/api/projects/${project}/hosting`)).body).toEqual({ key: null, error: null, repos: [{ repoId: repo, fullName: "example-org/earnestio-app", link: null, match: null }] });
    expect((await call("PUT", `/api/repos/${repo}/amplify`, { appId: "d1a2b3c4" })).body).toEqual({ error: "no_key" });
    await call("POST", "/api/connections", { kind: "api_key", provider: "amplify", secret: KEY, config: { region: "eu-north-1" } });
    const line = await call("GET", `/api/projects/${project}/hosting`);
    expect(line.body).toMatchObject({ key: { status: "ok" }, error: null, repos: [{ link: null, match: { appId: "d1a2b3c4", appName: "earnestio-app", branch: "main", url: "https://main.d1a2b3c4.amplifyapp.com" } }] });
    expect((await call("PUT", `/api/repos/${repo}/amplify`, { appId: "d1a2b3c4" }, "http://evil.example")).status).toBe(403);
    expect((await call("PUT", `/api/repos/${repo}/amplify`, { appId: "e9f8a7b6" })).status).toBe(404);
    const linked = await call("PUT", `/api/repos/${repo}/amplify`, { appId: "d1a2b3c4" });
    expect(linked).toMatchObject({ status: 200, body: { link: { appId: "d1a2b3c4", appName: "earnestio-app", branch: "main", defaultDomain: "d1a2b3c4.amplifyapp.com" } } });
    expect((await call("GET", `/api/projects/${project}/hosting`)).body.repos[0]).toMatchObject({ link: { appName: "earnestio-app", url: "https://main.d1a2b3c4.amplifyapp.com", domains: [] }, match: null });
    expect((await call("POST", `/api/repos/${repo}/amplify`, {})).status).toBe(405);
    expect((await call("DELETE", `/api/repos/${repo}/amplify`)).body).toEqual({ link: null });
    expect((await call("DELETE", `/api/repos/00000000-0000-4000-8000-000000000000/amplify`)).status).toBe(404);
    // Nothing on AWS was changed: reads only.
    expect(aws.every((a) => a.method === "GET")).toBe(true);
  });
});
