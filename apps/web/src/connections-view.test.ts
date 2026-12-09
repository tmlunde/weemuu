import { describe, expect, it } from "vitest";
import { connectionsApi, type Send } from "./connections-api.ts";
import { testFailedWords, tokenWords, ACCESS_CHOICES, accessOf, claudeRow, claudeState, connectionRow, isServerSetup, parseAddress, roleRows, splitRoles, rolesBody, savedWords, serverAddress, KEY_OPTIONS, grantsBody, MERGE_PER_PROJECT } from "./connections-view.ts";
import { asTested, connectionError, isConnection, isConnectionsList, isNewServer, isProjectServers, rolesWords, spendWords, statusWords, type Connection } from "./connections-view.ts";
import { appInstalled, appRemoveLinks, canReadWords, isApp, readAppReturn } from "./connections-view.ts";
import { accessChoices, appWriteFix, mayWrite, tokenWarnings, WRITE_MEANS } from "./connections-view.ts";
import { isLocalServer, LOCAL_WHERE, serverWhere, THIS_SERVER_ROW } from "./connections-view.ts";
import { AMPLIFY_POLICY, AMPLIFY_REGIONS, AMPLIFY_ROW, amplifyDetail, awsKeyError, isAmplify } from "./connections-view.ts";

const conn = (over: Partial<Connection> = {}): Connection => ({
  id: "c1",
  kind: "github",
  provider: "github",
  label: "GitHub (ann)",
  config: { login: "ann", method: "token" },
  roles: ["tech_lead"],
  status: "ok",
  statusReason: null,
  readable: true,
  testedAt: "2026-11-20T10:00:00.000Z",
  lastUsedAt: null,
  createdAt: "2026-11-20T09:00:00.000Z",
  updatedAt: "2026-11-20T10:00:00.000Z",
  ...over,
});
const ROLES = [{ id: "designer", label: "Designer" }, { id: "tech_lead", label: "Tech Lead" }];
const list = { connections: [conn()], roles: ROLES, kinds: ["github", "api_key", "server"], github: { deviceFlow: false }, spentThisMonthUsd: {} };

describe("this server (provider local)", () => {
  const local = conn({ id: "l1", kind: "server", provider: "local", label: "This server · web-1", config: {}, roles: [] });
  const ssh = conn({ id: "s1", kind: "server", provider: "ssh", label: "earth", config: { host: "example.org", port: 22, user: "deploy" } });

  it("is a server Weemuu checks here, with no address, key or key weaknesses", () => {
    expect(isConnection(local)).toBe(true);
    expect(isLocalServer(local)).toBe(true);
    expect(isLocalServer(ssh)).toBe(false);
    expect(isLocalServer(conn({ kind: "api_key", provider: "local" }))).toBe(false);
    expect(serverWhere(local)).toBe(LOCAL_WHERE);
    expect(serverWhere(ssh)).toBe("deploy@example.org");
    const row = connectionRow(local);
    expect(row).toMatchObject({ name: "This server · web-1", detail: LOCAL_WHERE, pill: { tone: "ok" } });
    expect(row.warnings).toBeUndefined();
    expect(LOCAL_WHERE).not.toMatch(/[()[\]]/);
  });

  it("is offered in Add a connection as one plain row", () => {
    expect(THIS_SERVER_ROW).toMatchObject({ name: "This server", pill: { text: "Not added" } });
    expect(THIS_SERVER_ROW.detail).not.toMatch(/[()[\]]/);
  });
});

describe("connection shapes", () => {
  it("accepts crew-server's shapes only", () => {
    expect(isConnection(conn())).toBe(true);
    expect(isConnectionsList(list)).toBe(true);
    expect(isConnection({ ...conn(), secret: undefined, status: "maybe" })).toBe(false);
    expect(isConnection({ ...conn(), config: { nested: { a: 1 } } })).toBe(false);
    expect(isConnectionsList({ ...list, github: {} })).toBe(true);
    expect(isConnectionsList({ ...list, github: undefined })).toBe(true);
    expect(isConnectionsList({ ...list, github: { deviceFlow: "yes" } })).toBe(false);
  });
});

