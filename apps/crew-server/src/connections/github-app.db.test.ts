// Connect GitHub with an app made from a manifest, through the API. GitHub is a fake that
// checks the app's JWT with the key it handed out; the key is made here, at run time. Nothing
// here calls GitHub or makes a real app.
import { generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, SECURITY_HEADERS } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { connectionRoutes } from "../lean/connection-routes.ts";
import { createLeanConnections } from "../lean/connections.ts";
import { createLeanMap } from "../lean/map.ts";
import { createLeanServers } from "../lean/servers.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createConnectionActions } from "./actions.ts";
import { createGemini } from "./gemini.ts";
import { createGitHub, type Fetch } from "./github.ts";
import { createGitHubApp, STATE_TTL_MS } from "./github-app.ts";
import { openVault } from "./vault.ts";

const ORIGIN = "http://127.0.0.1:3290";
const PASSWORD = "a long enough password";
const HASH = await hashPassword(PASSWORD, { cost: 1024 });
const APP_ID = 4242;
const INSTALLATION = 77;
const CLIENT_SECRET = "cs-never-kept-0000000000000000";
const WEBHOOK_SECRET = "wh-never-kept-0000000000000000";

describe.skipIf(!testDatabaseUrl)("Connect GitHub (app)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let dir: string;
  let app: Running;
  let cookie: string;
  let clock: number;
  let pem: string;
  let pub: KeyObject;
  /** What the fake GitHub was asked, and the tokens it handed out. */
  let asked: string[];
  let minted: { token: string; body: unknown }[];
  let installationGone: boolean;
  let installPerms: Record<string, string>;
  let gitAuth: string[];
  let schema: string;
  let githubApp: ReturnType<typeof createGitHubApp>;
  let connections: ReturnType<typeof createLeanConnections>;

  /** The app's JWT, checked as GitHub would: RS256 with the app's key, iss = the app id, in date. */
  const jwtOk = (auth: string | undefined) => {
    const m = /^Bearer ([^.]+)\.([^.]+)\.([^.]+)$/.exec(auth ?? "");
    if (!m) return false;
    const body = JSON.parse(Buffer.from(m[2]!, "base64url").toString()) as { iat: number; exp: number; iss: string };
    const t = Math.floor(clock / 1000);
    return verify("RSA-SHA256", Buffer.from(`${m[1]}.${m[2]}`), pub, Buffer.from(m[3]!, "base64url")) && body.iss === String(APP_ID) && body.iat <= t && body.exp > t && body.exp - body.iat <= 600;
  };
  const tokenOk = (auth: string | undefined) => minted.some((m) => auth === `Bearer ${m.token}`);
  const gh: Fetch = async (url, init) => {
    const path = url.replace("https://api.github.com", "");
    const method = init.method ?? "GET";
    asked.push(`${method} ${path}`);
    const json = (status: number, body: unknown) => ({ status, json: async () => body });
    if (method === "POST" && path === "/app-manifests/good-code/conversions") {
      return json(201, { id: APP_ID, slug: "weemuu-a1b2c3", client_id: "Iv23liFakeClient", client_secret: CLIENT_SECRET, webhook_secret: WEBHOOK_SECRET, pem, owner: { login: "octo" } });
    }
    if (method === "POST" && path.startsWith("/app-manifests/")) return json(404, { message: "Not Found" });
    if (path === `/app/installations/${INSTALLATION}` && method === "GET") return jwtOk(init.headers.authorization) ? (installationGone ? json(404, null) : json(200, { id: INSTALLATION, account: { login: "octo" }, permissions: installPerms })) : json(401, null);
    if (path.startsWith("/app/installations/") && method === "GET") return json(jwtOk(init.headers.authorization) ? 404 : 401, null);
    if (path === `/app/installations/${INSTALLATION}/access_tokens` && method === "POST") {
      if (!jwtOk(init.headers.authorization)) return json(401, null);
      if (installationGone) return json(404, null);
      const token = `ghs_fake_${minted.length + 1}`;
      minted.push({ token, body: JSON.parse(init.body ?? "{}") });
      return json(201, { token, expires_at: new Date(clock + 60 * 60_000).toISOString() });
    }
    if (path.startsWith("/installation/repositories")) {
      if (!tokenOk(init.headers.authorization)) return json(401, null);
      return json(200, { total_count: 2, repositories: [{ full_name: "octo/crew-sandbox", private: false, default_branch: "main", description: "Throwaway", size: 120 }, { full_name: "octo/other", private: true, default_branch: "main", description: null }] });
    }
    if (path === "/repos/octo/crew-sandbox") return tokenOk(init.headers.authorization) ? json(200, { full_name: "octo/crew-sandbox", private: false, default_branch: "main", description: "Throwaway", size: 120 }) : json(401, null);
    return json(404, null);
  };
  const git = async (args: string[], env: NodeJS.ProcessEnv) => {
    if (env.GIT_CONFIG_GLOBAL) gitAuth.push(readFileSync(env.GIT_CONFIG_GLOBAL, "utf8"));
    if (args[0] === "clone") {
      const { mkdirSync, writeFileSync } = await import("node:fs");
      const target = args.at(-1)!;
      mkdirSync(join(target, ".git"), { recursive: true });
      writeFileSync(join(target, ".git", "config"), `url = ${args.at(-2)}\n`);
    }
    return 0;
  };

  beforeEach(async () => {
    db = await freshSchema();
    dir = realpathSync(mkdtempSync(join(tmpdir(), "gh-app-")));
    clock = Date.parse("2026-11-22T12:00:00Z");
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    pem = pair.privateKey.export({ type: "pkcs1", format: "pem" }).toString();
    pub = pair.publicKey;
    asked = [];
    minted = [];
    installationGone = false;
    installPerms = { contents: "write", pull_requests: "write", metadata: "read" };
    gitAuth = [];
    schema = await leanSchema(db.pool);
    connections = createLeanConnections({ pool: db.pool, schema, vault: openVault(join(dir, "data")), roles: ["designer", "tech_lead"] });
    const reposDir = join(dir, "repos");
    githubApp = createGitHubApp({ connections, fetch: gh, now: () => clock, suffix: () => "a1b2c3" });
    const connectionActions = createConnectionActions({
      pool: db.pool,
      connections,
      github: createGitHub({ fetch: gh }),
      githubApp,
      gemini: createGemini({ fetch: async () => ({ status: 500, json: async () => null }) }),
      run: async () => ({ code: 1, stderr: "" }),
      reposDir,
      companyId: () => null,
      saveProject: () => Promise.reject(new Error("projects are lean/projects.ts's")),
      git,
    });
    const servers = createLeanServers({ pool: db.pool, schema, connections });
    const map = createLeanMap({ pool: db.pool, schema, servers, repos: async () => [], propose: () => Promise.reject(new Error("unreadable")) });
    const routes = connectionRoutes({ connections, actions: connectionActions, githubApp, servers, map, roles: [{ id: "designer", label: "Designer" }], agents: async () => [], repoProjects: async () => new Map(), allowedOrigins: [ORIGIN] });
    app = await listen(createApp({ ownerPasswordHash: HASH, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes } }));
    cookie = await signIn();
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  const signIn = async () => sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) }));
  const call = (method: string, path: string, body?: unknown, o: { origin?: string; cookie?: string | null } = {}) =>
    fetch(app.base + path, {
      method,
      redirect: "manual",
      headers: { "content-type": "application/json", origin: o.origin ?? ORIGIN, ...(o.cookie === null ? {} : { cookie: o.cookie ?? cookie }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const stateOf = (url: string) => new URL(url).searchParams.get("state")!;
  /** Start, then GitHub's redirect with the code, then finish: the app is made. */
  async function made() {
    const { action } = await (await call("POST", "/api/connections/github/app/start", {})).json();
    const res = await call("POST", "/api/connections/github/app/finish", { code: "good-code", state: stateOf(action) });
    expect(res.status).toBe(201);
    return res.json() as Promise<{ connection: { id: string; status: string; config: Record<string, unknown>; repos: string[]; roles: string[] }; installUrl: string }>;
  }
  const everything = async () => JSON.stringify([(await db.pool.query(`SELECT * FROM ${schema}.connection`)).rows, (await db.pool.query("SELECT * FROM audit_event")).rows]);

  it("lets forms post to github.com for the manifest, and nowhere else but Weemuu", () => {
    expect(SECURITY_HEADERS["content-security-policy"]).toContain("form-action 'self' https://github.com;");
  });

  it("makes the app from the manifest, keeps only its id, slug and sealed key, then installs it", async () => {
    const start = await call("POST", "/api/connections/github/app/start", {});
    expect(start.status).toBe(200);
    const { action, manifest } = await start.json();
    expect(action).toMatch(/^https:\/\/github\.com\/settings\/apps\/new\?state=[A-Za-z0-9_-]{32}$/);
    expect(JSON.parse(manifest)).toEqual({
      name: "Weemuu a1b2c3",
      url: ORIGIN,
      description: "Weemuu reads the repos you choose. For work you approve it pushes a weemuu/ branch and opens a pull request. It merges only after your yes, when you turn that on for a repo.",
      hook_attributes: { url: ORIGIN, active: false },
      redirect_url: `${ORIGIN}/api/connections/github/app/created`,
      setup_url: `${ORIGIN}/api/connections/github/app/installed`,
      setup_on_update: true,
      public: false,
      default_permissions: { contents: "write", pull_requests: "write", checks: "read", statuses: "read", metadata: "read" },
      default_events: [],
    });

    // GitHub's redirect comes without the session cookie: it only hands the code on, in the fragment.
    const created = await call("GET", `/api/connections/github/app/created?code=good-code&state=${stateOf(action)}`, undefined, { cookie: null });
    expect(created.status).toBe(303);
    expect(created.headers.get("location")).toBe(`/connections.html#github-app=created&code=good-code&state=${stateOf(action)}`);
    expect(asked).toEqual([]);

    const finish = await call("POST", "/api/connections/github/app/finish", { code: "good-code", state: stateOf(action) });
    expect(finish.status).toBe(201);
    const { connection, installUrl } = await finish.json();
    expect(connection).toMatchObject({ kind: "github", provider: "github_app", status: "untested", repos: [], roles: [], secretHint: null });
    expect(connection.config).toEqual({ method: "app", appId: APP_ID, slug: "weemuu-a1b2c3", clientId: "Iv23liFakeClient", account: "octo", keyFingerprint: expect.stringMatching(/^SHA256:/) });
    expect(installUrl).toMatch(/^https:\/\/github\.com\/apps\/weemuu-a1b2c3\/installations\/new\?state=[A-Za-z0-9_-]{32}$/);
    // The key is sealed; the client and webhook secrets are nowhere, and nothing is logged in clear.
    const all = await everything();
    for (const secret of [CLIENT_SECRET, WEBHOOK_SECRET, "PRIVATE KEY", pem.split("\n")[1]!]) expect(all).not.toContain(secret);
    expect(JSON.stringify(connection)).not.toContain("PRIVATE KEY");

    const installed = await call("GET", `/api/connections/github/app/installed?installation_id=${INSTALLATION}&setup_action=install&state=${stateOf(installUrl)}`, undefined, { cookie: null });
    expect(installed.headers.get("location")).toBe(`/connections.html#github-app=installed&installation_id=${INSTALLATION}&state=${stateOf(installUrl)}`);
    const install = await call("POST", "/api/connections/github/app/install", { installationId: String(INSTALLATION), state: stateOf(installUrl) });
    expect(install.status).toBe(200);
    const done = (await install.json()).connection;
    // The repos the owner chose on GitHub are picked; roles stay none, read only.
    expect(done).toMatchObject({ status: "ok", repos: ["octo/crew-sandbox", "octo/other"], roles: [] });
    expect(done.config).toMatchObject({ installationId: INSTALLATION, account: "octo", canWrite: true, manageUrl: `https://github.com/settings/installations/${INSTALLATION}` });
    expect(asked).toEqual([
      "POST /app-manifests/good-code/conversions",
      `GET /app/installations/${INSTALLATION}`,
      `POST /app/installations/${INSTALLATION}/access_tokens`,
      "GET /installation/repositories?per_page=100&page=1",
    ]);
    // Tokens are never stored or logged.
    expect(await everything()).not.toContain("ghs_fake");
  });

  it("takes a state once, from the sign-in that started it, at its own step, for 10 minutes", async () => {
    const start = async () => stateOf((await (await call("POST", "/api/connections/github/app/start", {})).json()).action);
    const refused = async (body: unknown, o: { cookie?: string } = {}) => {
      const r = await call("POST", "/api/connections/github/app/finish", body, o);
      expect([r.status, await r.json()], JSON.stringify(body)).toEqual([409, { error: "github_app_state" }]);
    };
    // Another sign-in, an expired one, a made-up one, none.
    const other = await signIn();
    await refused({ code: "good-code", state: await start() }, { cookie: other });
    const old = await start();
    clock += STATE_TTL_MS + 1;
    await refused({ code: "good-code", state: old });
    await refused({ code: "good-code", state: "x".repeat(32) });
    await refused({ code: "good-code" });
    expect(asked).toEqual([]);
    // Used once: a replay is refused, as is an install state used as a manifest one.
    const s = await start();
    expect((await call("POST", "/api/connections/github/app/finish", { code: "good-code", state: s })).status).toBe(201);
    await refused({ code: "good-code", state: s });
    // A code GitHub doesn't know (or already converted): GitHub's own answer, nothing saved.
    const bad = await call("POST", "/api/connections/github/app/finish", { code: "old-code", state: await start() });
    expect([bad.status, await bad.json()]).toEqual([409, { error: "github_expired" }]);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${schema}.connection`)).rows[0].n).toBe(1);
  });

  it("checks the installation with the app's own key: a forged id changes nothing", async () => {
    const { connection, installUrl } = await made();
    const forged = await call("POST", "/api/connections/github/app/install", { installationId: "999" });
    expect([forged.status, await forged.json()]).toEqual([404, { error: "github_app_installation" }]);
    expect((await (await call("GET", "/api/connections")).json()).connections[0]).toMatchObject({ status: "untested", repos: [] });
    expect(minted).toEqual([]);
    // Without the state (GitHub may not pass it on), the app is found by its key.
    const ok = await call("POST", "/api/connections/github/app/install", { installationId: INSTALLATION });
    expect((await ok.json()).connection).toMatchObject({ id: connection.id, status: "ok" });
    // A state from another sign-in is refused, whatever the id.
    const other = await signIn();
    expect((await call("POST", "/api/connections/github/app/install", { installationId: INSTALLATION, state: stateOf(installUrl) }, { cookie: other })).status).toBe(409);
    for (const installationId of ["x", -1, "1".repeat(16), null]) expect((await call("POST", "/api/connections/github/app/install", { installationId })).status, String(installationId)).toBe(400);
  });

  it("reads with a token for that repo only, contents read, kept in memory and renewed before its hour", async () => {
    const { connection } = await made();
    await call("POST", "/api/connections/github/app/install", { installationId: INSTALLATION });
    await call("PUT", `/api/connections/${connection.id}/repos`, { repos: ["octo/crew-sandbox"] });
    // The picker gets GitHub's size in KB (Connect shows it), and none when GitHub gave none.
    const listed = (await (await call("GET", `/api/connections/${connection.id}/repos`)).json()).repos as { fullName: string; size?: number }[];
    expect(listed.map((r) => [r.fullName, r.size])).toEqual([["octo/crew-sandbox", 120], ["octo/other", undefined]]);
    // Weemuu's work clone asks for a token as lean/wire.ts does (hire/work-clone.ts): one repo, contents read.
    const view = await connections.get(connection.id);
    const read = () => githubApp.token(view as unknown as Parameters<typeof githubApp.token>[0], "clone octo/crew-sandbox", ["octo/crew-sandbox"]);
    await read();
    expect(minted.at(-1)!.body).toEqual({ repositories: ["crew-sandbox"], permissions: { contents: "read" } });
    // Kept in memory for its hour, renewed before it runs out.
    const count = minted.length;
    await read();
    expect(minted).toHaveLength(count);
    clock += 56 * 60_000;
    await read();
    expect(minted).toHaveLength(count + 1);
    // The key's use is logged, never a token.
    const log = (await db.pool.query("SELECT summary FROM audit_event WHERE action = 'connection.owner_used' ORDER BY seq")).rows.map((r) => r.summary);
    expect(log).toContain("GitHub app (weemuu-a1b2c3): clone octo/crew-sandbox");
    expect(await everything()).not.toContain("ghs_fake");
  });

  it("notes an install that may only read, and that it may write once the owner accepts more", async () => {
    const { connection } = await made();
    installPerms = { contents: "read", metadata: "read" };
    const first = (await (await call("POST", "/api/connections/github/app/install", { installationId: INSTALLATION })).json()).connection;
    expect(first.config.canWrite).toBe(false);
    // GitHub sends the owner back to the setup address after an update (setup_on_update).
    installPerms = { contents: "write", pull_requests: "write", metadata: "read" };
    const again = (await (await call("POST", "/api/connections/github/app/install", { installationId: INSTALLATION, connectionId: connection.id })).json()).connection;
    expect(again.config.canWrite).toBe(true);
  });

  it("shows Reconnect once GitHub says the installation is gone", async () => {
    const { connection } = await made();
    await call("POST", "/api/connections/github/app/install", { installationId: INSTALLATION });
    clock += 2 * 60 * 60_000;
    installationGone = true;
    const t = await (await call("POST", `/api/connections/${connection.id}/test`)).json();
    expect(t.connection).toMatchObject({ status: "expired", statusReason: "GitHub says this app's install isn't valid any more. Reconnect." });
  });

  it("needs the owner and this origin for every step but GitHub's two redirects, which drop anything odd", async () => {
    for (const step of ["start", "finish", "install"]) {
      expect((await call("POST", `/api/connections/github/app/${step}`, {}, { cookie: null })).status, step).toBe(401);
      expect((await call("POST", `/api/connections/github/app/${step}`, {}, { origin: "https://evil.example" })).status, step).toBe(403);
    }
    const odd = await call("GET", "/api/connections/github/app/created?code=a%22b&state=short&x=1", undefined, { cookie: null });
    expect(odd.headers.get("location")).toBe("/connections.html#github-app=created");
    const odd2 = await call("GET", "/api/connections/github/app/installed?installation_id=1;rm", undefined, { cookie: null });
    expect(odd2.headers.get("location")).toBe("/connections.html#github-app=installed");
    const elsewhere = await call("GET", "/api/connections/github/app/installed?installation_id=1&back=https://evil.example", undefined, { cookie: null });
    expect(elsewhere.headers.get("location")).toBe("/connections.html#github-app=installed&installation_id=1");
  });

  it("hands an app made from onboarding back to its GitHub step, by the URL, and nothing else that way", async () => {
    const start = await call("POST", "/api/connections/github/app/start", { back: "setup:github" });
    const { manifest } = await start.json();
    expect(JSON.parse(manifest)).toMatchObject({
      redirect_url: `${ORIGIN}/api/connections/github/app/created?back=setup%3Agithub`,
      setup_url: `${ORIGIN}/api/connections/github/app/installed?back=setup%3Agithub`,
    });
    const back = await call("GET", "/api/connections/github/app/installed?back=setup:github&installation_id=9001", undefined, { cookie: null });
    expect(back.headers.get("location")).toBe("/connections.html#github-app=installed&installation_id=9001&back=setup%3Agithub");
    expect((await call("POST", "/api/connections/github/app/start", { back: "/somewhere" })).status).toBe(400);
  });
});