describe("API keys and servers", () => {
  const gemini = conn({ id: "g1", kind: "api_key", provider: "gemini", label: "Gemini", config: { models: ["imagen-4"], model: "imagen-4", monthlyCapUsd: 20, domains: ["generativelanguage.googleapis.com"] } });
  it("reads a test with or without models", () => {
    expect(asTested({ connection: conn() })).toEqual({ connection: conn(), models: null });
    expect(asTested({ connection: gemini, models: [{ id: "imagen-4", displayName: "Imagen 4", recommended: true }] })?.models).toHaveLength(1);
    expect(asTested({ connection: gemini, models: [{ id: 1 }] })).toBeNull();
  });
  it("shows only a real public key line for a new server", () => {
    const server = conn({ id: "s1", kind: "server", provider: "ssh", label: "earth", config: { host: "example.org", port: 22, user: "deploy" } });
    const key = `ssh-ed25519 ${"A".repeat(68)}`;
    const line = `no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ${key} weemuu-example.org`;
    expect(isNewServer({ connection: server, authorizedKeysLine: line })).toBe(true);
    expect(isNewServer({ connection: server, authorizedKeysLine: `${line}\ncommand="rm" x` })).toBe(false);
    // Without the options, or with any other, it's not Weemuu's line.
    expect(isNewServer({ connection: server, authorizedKeysLine: `${key} weemuu-example.org` })).toBe(false);
    expect(isNewServer({ connection: server, authorizedKeysLine: `command="sh",${line}` })).toBe(false);
    // Weemuu's own read-only checker, and an address it may come from, are the only extras.
    const own = `restrict,command="/usr/local/lib/weemuu/check" ${key} weemuu-example.org`;
    expect(isNewServer({ connection: server, authorizedKeysLine: own })).toBe(true);
    expect(isNewServer({ connection: server, authorizedKeysLine: own.replace('check"', 'check",from="198.51.100.0/24"') })).toBe(true);
    expect(isNewServer({ connection: server, authorizedKeysLine: own.replace("restrict,", "") })).toBe(false);
    expect(isNewServer({ connection: server, authorizedKeysLine: own.replace("check", "check x") })).toBe(false);
    expect(isNewServer({ connection: server, authorizedKeysLine: own.replace('check"', 'check",from="a b"') })).toBe(false);
    expect(isNewServer({ connection: server, authorizedKeysLine: `command="/usr/local/lib/weemuu/check",${line}` })).toBe(false);
    expect(isNewServer({ connection: server, authorizedKeysLine: line.replace("no-pty", "permitopen=\"*:*\"") })).toBe(false);
    expect(isNewServer({ connection: conn(), authorizedKeysLine: line })).toBe(false);
  });
  it("checks a project's servers and suggestions", () => {
    const server = conn({ id: "s1", kind: "server" });
    expect(isProjectServers({ servers: [{ connection: server, roles: [{ role: "tech_lead", level: "read" }] }], suggestions: [{ host: "a.example", user: null, sources: ["deploy/x.sh"] }] })).toBe(true);
    expect(isProjectServers({ servers: [{ connection: server, roles: [{ role: "tech_lead", level: "admin" }] }], suggestions: [] })).toBe(false);
  });
  it("says spend against the cap, and that no cap means no paid calls", () => {
    expect(spendWords(3.2, 20)).toBe("$3.20 of $20.00 this month.");
    expect(spendWords(0, null)).toContain("no paid calls");
  });
});

describe("connection words", () => {
  it("says each state, and when to sign in again", () => {
    expect(statusWords(conn())).toEqual({ text: "Works", tone: "working", signInAgain: false });
    expect(statusWords(conn({ status: "untested" })).text).toBe("Not tested yet");
    expect(statusWords(conn({ status: "expired", statusReason: "GitHub says the token was revoked." }))).toEqual({ text: "GitHub says the token was revoked.", tone: "needs", signInAgain: true });
    expect(statusWords(conn({ readable: false })).signInAgain).toBe(true);
    expect(statusWords(conn(), true).text).toBe("Testing…");
  });
  it("names who may use it", () => {
    expect(rolesWords([], ROLES)).toBe("Nobody yet");
    expect(rolesWords(["designer"], ROLES)).toBe("Designer");
    expect(rolesWords(["designer", "tech_lead"], ROLES)).toBe("Designer and Tech Lead");
  });
  it("puts every error in plain words, never a code", () => {
    expect(connectionError(0, null)).toContain("can't reach its server");
    expect(connectionError(400, { error: "bad_input", field: "secret" })).toBe("Paste the key or token.");
    expect(connectionError(409, { error: "github_expired" })).toContain("run out");
    expect(connectionError(400, { error: "folder_taken", message: "That folder is in use." })).toBe("That folder is in use.");
    expect(connectionError(500, null)).toBe("That didn't work. Try again.");
    expect(connectionError(502, { error: "server_unreachable" })).toContain("authorized_keys");
    expect(connectionError(400, { error: "bad_input", field: "monthlyCapUsd" })).toContain("$10,000");
  });
});

describe("the Connections client sends no server-only settings", () => {
  it("leaves config.domains out of a new API key", async () => {
    const bodies: unknown[] = [];
    const api = connectionsApi(async (_url, init) => (bodies.push(init?.body), { status: 201, body: {} }));
    await api.addApiKey({ provider: "gemini", label: "Gemini", secret: "k", config: { domains: ["evil.example"], model: "imagen-4" } });
    expect(bodies).toEqual([{ kind: "api_key", provider: "gemini", label: "Gemini", secret: "k", config: { model: "imagen-4" } }]);
  });
});

describe("the Connections client", () => {
  const fake = (status: number, body: unknown) => {
    const calls: { url: string; init: Parameters<Send>[1] }[] = [];
    const f: Send = async (url, init) => (calls.push({ url, init }), { status, body: status === 204 ? null : body });
    return { api: connectionsApi(f), calls };
  };
  it("sends a pasted token once, as JSON, and checks the answer", async () => {
    const { api, calls } = fake(201, { connection: conn() });
    expect(await api.addGitHubToken("ghp_x", ["tech_lead"])).toEqual({ ok: true, value: conn() });
    expect(calls).toEqual([{ url: "/api/connections", init: { method: "POST", body: { kind: "github", secret: "ghp_x", roles: ["tech_lead"] } } }]);
  });
  it("turns an error into words, with its code", async () => {
    const { api } = fake(409, { error: "github_expired" });
    expect(await api.addGitHubToken("ghp_x")).toMatchObject({ ok: false, status: 409, code: "github_expired" });
  });
  it("counts a 200 with the wrong shape as an error", async () => {
    const { api } = fake(200, { connection: { id: "c1" } });
    expect(await api.get("c1")).toMatchObject({ ok: false, message: "That didn't work. Try again." });
  });
  it("removes with DELETE and a 204, and escapes ids", async () => {
    const { api, calls } = fake(204, null);
    expect(await api.remove("a/b")).toEqual({ ok: true, value: true });
    expect(calls[0]!.url).toBe("/api/connections/a%2Fb");
  });
  it("changes a connection with one PATCH: roles, a server's grants, the secret, the model, the cap, the repos", async () => {
    const { api, calls } = fake(200, { connection: conn() });
    await api.setRoles("c1", ["designer"]);
    await api.setGrants("c1", [{ agentId: "a1", level: "write" }]);
    await api.replaceSecret("c1", "new");
    await api.setModel("c1", "imagen-4");
    await api.setCap("c1", null);
    await api.setRepos("c1", ["octo/x"]);
    expect(calls.map((c) => [c.url, c.init?.method, c.init?.body])).toEqual([
      ["/api/connections/c1", "PATCH", { roles: ["designer"] }],
      ["/api/connections/c1", "PATCH", { grants: [{ agentId: "a1", level: "write" }] }],
      ["/api/connections/c1", "PATCH", { secret: "new" }],
      ["/api/connections/c1", "PATCH", { model: "imagen-4" }],
      ["/api/connections/c1", "PATCH", { monthlyCapUsd: null }],
      ["/api/connections/c1", "PATCH", { repos: ["octo/x"] }],
    ]);
  });
  it("says so when the server doesn't answer", async () => {
    const api = connectionsApi(async () => ({ status: 0, body: null }));
    expect(await api.list()).toMatchObject({ ok: false, status: 0 });
  });
});

describe("the Connections page", () => {
  const server = (over: Partial<Connection> = {}) => conn({ id: "s1", kind: "server", provider: "ssh", label: "tiles-02", config: { host: "203.0.113.40", user: "deploy", port: 22 }, roles: [], ...over });
  const key = (over: Partial<Connection> = {}) => conn({ id: "k1", kind: "api_key", provider: "gemini", label: "Gemini", config: {}, roles: ["designer"], secretHint: "x7Qa", ...over });

  it("accepts the role levels, the repo list and the key's last 4, and nothing odd in them", () => {
    expect(isConnection(conn({ roleLevels: { tech_lead: "write" }, repos: ["octo/hello"], secretHint: "x7Qa" }))).toBe(true);
    expect(isConnection(conn({ secretHint: null }))).toBe(true);
    expect(isConnection({ ...conn(), roleLevels: { tech_lead: "admin" } })).toBe(false);
    expect(isConnection({ ...conn(), secretHint: "a longer piece" })).toBe(false);
    expect(isConnection({ ...conn(), repos: [1] })).toBe(false);
  });

  it("gives each state a pill with words and one action", () => {
    expect(connectionRow(conn({ repos: ["a/b", "a/c", "a/d"] }))).toMatchObject({ name: "GitHub", detail: "3 repos · signed in as ann", pill: { tone: "ok", text: "Connected" }, action: { label: "Manage" } });
    expect(connectionRow(conn({ repos: [] })).detail).toBe("No repos shared yet · signed in as ann");
    expect(connectionRow(server(), true)).toMatchObject({ detail: "deploy@203.0.113.40 · checking the key", pill: { text: "Testing…" }, action: { label: "Open" } });
    expect(connectionRow(server({ status: "failed", statusReason: "deploy@203.0.113.40: Permission denied (publickey)." }))).toMatchObject({ name: "Server · tiles-02", detail: "Permission denied. The key isn't on the server yet.", pill: { tone: "failed", text: "Failed" }, action: { label: "Fix" } });
    expect(connectionRow(key({ status: "expired", statusReason: "Google says it expired" }))).toMatchObject({ name: "Gemini API key", detail: "Ends …x7Qa · Google says it expired", pill: { text: "Expired" }, action: { label: "Replace key" } });
    expect(connectionRow(conn({ status: "expired" })).action.label).toBe("Sign in again");
    expect(connectionRow(key({ secretHint: null, updatedAt: "2026-11-20T10:00:00.000Z" })).detail).toBe("Saved 20 Nov 2026");
    expect(connectionRow(key({ readable: false })).action.label).toBe("Connect again");
  });

  it("says Claude's state from the real probe in setup state", () => {
    expect(claudeState(200, { claude: { installed: true, signedIn: true, ranOut: false, plan: "max" } })).toEqual({ installed: true, signedIn: true, ranOut: false, plan: "max" });
    expect(claudeRow(claudeState(200, { claude: { installed: true, signedIn: true, plan: "max" } })!)).toMatchObject({ detail: "Thinking for every Weemuu · Max account", pill: { text: "Connected" } });
    expect(claudeRow(claudeState(200, { claude: { installed: true, signedIn: false, ranOut: true } })!)).toMatchObject({ pill: { tone: "failed", text: "Signed out" }, action: { label: "Sign in again" } });
    expect(claudeState(401, null)).toBeNull();
    expect(claudeState(200, { claude: {} })).toBeNull();
  });

  it("maps access to and from the roles body; a pasted token stays read only", () => {
    const c = conn({ roles: ["designer", "tech_lead"], roleLevels: { designer: "read", tech_lead: "write" } });
    // A token never writes: a stored write shows and saves as read.
    expect(accessOf(c, "tech_lead")).toBe("read");
    expect(accessOf(c, "designer")).toBe("read");
    expect(accessOf(conn({ roles: ["designer"] }), "designer")).toBe("read");
    expect(accessOf(c, "writer")).toBe("none");
    expect(rolesBody({ designer: "read", tech_lead: "write", writer: "none" })).toEqual([{ role: "designer", level: "read" }, { role: "tech_lead", level: "read" }]);
    expect(mayWrite(c)).toBe(false);
    expect(mayWrite(conn({ kind: "api_key", provider: "gemini" }))).toBe(false);
    expect(mayWrite(conn({ kind: "server", provider: "ssh" }))).toBe(false);
    expect(ACCESS_CHOICES.map((a) => a.label)).toEqual(["No access", "Read"]);
    expect(accessChoices(false).some((a) => a.value === "write")).toBe(false);
  });

  it("offers Write on a GitHub app, and sends it", () => {
    const c = conn({ provider: "github_app", config: { method: "app", slug: "weemuu-a1" }, roles: ["designer", "tech_lead"], roleLevels: { designer: "read", tech_lead: "write" } });
    expect(mayWrite(c)).toBe(true);
    expect(accessChoices(true).map((a) => a.label)).toEqual(["No access", "Read", "Write"]);
    expect(accessOf(c, "tech_lead")).toBe("write");
    expect(accessOf(c, "designer")).toBe("read");
    expect(rolesBody({ designer: "read", tech_lead: "write" }, true)).toEqual([{ role: "designer", level: "read" }, { role: "tech_lead", level: "write" }]);
    expect(WRITE_MEANS).toContain("weemuu/ branch");
    expect(WRITE_MEANS).toContain("It merges only in projects set to Ship, after your yes.");
    expect(rolesWords(c.roles, ROLES, c.roleLevels)).toBe("Designer and Tech Lead (write)");
  });

  it("says how to let an app that may only read open pull requests", () => {
    const app = (config: Connection["config"]) => conn({ provider: "github_app", config: { method: "app", ...config } });
    // Unknown, or known to write: nothing to do.
    expect(appWriteFix(app({ slug: "weemuu-a1" }))).toBeNull();
    expect(appWriteFix(app({ slug: "weemuu-a1", canWrite: true }))).toBeNull();
    expect(appWriteFix(app({ slug: "weemuu-a1", canWrite: false }))).toMatchObject({ label: "Let Weemuu open pull requests", href: "https://github.com/settings/apps/weemuu-a1/permissions" });
    expect(appWriteFix(app({ slug: "weemuu-a1", canWrite: false }))!.then).toContain("accept the new permissions on the app's installation");
    // No slug: the installation's settings.
    expect(appWriteFix(app({ canWrite: false, manageUrl: "https://github.com/settings/installations/77" }))!.href).toBe("https://github.com/settings/installations/77");
    expect(appWriteFix(app({ canWrite: false, slug: "../x", manageUrl: "javascript:x" }))).toBeNull();
    // A pasted token never writes, so it has nothing to fix.
    expect(appWriteFix(conn({ config: { canWrite: false, slug: "x" } }))).toBeNull();
  });

  it("names the Weemuus who have each role", () => {
    expect(roleRows(ROLES, [{ name: "Duuni", role: "Tech Lead" }, { name: "Feeni", role: "designer" }])).toEqual([
      { role: "designer", label: "Designer", who: "Feeni · Designer", filled: true },
      { role: "tech_lead", label: "Tech Lead", who: "Duuni · Tech Lead", filled: true },
    ]);
    expect(roleRows(ROLES, [])[0]!.who).toBe("Designer");
  });

  it("shows the roles someone has, and any with access; folds the rest away", () => {
    const rows = roleRows(ROLES, [{ name: "Duuni", role: "Tech Lead" }]);
    const got = splitRoles(rows, (role) => role === "designer");
    expect(got.shown.map((r) => r.role)).toEqual(["designer", "tech_lead"]);
    expect(splitRoles(rows, () => false).shown.map((r) => r.role)).toEqual(["tech_lead"]);
    expect(splitRoles(rows, () => false).later.map((r) => r.role)).toEqual(["designer"]);
  });

  it("reads a server address as user@host[:port]", () => {
    expect(parseAddress(" deploy@203.0.113.40 ")).toEqual({ ok: true, user: "deploy", host: "203.0.113.40" });
    expect(parseAddress("deploy@tiles.example.org:2222")).toEqual({ ok: true, user: "deploy", host: "tiles.example.org", port: 2222 });
    expect(parseAddress("deploy@[2001:db8::1]")).toEqual({ ok: true, user: "deploy", host: "2001:db8::1" });
    expect(parseAddress("203.0.113.40").ok).toBe(false);
    expect(parseAddress("deploy@host:70000").ok).toBe(false);
    expect(parseAddress("deploy@host; rm -rf /").ok).toBe(false);
    expect(serverAddress({ host: "h", user: "u", port: 2222 })).toBe("u@h:2222");
  });

  it("takes a server's setup only as crew-server sends it, with Weemuu's key line", () => {
    const pub = `ssh-ed25519 ${"A".repeat(68)} weemuu-tiles.example.org`;
    const existing = `from="198.51.100.7",${KEY_OPTIONS} ${pub}`;
    expect(isServerSetup({ setupScript: null, authorizedKeysLine: existing, cleanupScript: "sed -i …" })).toBe(true);
    expect(isServerSetup({ setupScript: "set -eu", authorizedKeysLine: `restrict,command="/usr/local/lib/weemuu/check" ${pub}`, cleanupScript: "userdel -r weemuu" })).toBe(true);
    expect(isServerSetup({ setupScript: null, authorizedKeysLine: `command="sh",${KEY_OPTIONS} ${pub}`, cleanupScript: "x" })).toBe(false);
    expect(isServerSetup({ setupScript: null, authorizedKeysLine: existing, cleanupScript: null })).toBe(false);
  });

  it("says the save in the design's words", () => {
    expect(savedWords({ connection: key(), models: [] })).toBe("Works. Saved as …x7Qa.");
    expect(savedWords({ connection: key({ status: "untested", provider: "openai", secretHint: null }), models: null })).toMatch(/^Saved\. /);
  });
});

describe("the tester's #92 findings", () => {
  it("says a missing key's fix once", () => {
    const why = "The server didn't take Weemuu's key. Add the line to ~/.ssh/authorized_keys for that user, then Test again.";
    expect(testFailedWords({ kind: "server", statusReason: why })).toBe("Permission denied. The key isn't on the server yet. Add the line, then test again.");
    expect(testFailedWords({ kind: "server", statusReason: "Weemuu couldn't reach the server on that address and port." })).toBe("Weemuu couldn't reach the server on that address and port.");
  });
  it("says a token GitHub didn't accept plainly, offering sign-in only with the device flow", () => {
    expect(tokenWords("github_expired", "x")).toBe("GitHub didn't accept this token. Check you copied all of it, and that it has Contents read access to the repos.");
    expect(tokenWords("github_rejected", "x")).toMatch(/Contents read access/);
    expect(tokenWords("github_unreachable", "Weemuu can't reach GitHub.")).toBe("Weemuu can't reach GitHub.");
  });
});

describe("GitHub app", () => {
  const app = (config: Record<string, string | number | null>, over: Partial<Connection> = {}): Connection => ({
    id: "c1",
    kind: "github",
    provider: "github_app",
    label: "GitHub",
    config,
    roles: [],
    status: "ok",
    statusReason: null,
    readable: true,
    testedAt: null,
    lastUsedAt: null,
    createdAt: "2026-11-22T10:00:00.000Z",
    updatedAt: "2026-11-22T10:00:00.000Z",
    repos: ["tmlunde/crew-sandbox"],
    ...over,
  });

  it("reads GitHub's way back, and nothing else", () => {
    expect(readAppReturn("#github-app=created&code=c1&state=s1")).toEqual({ step: "created", code: "c1", state: "s1" });
    expect(readAppReturn("#github-app=installed&installation_id=9001&state=s2")).toEqual({ step: "installed", installationId: "9001", state: "s2" });
    expect(readAppReturn("#github-app=installed&installation_id=9001")).toEqual({ step: "installed", installationId: "9001", state: null });
    expect(readAppReturn("#github-app=installed&installation_id=x9")).toBeNull();
    expect(readAppReturn("#github-app=created&code=c1")).toBeNull();
    // An app made from onboarding says so, and only that way back is read.
    expect(readAppReturn("#github-app=installed&installation_id=9001&back=setup%3Agithub")).toEqual({ step: "installed", installationId: "9001", state: null, back: "setup:github" });
    expect(readAppReturn("#github-app=installed&installation_id=9001&back=%2Fevil")).toEqual({ step: "installed", installationId: "9001", state: null });
    expect(readAppReturn("#github")).toBeNull();
  });

  it("says what Weemuu can read, in short names", () => {
    expect(canReadWords(["tmlunde/crew-sandbox"])).toBe("Connected, can read: crew-sandbox");
    expect(canReadWords(["a/one", "a/two", "a/three", "a/four", "a/five"])).toBe("Connected, can read: one, two, three and 2 more");
    expect(canReadWords([])).toMatch(/shares no repos/);
  });

  it("is a row that says installed or not, and Reconnect when it ran out", () => {
    expect(connectionRow(app({ method: "app", installationId: 9001, account: "example-org" })).detail).toBe("1 repo · on example-org");
    expect(connectionRow(app({ method: "app", installationId: null }, { status: "untested", repos: [] })).pill.text).toBe("Not finished");
    const gone = connectionRow(app({ method: "app", installationId: 9001 }, { status: "expired", statusReason: "GitHub says this app's install isn't valid any more. Reconnect." }));
    expect(gone.action.label).toBe("Reconnect");
    expect(isApp(app({ method: "app" }, { provider: "github" }))).toBe(true);
    expect(appInstalled(app({ method: "app", installationId: null }))).toBe(false);
  });

  it("links to GitHub to uninstall and delete, only at github.com", () => {
    expect(appRemoveLinks(app({ manageUrl: "https://github.com/settings/installations/9001", slug: "weemuu-brightframe" }))).toEqual([
      { label: "Uninstall it on GitHub", href: "https://github.com/settings/installations/9001" },
      { label: "Delete the app on GitHub", href: "https://github.com/settings/apps/weemuu-brightframe/advanced" },
    ]);
    expect(appRemoveLinks(app({ manageUrl: "https://evil.example/x", slug: "../x" }))).toEqual([]);
  });

  it("accepts a null config value, as an app's installationId before the install", () => {
    expect(isConnection(app({ method: "app", installationId: null }))).toBe(true);
  });
});

describe("a pasted token's weaknesses", () => {
  const tok = (config: Record<string, string | number | boolean | string[]>) =>
    ({ kind: "github", provider: "github", config }) as Pick<Connection, "kind" | "provider" | "config">;
  it("flags a broad classic token and repos it can read beyond the picks", () => {
    expect(tokenWarnings(tok({ tokenKind: "classic", broadScope: true, unpickedRepos: 1 }))).toEqual(["This token can write to all your repos.", "This token can also read 1 repo you didn't pick."]);
    expect(tokenWarnings(tok({ tokenKind: "fine_grained", broadScope: false, unpickedRepos: 0 }))).toEqual([]);
    expect(tokenWarnings({ kind: "github", provider: "github_app", config: { method: "app", broadScope: true } })).toEqual([]);
  });
});

describe("merging and servers, lean (part 2)", () => {
  it("merging is the project's access now: one line where the switches were", () => {
    expect(MERGE_PER_PROJECT).toBe("Set per project: Off / Read / Work / Ship. At Ship, Weemuu may merge a task's pull request after your yes.");
  });
  it("a server's grants: one per Weemuu, read or write, none left out", () => {
    expect(grantsBody({ a1: "read", a2: "none", a3: "write" })).toEqual([{ agentId: "a1", level: "read" }, { agentId: "a3", level: "write" }]);
    expect(isConnection(conn({ grants: [{ agentId: "a1", level: "write" }] }))).toBe(true);
    expect(isConnection({ ...conn(), grants: [{ agentId: "a1", level: "root" }] })).toBe(false);
  });
  it("reads the Weemuus the list sends for the grants", () => {
    const list = { connections: [], roles: [], kinds: ["server"], spentThisMonthUsd: {}, agents: [{ id: "a1", name: "Olli", role: "ops" }] };
    expect(isConnectionsList(list)).toBe(true);
    expect(isConnectionsList({ ...list, agents: [{ id: 1 }] })).toBe(false);
  });
});


describe("AWS Amplify (Weemuu's own key)", () => {
  const key = conn({ id: "a1", kind: "api_key", provider: "amplify", label: "AWS Amplify", roles: [], secretHint: null, config: { region: "eu-north-1", accessKeyId: "AKIAIOSFODNN7EXAMPLE", sees: "Sees 2 apps: earnestio-app (example-org/earnestio-app, main), light-site (example-org/light-site, main)" } });

  it("its row: named AWS Amplify, with what its last Test saw, else its region and key id", () => {
    expect(isAmplify(key)).toBe(true);
    expect(connectionRow(key)).toMatchObject({ name: "AWS Amplify", detail: "Sees 2 apps: earnestio-app (example-org/earnestio-app, main), light-site (example-org/light-site, main)", pill: { tone: "ok" } });
    expect(amplifyDetail(conn({ ...key, config: { region: "eu-west-1", accessKeyId: "AKIAIOSFODNN7EXAMPLE" } }))).toBe("eu-west-1 · key AKIAIOSFODNN7EXAMPLE");
    expect(savedWords({ connection: key, models: null })).toBe("Works. Sees 2 apps: earnestio-app (example-org/earnestio-app, main), light-site (example-org/light-site, main).");
    expect(AMPLIFY_ROW).toMatchObject({ name: "AWS Amplify", action: { kind: "connect" } });
  });

  it("the two parts are checked before they go: an IAM user's key, never a temporary one", () => {
    expect(awsKeyError("AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY")).toBeNull();
    expect(awsKeyError("ASIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY")).toMatchObject({ field: "id", text: expect.stringMatching(/temporary/) });
    expect(awsKeyError("AKIAIOSFODNN7EXAMPLE", "short")).toMatchObject({ field: "secret" });
  });

  it("the policy is Amplify's ten actions and nothing else; the regions start with eu-north-1", () => {
    const p = JSON.parse(AMPLIFY_POLICY) as { Statement: { Effect: string; Action: string[]; Resource: string }[] };
    expect(p.Statement).toHaveLength(1);
    expect(p.Statement[0]!.Action).toEqual(["amplify:ListApps", "amplify:GetApp", "amplify:ListBranches", "amplify:GetBranch", "amplify:ListJobs", "amplify:GetJob", "amplify:ListDomainAssociations", "amplify:GetDomainAssociation", "amplify:StartJob", "amplify:CreateDomainAssociation"]);
    expect(AMPLIFY_REGIONS[0]!.value).toBe("eu-north-1");
  });

  it("the add sends both parts in the body only, with the region beside them", async () => {
    const sent: { path: string; init: unknown }[] = [];
    const send: Send = async (path, init) => (sent.push({ path, init }), { status: 201, body: { connection: key } });
    const r = await connectionsApi(send).addAmplify({ accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "eu-north-1" });
    expect(r.ok).toBe(true);
    expect(sent).toEqual([{ path: "/api/connections", init: { method: "POST", body: { kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" }, config: { region: "eu-north-1" } } } }]);
  });
});
