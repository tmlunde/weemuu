// Set up › Connections at phone and desktop sizes: the list in each state, every panel, and
// the owner's paths (GitHub sign-in and repos, who can use it, a Gemini key and its model, a
// server's key line, its test and each Weemuu's grant on it). crew-server is faked in the browser,
// with state, so a save shows up on the next read; changes go in one PATCH /api/connections/:id
// (lean spec §3). No secret ever comes back.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextColumnsWide, expectTextSizes, expectTouchTargets } from "./checks.ts";

const ROLES = [
  { id: "tech_lead", label: "Tech Lead" },
  { id: "designer", label: "Designer" },
  { id: "writer", label: "Writer" },
];
/** The Weemuus GET /api/connections sends, for a server's grants (and who has each role). */
const AGENTS = [
  { id: "a1", name: "Duuni", role: "tech_lead" },
  { id: "a2", name: "Feeni", role: "designer" },
];
const AT = "2026-11-20T10:00:00.000Z";
// A fake public key, made at run time so no key-looking text is in the repo.
const PUB = `ssh-ed25519 ${"A".repeat(68)} weemuu-tiles.example.org`;
const LINE = `no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ${PUB}`;
const GH_ID = "11111111-1111-4111-8111-111111111111";
const SRV_ID = "22222222-2222-4222-8222-222222222222";
const KEY_ID = "33333333-3333-4333-8333-333333333333";
const LOCAL_ID = "44444444-4444-4444-8444-444444444444";

type Conn = Record<string, unknown> & { id: string; kind: string; roles: string[] };
const base = { statusReason: null, readable: true, testedAt: AT, lastUsedAt: null, createdAt: AT, updatedAt: AT, secretHint: null, repos: [] as string[], roleLevels: {} as Record<string, string> };
const gh = (over: Partial<Conn> = {}): Conn => ({ ...base, id: GH_ID, kind: "github", provider: "github", label: "GitHub (brightframe-bot)", config: { login: "brightframe-bot", method: "device" }, roles: ["tech_lead", "designer"], roleLevels: { tech_lead: "write", designer: "read" }, status: "ok", repos: ["brightframe/web", "brightframe/reports-api"], ...over });
const srv = (over: Partial<Conn> = {}): Conn => ({ ...base, id: SRV_ID, kind: "server", provider: "ssh", label: "tiles-02", config: { host: "203.0.113.40", user: "deploy", port: 22, publicKey: PUB }, roles: [], status: "failed", statusReason: "Permission denied (publickey).", ...over });
/** This server (provider local): no address, no key, no grants. */
const local = (over: Partial<Conn> = {}): Conn => ({ ...base, id: LOCAL_ID, kind: "server", provider: "local", label: "This server · web-1", config: {}, roles: [], status: "ok", ...over });
const key = (over: Partial<Conn> = {}): Conn => ({ ...base, id: KEY_ID, kind: "api_key", provider: "gemini", label: "Gemini", config: { models: ["imagen-4", "imagen-4-fast"] }, roles: ["designer"], status: "ok", secretHint: "x7Qa", ...over });
const AMP_ID = "77777777-7777-4777-8777-777777777777";
/** AWS Amplify: Weemuu's own key, so no roles. */
const amp = (over: Partial<Conn> = {}): Conn => ({ ...base, id: AMP_ID, kind: "api_key", provider: "amplify", label: "AWS Amplify", config: { region: "eu-north-1", accessKeyId: "AKIA" + "EXAMPLE0000000000", sees: "Sees 2 apps: earnestio-app (example-org/earnestio-app, main), light-site (example-org/light-site, main)" }, roles: [], status: "ok", ...over });
const APP_CONFIG = { method: "app", appId: 101, slug: "weemuu-brightframe", installationId: 9001, account: "brightframe", manageUrl: "https://github.com/settings/installations/9001" };
const ghApp = (over: Partial<Conn> = {}): Conn => gh({ provider: "github_app", label: "GitHub", config: APP_CONFIG, roles: [], roleLevels: {}, repos: ["brightframe/web"], ...over });
const REPOS = [
  { fullName: "brightframe/web", private: false, defaultBranch: "main", description: null },
  { fullName: "brightframe/reports-api", private: true, defaultBranch: "main", description: null },
  { fullName: "brightframe/old-site", private: false, defaultBranch: "master", description: null },
];

interface World {
  connections: Conn[];
  deviceFlow: boolean;
  claude: { installed: boolean; signedIn: boolean; ranOut: boolean; plan: string | null };
  device: { state: string; polls: number } | null;
  /** Every request body the page sent, by "METHOD path". */
  sent: { at: string; body: unknown }[];
  testResult: "ok" | "failed";
  tokenRejected?: boolean;
  /** The app flow's state check fails: expired or used. */
  appStateBad?: boolean;
  /** No Weemuu yet (before the Tech Lead joins). */
  noAgents?: boolean;
  /** What crew-server built for each server: its setup block, key line and cleanup block. */
  setups?: Record<string, { setupScript: string | null; authorizedKeysLine: string; cleanupScript: string }>;
  /** This server's agent user (GET /api/servers/:id agents): ready unless told. */
  agentUser?: { name: string | null; ready: boolean };
  /** Telegram's state (GET /api/telegram). */
  telegram?: Record<string, unknown>;
  /** The project that holds a repo already, by repo. */
  repoProjects?: Record<string, { id: string; name: string }>;
}

function world(over: Partial<World> = {}): World {
  return { connections: [gh(), srv(), key()], deviceFlow: true, claude: { installed: true, signedIn: true, ranOut: false, plan: "max" }, device: null, sent: [], testResult: "ok", ...over };
}

async function open(page: Page, w: World, hash = ""): Promise<void> {
  await page.route("**/api/**", (route) => answer(route, w));
  await page.goto(`/connections.html${hash}`);
  await page.locator("main h1").waitFor();
  if (hash) await page.locator("dialog[open] h2").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

function answer(route: Route, w: World) {
  const req = route.request();
  const url = new URL(req.url());
  const p = url.pathname;
  const m = req.method();
  const body = req.postData() ? JSON.parse(req.postData()!) : null;
  if (m !== "GET") w.sent.push({ at: `${m} ${p}`, body });
  const json = (status: number, b: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
  const find = (id: string) => w.connections.find((c) => c.id === id)!;
  if (p === "/api/connections" && m === "GET") return json(200, { connections: w.connections, roles: ROLES, kinds: ["github", "api_key", "server"], github: { deviceFlow: w.deviceFlow }, spentThisMonthUsd: { [KEY_ID]: 3.2 }, agents: w.noAgents ? [] : AGENTS });
  // This server: one press adds it, or answers the one there is.
  if (p === "/api/servers/this" && m === "POST") {
    const had = w.connections.find((c) => c.provider === "local");
    if (had) return json(200, { server: { connection: had }, created: false });
    const made = local();
    w.connections.push(made);
    return json(201, { server: { connection: made }, created: true });
  }
  // This server's entry (its switch), and the switch itself.
  const lm = /^\/api\/servers\/([0-9a-f-]{36})$/.exec(p);
  if (lm) {
    const c = w.connections.find((x) => x.id === lm[1] && x.provider === "local");
    if (!c) return json(404, { error: "not_found" });
    const who = w.agentUser ?? { name: "weemuu-agent", ready: true };
    const entry = () => ({ connection: c, checkedAt: AT, checking: false, error: null, memory: null, disk: null, load: null, services: [], deploys: [], flags: null, schedule: { everyHours: null }, projects: [], grants: [], agents: { mayUse: (c.config as Record<string, unknown>).agentsMayUse === true, ...who } });
    if (m === "GET") return json(200, { ...entry(), history: [] });
    const b = JSON.parse(route.request().postData() ?? "{}") as { agentsMayUse?: boolean };
    if (b.agentsMayUse && !who.ready) return json(409, { error: "no_agent_user", message: "Set up the agent user first (scripts/agent-user.sh): without it, commands would run as Weemuu itself, which holds every key." });
    c.config = { ...(c.config as object), agentsMayUse: b.agentsMayUse === true };
    return json(200, entry());
  }
  if (p === "/api/setup/state") return json(200, { signedIn: true, next: null, claude: w.claude });
  if (p === "/api/telegram" && m === "GET") return json(200, w.telegram ?? { connected: false, bot: null, paired: null, pairLink: null, pairExpires: null });
  if (p === "/api/telegram" && m === "POST") {
    if (body.token !== "123456789:AAbbccddeeffgghhiijjkkllmmnnooppqqr") return json(400, { error: "bad_token", message: "Telegram doesn't know that token. Copy it again from BotFather." });
    w.telegram = { connected: true, bot: "weemuu_photon_bot", paired: null, pairLink: "https://t.me/weemuu_photon_bot?start=abcdef0123456789abcd", pairExpires: new Date(Date.now() + 600_000).toISOString() };
    return json(200, w.telegram);
  }
  if (p === "/api/telegram/test") return json(200, { sent: true });
  if (p === "/api/queue") return json(200, { items: [] });
  if (p === "/api/connections" && m === "POST") {
    if (body.kind === "server") {
      const setup = body.mode !== "existing";
      const user = setup ? "weemuu" : body.user;
      const flags = setup ? undefined : { keyAnyCommand: true, userSudo: null, dockerGroup: null, rootLogin: null, passwordLogin: null, sharedUser: null };
      const c = srv({ id: "44444444-4444-4444-8444-444444444444", label: body.label, config: { host: body.host, user, port: body.port ?? 22, publicKey: PUB, ...(flags ? { flags, access: "full" } : {}) }, status: "untested", statusReason: null });
      w.connections.push(c);
      const from = body.from ? `from="${body.from}",` : "";
      const line = setup ? `restrict,command="/usr/local/lib/weemuu/check"${from ? `,${from.slice(0, -1)}` : ""} ${PUB}` : `${from}${LINE}`;
      const made = { setupScript: setup ? `set -eu\nuseradd --system --create-home weemuu\ninstall -d -m 700 -o weemuu ~weemuu/.ssh\necho '${line}' >> ~weemuu/.ssh/authorized_keys` : null, authorizedKeysLine: line, cleanupScript: setup ? "userdel -r weemuu\nrm -f /usr/local/lib/weemuu/check" : `sed -i '/weemuu-/d' ~${user}/.ssh/authorized_keys` };
      w.setups = { ...w.setups, [c.id]: made };
      return json(201, { connection: c, ...made });
    }
    if (body.kind === "api_key" && body.provider === "amplify") {
      const c = amp({ id: "77777777-7777-4777-8777-777777777777", config: { region: body.config.region, accessKeyId: body.secret.accessKeyId, sees: "Sees 2 apps: earnestio-app (example-org/earnestio-app, main), light-site (example-org/light-site, main)" } });
      w.connections.push(c);
      return json(201, { connection: c });
    }
    if (body.kind === "api_key") {
      const c = key({ id: "55555555-5555-4555-8555-555555555555", provider: body.provider, label: body.label, roles: body.roles ?? [], secretHint: body.secret.slice(-4) });
      w.connections.push(c);
      return json(201, { connection: c, models: [{ id: "imagen-4", displayName: "Imagen 4", recommended: true }, { id: "imagen-4-fast", displayName: "Imagen 4 Fast", recommended: false }] });
    }
    if (w.tokenRejected) return json(400, { error: "github_expired", message: "GitHub says the token has run out or was revoked." });
    // A token beside the app (repos on other accounts) is a connection of its own.
    const beside = w.connections.some((x) => x.kind === "github") ? { id: "66666666-6666-4666-8666-666666666666", label: "GitHub token" } : {};
    const c = gh({ ...beside, repos: [], roles: (body.roles ?? []).map((r: { role: string }) => r.role), roleLevels: {} });
    w.connections.push(c);
    return json(201, { connection: c });
  }
  if (p === "/api/connections/github/app/start") return json(200, { action: "https://github.com/settings/apps/new?state=s1", manifest: JSON.stringify({ name: "Weemuu brightframe" }) });
  if (p === "/api/connections/github/app/finish") {
    if (w.appStateBad) return json(409, { error: "github_app_state" });
    const c = ghApp({ status: "untested", config: { ...APP_CONFIG, installationId: null, account: undefined, manageUrl: undefined }, repos: [] });
    w.connections = [...w.connections.filter((x) => x.kind !== "github"), c];
    return json(201, { connection: c, installUrl: "https://github.com/apps/weemuu-brightframe/installations/new?state=s2" });
  }
  if (p === "/api/connections/github/app/install") {
    const c = ghApp();
    w.connections = [...w.connections.filter((x) => x.kind !== "github"), c];
    return json(200, { connection: c });
  }
  const sm = /^\/api\/connections\/([0-9a-f-]{36})\/server-setup$/.exec(p);
  if (sm) {
    const made = w.setups?.[sm[1]!] ?? { setupScript: null, authorizedKeysLine: LINE, cleanupScript: "sed -i '/weemuu-tiles/d' ~deploy/.ssh/authorized_keys" };
    return find(sm[1]!) ? json(200, made) : json(404, { error: "not_found" });
  }
  const cm = /^\/api\/connections\/([0-9a-f-]{36})(?:\/([\w-]+))?$/.exec(p);
  if (cm) {
    const c = find(cm[1]!);
    const sub = cm[2];
    if (sub === "repos" && m === "GET") return json(200, { repos: REPOS.map((r) => ({ ...r, allowed: (c.repos as string[]).includes(r.fullName.toLowerCase()), project: w.repoProjects?.[r.fullName] ?? null })) });
    // The old PUT sub-routes are gone: one PATCH changes what it's sent.
    if (sub && sub !== "test") return json(404, { error: "not_found" });
    if (m === "PUT") return json(405, { error: "method_not_allowed" });
    if (m === "PATCH") {
      if (body.repos) c.repos = body.repos.map((r: string) => r.toLowerCase()).sort();
      if (body.roles) {
        c.roles = body.roles.map((r: string | { role: string }) => (typeof r === "string" ? r : r.role));
        c.roleLevels = Object.fromEntries(body.roles.map((r: string | { role: string; level: string }) => (typeof r === "string" ? [r, "read"] : [r.role, r.level])));
      }
      if (body.grants) c.grants = body.grants;
      if (body.model) (c.config as Record<string, unknown>).model = body.model;
      if ("monthlyCapUsd" in body) (c.config as Record<string, unknown>).monthlyCapUsd = body.monthlyCapUsd;
      if (body.secret) Object.assign(c, { status: "untested", statusReason: null });
    }
    if (sub === "test") {
      Object.assign(c, w.testResult === "ok" ? { status: "ok", statusReason: null } : { status: "failed", statusReason: "Permission denied (publickey)." });
      if (w.testResult === "ok" && c.kind === "server") {
        const own = (c.config as Record<string, unknown>).user === "weemuu";
        Object.assign(c.config as Record<string, unknown>, {
          access: own ? "read_only" : "full",
          flags: own ? { keyAnyCommand: false, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: false, sharedUser: false } : { keyAnyCommand: true, userSudo: true, dockerGroup: null, rootLogin: false, passwordLogin: true, sharedUser: true },
        });
      }
      return json(200, { connection: c });
    }
    if (m === "DELETE") {
      w.connections = w.connections.filter((x) => x !== c);
      return route.fulfill({ status: 204 });
    }
    return json(200, { connection: c });
  }
  return json(404, { error: "not_found" });
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const STATES: [string, () => World, string][] = [
  ["the list", () => world(), ""],
  ["nothing connected yet", () => world({ connections: [], claude: { installed: true, signedIn: false, ranOut: true, plan: null } }), ""],
  ["Claude signed out", () => world({ claude: { installed: true, signedIn: false, ranOut: false, plan: null } }), "#claude"],
  ["connect GitHub", () => world({ connections: [] }), "#github"],
  ["GitHub app", () => world({ connections: [ghApp()] }), `#c/${GH_ID}`],
  ["GitHub app to reconnect", () => world({ connections: [ghApp({ status: "expired", statusReason: "GitHub says this app's install isn't valid any more. Reconnect." })] }), `#c/${GH_ID}`],
  ["GitHub", () => world(), `#c/${GH_ID}`],
  ["who can use GitHub", () => world(), `#c/${GH_ID}/who`],
  ["who can use a GitHub app, with Write", () => world({ connections: [ghApp({ roles: ["tech_lead"], roleLevels: { tech_lead: "write" } })] }), `#c/${GH_ID}/who`],
  ["a GitHub app with repos (merging is per project)", () => world({ connections: [ghApp({ repos: ["brightframe/web", "brightframe/scan"] })] }), `#c/${GH_ID}`],
  ["a GitHub app that may only read", () => world({ connections: [ghApp({ config: { ...APP_CONFIG, canWrite: false }, roles: ["tech_lead"], roleLevels: { tech_lead: "write" } })] }), `#c/${GH_ID}`],
  ["a server that failed", () => world(), `#c/${SRV_ID}`],
  ["add a server", () => world(), "#new-server"],
  ["Gemini", () => world(), `#c/${KEY_ID}`],
  ["add a connection", () => world(), "#add"],
  ["add AWS Amplify", () => world(), "#new-amplify"],
  ["AWS Amplify", () => world({ connections: [gh(), amp()] }), `#c/${AMP_ID}`],
  ["this server, to add", () => world(), "#this-server"],
  ["this server", () => world({ connections: [gh(), local()] }), `#c/${LOCAL_ID}`],
  ["this server, Weemuus may use it", () => world({ connections: [gh(), local({ config: { agentsMayUse: true } })] }), `#c/${LOCAL_ID}`],
];

for (const [name, w, hash] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }, info) => {
    await open(page, w(), hash);
    await foundations(page);
    const dir = process.env.CONN_SHOTS;
    if (dir) await page.screenshot({ path: `${dir}/${info.project.name}-${name.replace(/\W+/g, "-")}.png`, fullPage: !hash });
  });
}

test("a shared repo in no project offers Make a project; one in a project names it", async ({ page }, info) => {
  await open(page, world({ repoProjects: { "brightframe/reports-api": { id: "forecast", name: "Forecast" } } }), `#c/${GH_ID}`);
  const d = page.getByRole("dialog");
  const make = d.getByRole("link", { name: "Make a project from brightframe/web" });
  await expect(make).toHaveAttribute("href", "/new-project.html?repo=brightframe%2Fweb");
  await expect(d.getByRole("link", { name: "In Forecast" })).toHaveAttribute("href", "/conversations.html?id=forecast");
  // A repo Weemuu may not see yet has neither: share it first.
  await expect(d.getByRole("link", { name: /Make a project from brightframe\/old-site/ })).toHaveCount(0);
  await foundations(page);
  if (process.env.CONN_SHOTS) await page.screenshot({ path: `${process.env.CONN_SHOTS}/conn-make-project-${info.project.name}.png`, fullPage: true });
});

test("each repo's project line sits under its own name, nearer it than the next repo; a repo just shared offers Make a project at once", async ({ page }, info) => {
  await open(page, world({ repoProjects: { "brightframe/reports-api": { id: "forecast", name: "Forecast" } } }), `#c/${GH_ID}`);
  const d = page.getByRole("dialog");
  const own = d.locator(".conn-repo-row").filter({ hasText: "brightframe/reports-api" });
  // The "In Forecast" line is inside its own repo's unit.
  const inX = own.getByRole("link", { name: "In Forecast" });
  await expect(inX).toBeVisible();
  // Its line is closer to its own name than to the next repo's.
  const next = own.locator("xpath=following-sibling::*[contains(@class,'conn-repo-row')][1]").locator(".conn-check");
  const [l, n, x] = [await own.locator(".conn-check").boundingBox(), await next.boundingBox(), await inX.boundingBox()];
  expect(x!.y - (l!.y + l!.height)).toBeLessThan(n!.y - (x!.y + x!.height));
  // Share old-site and save: Make a project shows for it without a reload.
  await d.getByRole("checkbox", { name: /brightframe\/old-site/ }).check();
  await d.getByRole("button", { name: "Save repos" }).click();
  await expect(d.getByRole("link", { name: "Make a project from brightframe/old-site" })).toBeVisible();
  await foundations(page);
  if (process.env.CONN_SHOTS) await page.screenshot({ path: `${process.env.CONN_SHOTS}/conn-repo-rows-${info.project.name}.png`, fullPage: true });
});

test.describe("Connections", () => {
  test("merging is set per project now: one line where the switches were, no switch, nothing sent", async ({ page }) => {
    const w = world({ connections: [ghApp({ repos: ["brightframe/web", "brightframe/scan"] })] });
    await open(page, w, `#c/${GH_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("region", { name: "Merging" })).toContainText("Set per project: Off / Read / Work / Ship.");
    await expect(d.getByRole("switch")).toHaveCount(0);
    expect(w.sent.some((s) => s.at.endsWith("/merge") || s.at.endsWith("/no-ci"))).toBe(false);
    await foundations(page);
  });

  test("a pasted token has no merge switch", async ({ page }) => {
    await open(page, world(), `#c/${GH_ID}`);
    await expect(page.locator("dialog[open]").getByRole("switch")).toHaveCount(0);
  });

  test("lists each connection with words in its pill and one action", async ({ page }) => {
    await open(page, world());
    const rows = page.getByRole("list", { name: "Connections" }).getByRole("listitem");
    await expect(rows.nth(0)).toContainText("Claude");
    await expect(rows.nth(0)).toContainText("Thinking for every Weemuu · Max account");
    await expect(rows.nth(0)).toContainText("Connected");
    await expect(rows.nth(1)).toContainText("2 repos · signed in as brightframe-bot");
    await expect(rows.nth(2)).toContainText("Permission denied. The key isn't on the server yet.");
    await expect(rows.nth(2).getByRole("link", { name: "Fix: Server · tiles-02" })).toBeVisible();
    await expect(rows.nth(3)).toContainText("Ends …x7Qa");
    // Adding API keys waits for the owner's go.
    await expect(page.getByText("Another API key")).toHaveCount(0);
    await expect(page.getByText("Gemini API key")).toHaveCount(1);
    // No secret, or anything that looks like one, is on the page.
    await expect(page.locator("body")).not.toContainText("ghp_");
  });

  test("Connect GitHub is the app even when the device flow is set up: no device code", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: true });
    await open(page, w, "#github");
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("button", { name: "Connect GitHub" })).toBeVisible();
    await expect(d.getByText("On GitHub you'll click Create, then tick the repos Weemuu may read.")).toBeVisible();
    await expect(d.getByText("WDJB-MJHT")).toHaveCount(0);
    await expect(d.getByRole("link", { name: "Open github.com/login/device" })).toHaveCount(0);
    expect(w.sent.some((s) => s.at.includes("/device"))).toBe(false);
  });

  test("GitHub without the device flow: paste a token, never shown again", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: false });
    await open(page, w, "#github");
    const d = page.locator("dialog[open]");
    await d.getByText("Use a token instead").click();
    // A fine-grained token, never a classic one that can write everywhere.
    await expect(d.getByRole("link", { name: "Make a fine-grained token on github.com" })).toHaveAttribute("href", "https://github.com/settings/personal-access-tokens/new");
    await expect(d.getByText("Under Repository access, choose Only select repositories, and pick the repos Weemuu may read.")).toBeVisible();
    await expect(d.getByText("Under Repository permissions, set Contents to Read-only. Leave everything else at No access.")).toBeVisible();
    await expect(d.getByText(/repo scope/)).toHaveCount(0);
    const field = d.getByLabel("Paste the token");
    await expect(field).toHaveAttribute("type", "password");
    await field.fill("fake-token-for-the-test-0000");
    await d.getByRole("button", { name: "Test and save" }).click();
    await expect(page).toHaveURL(new RegExp(`#c/${GH_ID}/repos$`));
    await expect(page.locator("body")).not.toContainText("fake-token-for-the-test-0000");
    // Nothing picked: no role gets GitHub.
    expect(w.sent[0]!.body).toEqual({ kind: "github", secret: "fake-token-for-the-test-0000", roles: [] });
  });

  test("a token GitHub doesn't accept says so, and offers sign-in only when it's on", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: false, tokenRejected: true });
    await open(page, w, "#github");
    const d = page.locator("dialog[open]");
    await d.getByText("Use a token instead").click();
    await d.getByLabel("Paste the token").fill("never-a-real-token-0000");
    await d.getByRole("button", { name: "Test and save" }).click();
    await expect(d.getByText("GitHub didn't accept this token. Check you copied all of it, and that it has Contents read access to the repos.", { exact: true })).toBeVisible();
  });

  test("GitHub app: one button to GitHub, back to install it, then back with the repos ticked there", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: false });
    await open(page, w, "#github");
    const d = page.locator("dialog[open]");
    await expect(d.getByText("On GitHub you'll click Create, then tick the repos Weemuu may read.")).toBeVisible();
    // Who may use it is picked first; nobody by default.
    await d.getByLabel("Access for Feeni · Designer").selectOption("read");
    let posted = "";
    await page.route("https://github.com/**", (r) => {
      if (r.request().method() === "POST") posted = r.request().postData() ?? "";
      return r.fulfill({ status: 200, contentType: "text/html", body: "<title>GitHub</title><h1>GitHub</h1>" });
    });
    await d.getByRole("button", { name: "Connect GitHub" }).click();
    await expect(page).toHaveURL("https://github.com/settings/apps/new?state=s1");
    expect(new URLSearchParams(posted).get("manifest")).toBe(JSON.stringify({ name: "Weemuu brightframe" }));
    // GitHub made the app: back here with a code, on to the install page.
    await page.goto("/connections.html#github-app=created&code=c1&state=s1");
    await expect(page).toHaveURL("https://github.com/apps/weemuu-brightframe/installations/new?state=s2");
    expect(w.sent.find((s) => s.at === "POST /api/connections/github/app/finish")?.body).toEqual({ code: "c1", state: "s1" });
    // Installed: back here, connected, with the one role the owner picked.
    await page.goto("/connections.html#github-app=installed&installation_id=9001&state=s2");
    await expect(page).toHaveURL(new RegExp(`/connections.html#c/${GH_ID}$`));
    expect(w.sent.find((s) => s.at === "POST /api/connections/github/app/install")?.body).toEqual({ installationId: 9001, state: "s2" });
    expect(w.sent.find((s) => s.at === `PATCH /api/connections/${GH_ID}` && "roles" in (s.body as object))?.body).toEqual({ roles: [{ role: "designer", level: "read" }] });
    await expect(page.locator("dialog[open]")).toContainText("Connected, can read: web.");
    await expect(page.locator("dialog[open]").getByRole("link", { name: "Change the repos on GitHub" })).toHaveAttribute("href", "https://github.com/settings/installations/9001");
    // The code and the state never stay in the address bar.
    expect(await page.evaluate(() => location.href)).not.toContain("code=");
  });

  test("GitHub app: an old or used step says Start again, and keeps the token as a way out", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: false, appStateBad: true });
    await page.route("**/api/**", (route) => answer(route, w));
    await page.goto("/connections.html#github-app=created&code=c1&state=old");
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("alert")).toHaveText("That GitHub step ran out or was already used. Start again.");
    await expect(d.getByRole("button", { name: "Start again" })).toBeVisible();
    await expect(d.getByText("Use a token instead")).toBeVisible();
    await expect(page).toHaveURL(/\/connections\.html#github$/);
    await foundations(page);
  });

  test("GitHub app: back from GitHub without its state says Start again, and sends nothing", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: false });
    await page.route("**/api/**", (route) => answer(route, w));
    await page.goto("/connections.html#github-app=created&code=c1");
    await expect(page.locator("dialog[open]").getByRole("alert")).toHaveText("That GitHub step ran out or was already used. Start again.");
    expect(w.sent).toEqual([]);
  });

  test("GitHub app back from Set up: returns to Set up once installed", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: false });
    await page.route("**/api/**", (route) => answer(route, w));
    await page.route("**/setup.html*", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>Set up</title><h1>Set up</h1>" }));
    await page.goto("/connections.html");
    await page.evaluate(() => sessionStorage.setItem("weemuu.githubApp.from", "setup"));
    await page.goto("/connections.html#github-app=installed&installation_id=9001");
    await expect(page).toHaveURL(/\/setup\.html#github$/);
    expect(w.sent.find((s) => s.at === "POST /api/connections/github/app/install")?.body).toEqual({ installationId: 9001 });
    expect(w.sent.some((s) => s.at.endsWith("/roles"))).toBe(false);
  });

  test("GitHub app: Reconnect when the install is gone, and Remove links to GitHub to uninstall", async ({ page }) => {
    const w = world({ connections: [ghApp({ status: "expired", statusReason: "GitHub says this app's install isn't valid any more. Reconnect." })], deviceFlow: false });
    await open(page, w, "");
    const row = page.getByRole("listitem").filter({ hasText: "GitHub" }).first();
    await expect(row).toContainText("Expired");
    await expect(row.getByRole("link", { name: "Reconnect" })).toBeVisible();
    await open(page, w, `#c/${GH_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("button", { name: "Reconnect" })).toBeVisible();
    await d.getByRole("button", { name: "Remove GitHub" }).click();
    await expect(d.getByRole("group", { name: "Remove this connection" })).toContainText("Then uninstall the app on GitHub too");
    await d.getByRole("button", { name: "Yes, remove it" }).click();
    const done = page.locator("dialog[open]");
    await expect(done.getByRole("heading", { name: "GitHub is removed" })).toBeVisible();
    await expect(done.getByRole("link", { name: "Uninstall it on GitHub" })).toHaveAttribute("href", "https://github.com/settings/installations/9001");
    await expect(done.getByRole("link", { name: "Delete the app on GitHub" })).toHaveAttribute("href", "https://github.com/settings/apps/weemuu-brightframe/advanced");
    await foundations(page);
  });

  test("a broad token is accepted, and flagged on the card and the panel", async ({ page }) => {
    const w = world({ connections: [gh({ config: { login: "brightframe-bot", method: "token", tokenKind: "classic", scopes: ["repo"], broadScope: true, unpickedRepos: 3 } })], deviceFlow: false });
    await open(page, w, "");
    const row = page.getByRole("listitem").filter({ hasText: "brightframe-bot" });
    await expect(row).toContainText("This token can write to all your repos.");
    await expect(row).toContainText("This token can also read 3 repos you didn't pick.");
    await foundations(page);
    await open(page, w, `#c/${GH_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByText("This token can write to all your repos.")).toBeVisible();
    await expect(d.getByText("Use a narrower token")).toBeVisible();
    await foundations(page);
  });

  test("Set up's Use a token instead opens Connect GitHub with the token part open", async ({ page }) => {
    const w = world({ connections: [], deviceFlow: false });
    await open(page, w, "#github-token");
    await expect(page.locator("dialog[open]").getByLabel("Paste the token")).toBeVisible();
  });

  test("a server with no Weemuu yet says when its grants are given", async ({ page }) => {
    const w = world({ noAgents: true });
    await open(page, w, `#c/${SRV_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByText("No Weemuu yet. Once your Tech Lead has joined, give each one a level here.")).toBeVisible();
    await expect(d.getByRole("combobox")).toHaveCount(0);
    await foundations(page);
  });

  test("AWS Amplify: the policy to copy, both parts of the key and the region, then what it sees; no roles", async ({ page }) => {
    const w = world();
    await open(page, w, "#new-amplify");
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("heading", { name: "AWS Amplify" })).toBeVisible();
    await expect(d.getByLabel("The IAM policy for Weemuu's user")).toContainText('"amplify:CreateDomainAssociation"');
    await expect(d.getByLabel("Region")).toHaveValue("eu-north-1");
    await d.getByLabel("Access key ID").fill("ASIA" + "EXAMPLE0000000000");
    await d.getByLabel("Secret access key").fill("s".repeat(40));
    await d.getByRole("button", { name: "Test and save" }).click();
    await expect(d.getByText(/temporary key/)).toBeVisible();
    expect(w.sent).toEqual([]);
    await d.getByLabel("Access key ID").fill("AKIA" + "EXAMPLE0000000000");
    await d.getByLabel("Region").selectOption("eu-west-1");
    await d.getByRole("button", { name: "Test and save" }).click();
    await expect(page.locator("dialog[open]")).toContainText("Sees 2 apps: earnestio-app (example-org/earnestio-app, main)");
    expect(w.sent).toEqual([{ at: "POST /api/connections", body: { kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: { accessKeyId: "AKIA" + "EXAMPLE0000000000", secretAccessKey: "s".repeat(40) }, config: { region: "eu-west-1" } } }]);
    await expect(page.locator("dialog[open]").getByText("Who can use it")).toHaveCount(0);
  });

  test("this server: Add a connection offers it; one press adds it with no key and opens it in Servers", async ({ page }) => {
    const w = world();
    await open(page, w, "#add");
    await page.locator("dialog[open]").getByRole("link", { name: /This server/ }).click();
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("heading", { name: "This server" })).toBeVisible();
    await expect(d.getByText("No key, no ssh, nothing to run as root.", { exact: false })).toBeVisible();
    await d.getByRole("button", { name: "Check this server" }).click();
    await expect(page).toHaveURL(new RegExp(`/servers\\.html#${LOCAL_ID}$`));
    expect(w.sent).toEqual([{ at: "POST /api/servers/this", body: null }]);
  });

  test("this server's panel: where it's checked, See it in Servers and Remove; no Test, key or grants", async ({ page }) => {
    const w = world({ connections: [gh(), local()] });
    await open(page, w);
    await expect(page.locator(".conn-list").getByText("Checked here, as Weemuu's own user. No key, no ssh.")).toBeVisible();
    await open(page, w, `#c/${LOCAL_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("heading", { name: "This server · web-1" })).toBeVisible();
    await expect(d.getByRole("link", { name: "See it in Servers" })).toHaveAttribute("href", `/servers.html#${LOCAL_ID}`);
    await expect(d.getByRole("button", { name: "Test" })).toHaveCount(0);
    await expect(d.getByText("Who can use it")).toHaveCount(0);
    await expect(d.getByRole("combobox")).toHaveCount(0);
    await d.getByRole("button", { name: "Remove This server · web-1" }).click();
    const sure = d.getByRole("group", { name: "Remove this connection" });
    await expect(sure).toContainText("Weemuu stops checking the server it runs on.");
    await expect(sure).not.toContainText("cleanup block");
    await d.getByRole("button", { name: "Yes, remove it" }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    expect(w.sent).toEqual([{ at: `DELETE /api/connections/${LOCAL_ID}`, body: null }]);
  });

  test("this server's panel: Let Weemuus use this server warns first; on, Who can use it shows; Turn off hides it", async ({ page }) => {
    const w = world({ connections: [gh(), local()] });
    await open(page, w, `#c/${LOCAL_ID}`);
    const d = page.locator("dialog[open]");
    const sw = d.getByRole("switch", { name: "Let Weemuus use this server" });
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect(d.getByText("Who can use it")).toHaveCount(0);
    await sw.click();
    const ask = d.getByRole("group", { name: "Let your Weemuus use this server?" });
    await expect(ask).toContainText("Anything that user may do on this machine, they may do");
    await foundations(page);
    await ask.getByRole("button", { name: "Let them use it" }).click();
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await expect(d.getByText("Who can use it")).toBeVisible();
    await expect(d.getByText("Your Weemuus may use this server, as weemuu-agent.", { exact: false })).toBeVisible();
    await d.getByRole("button", { name: "Turn off" }).click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect(d.getByText("Who can use it")).toHaveCount(0);
    expect(w.sent.filter((x) => x.at.startsWith("PATCH"))).toEqual([{ at: `PATCH /api/servers/${LOCAL_ID}`, body: { agentsMayUse: true } }, { at: `PATCH /api/servers/${LOCAL_ID}`, body: { agentsMayUse: false } }]);
  });

  test("this server's panel without the agent user: the switch can't turn on, and says why", async ({ page }) => {
    const w = world({ connections: [gh(), local()], agentUser: { name: null, ready: false } });
    await open(page, w, `#c/${LOCAL_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("switch", { name: "Let Weemuus use this server" })).toBeDisabled();
    await expect(d.getByText(/^Set up the agent user first/)).toBeVisible();
  });

  test("Remove asks in the panel, and for a server shows the cleanup block crew-server made", async ({ page }) => {
    const w = world();
    await open(page, w, `#c/${SRV_ID}`);
    const d = page.locator("dialog[open]");
    await d.getByRole("button", { name: "Remove Server · tiles-02" }).click();
    const sure = d.getByRole("group", { name: "Remove this connection" });
    await expect(sure).toContainText("Then run the cleanup block on deploy@203.0.113.40");
    await sure.getByRole("button", { name: "Keep it" }).click();
    await expect(sure).toHaveCount(0);
    expect(w.sent).toEqual([]);
    await d.getByRole("button", { name: "Remove Server · tiles-02" }).click();
    await d.getByRole("button", { name: "Yes, remove it" }).click();
    const done = page.locator("dialog[open]");
    await expect(done.getByRole("heading", { name: "Server · tiles-02 is removed" })).toBeVisible();
    await expect(done.getByLabel("The cleanup block")).toHaveText("sed -i '/weemuu-tiles/d' ~deploy/.ssh/authorized_keys");
    await expect(done.getByRole("button", { name: "Copy the block" })).toBeVisible();
    expect(w.sent).toEqual([{ at: `DELETE /api/connections/${SRV_ID}`, body: null }]);
    await foundations(page);
  });

  test("a server shows its pinned host key, and a failed Test says what to do once", async ({ page }) => {
    const w = world({ testResult: "failed" });
    w.connections[1] = srv({ statusReason: "The server didn't take Weemuu's key. Add the line to ~/.ssh/authorized_keys for that user, then Test again.", config: { host: "203.0.113.40", user: "deploy", port: 22, publicKey: PUB, hostKeyFingerprint: "SHA256:fakefingerprintfortests0000000000000000000" } });
    await open(page, w, `#c/${SRV_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByText("SHA256:fakefingerprintfortests0000000000000000000")).toBeVisible();
    await expect(d.getByText("Permission denied. The key isn't on the server yet. Add the line, then test again.", { exact: true })).toBeVisible();
    await expect(d.getByText(/test again/i)).toHaveCount(1);
  });

  test("a server's address in the list never breaks inside the host", async ({ page }) => {
    const w = world();
    w.connections[1] = srv({ label: "test-self", status: "ok", statusReason: null, config: { host: "127.0.0.1", user: "teamsvc", port: 22, publicKey: PUB } });
    await open(page, w);
    const lines = await page.locator(".conn-row__detail", { hasText: "127.0.0.1" }).evaluate((el) => {
      const host = el.lastChild!;
      const r = document.createRange();
      r.selectNodeContents(host);
      return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    });
    expect(lines).toBe(1);
  });

  test("signed out, Sign in comes back to this page and panel", async ({ page }) => {
    await page.route("**/api/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "signed_out" }) }));
    await page.goto("/connections.html#new-server");
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/?next=${encodeURIComponent("/connections.html#new-server")}`);
  });

  test("who can use GitHub: each role's access, saved with its level", async ({ page }) => {
    const w = world();
    await open(page, w, `#c/${GH_ID}/who`);
    const d = page.locator("dialog[open]");
    // A pasted token is only ever used to read: no Write, and a stored write shows as read.
    await expect(d.getByLabel("Access for Duuni · Tech Lead")).toHaveValue("read");
    await expect(d.getByLabel("Access for Duuni · Tech Lead").locator("option")).toHaveText(["No access", "Read"]);
    await expect(d.getByLabel("Access for Feeni · Designer")).toHaveValue("read");
    // A role no one on the team has is folded away, there for a hire to come.
    await expect(d.getByLabel("Access for Writer")).toBeHidden();
    await d.getByText(/^Roles with no one yet/).click();
    await expect(d.getByLabel("Access for Writer")).toHaveValue("none");
    await expect(d.getByText("A pasted token is only ever used to read")).toBeVisible();
    await expect(d.getByText("Nothing in Weemuu writes to GitHub yet")).toHaveCount(0);
    await d.getByLabel("Access for Writer").selectOption("read");
    await d.getByLabel("Access for Duuni · Tech Lead").selectOption("none");
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(w.sent.at(-1)).toEqual({ at: `PATCH /api/connections/${GH_ID}`, body: { roles: [{ role: "designer", level: "read" }, { role: "writer", level: "read" }] } });
  });

  test("a GitHub app: each role Read or Write, and Write says what it lets Weemuu do", async ({ page }) => {
    const w = world({ connections: [ghApp({ roles: ["tech_lead", "designer"], roleLevels: { tech_lead: "write", designer: "read" } })] });
    await open(page, w, `#c/${GH_ID}/who`);
    const d = page.locator("dialog[open]");
    await expect(d.getByLabel("Access for Duuni · Tech Lead").locator("option")).toHaveText(["No access", "Read", "Write"]);
    await expect(d.getByLabel("Access for Duuni · Tech Lead")).toHaveValue("write");
    await expect(d.getByLabel("Access for Feeni · Designer")).toHaveValue("read");
    await expect(d.getByText("Write: Weemuu may push that role's approved work to a weemuu/ branch and open a pull request. It merges only in projects set to Ship, after your yes.")).toBeVisible();
    await d.getByLabel("Access for Feeni · Designer").selectOption("write");
    await d.getByLabel("Access for Duuni · Tech Lead").selectOption("read");
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(w.sent.at(-1)).toEqual({ at: `PATCH /api/connections/${GH_ID}`, body: { roles: [{ role: "tech_lead", level: "read" }, { role: "designer", level: "write" }] } });
  });

  test("a GitHub app that may only read: one step on GitHub lets Weemuu open pull requests", async ({ page }) => {
    await open(page, world({ connections: [ghApp({ config: { ...APP_CONFIG, canWrite: false }, roles: ["tech_lead"], roleLevels: { tech_lead: "write" } })] }), `#c/${GH_ID}`);
    const d = page.locator("dialog[open]");
    await expect(d.getByText("This GitHub app may only read, so Weemuu can't open pull requests for approved work yet.")).toBeVisible();
    const fix = d.getByRole("link", { name: "Let Weemuu open pull requests" });
    await expect(fix).toHaveAttribute("href", "https://github.com/settings/apps/weemuu-brightframe/permissions");
    await expect(fix).toHaveAttribute("target", "_blank");
    await expect(d.getByText("Then accept the new permissions on the app's installation")).toBeVisible();
  });

  test("repos on other accounts: a classic token with repo ticked, SSO for organisations, then its repos to tick", async ({ page }) => {
    const w = world({ connections: [ghApp({ roles: ["tech_lead"], roleLevels: { tech_lead: "read" } })] });
    await open(page, w, `#c/${GH_ID}`);
    const d = page.locator("dialog[open]");
    const sec = d.getByRole("region", { name: "Repos on other accounts" });
    await expect(sec).toContainText("Weemuu's GitHub app sees only the repos on your own account.");
    await expect(sec.getByRole("link", { name: "Make the token on GitHub" })).toHaveAttribute("href", "https://github.com/settings/tokens/new?scopes=repo&description=Weemuu%20-%20repos%20on%20other%20accounts");
    await expect(sec).toContainText("Configure SSO");
    await expectNoAxeViolations(page);
    if (process.env.OTHER_SHOT) await sec.screenshot({ path: `${process.env.OTHER_SHOT}/other-accounts-${test.info().project.name}.png` });
    await sec.getByLabel("Paste the token").fill("ghp_fake_token_for_the_test_0000");
    await sec.getByRole("button", { name: "Connect the token" }).click();
    await expect(page).toHaveURL(/#c\/66666666-6666-4666-8666-666666666666\/repos$/);
    // The same people as the app, at Read.
    expect(w.sent.find((x) => x.at === "POST /api/connections")!.body).toEqual({ kind: "github", secret: "ghp_fake_token_for_the_test_0000", roles: [{ role: "tech_lead", level: "read" }] });
    // Back on the app: a link to the token's repos instead of the steps.
    await page.goto(`/connections.html#c/${GH_ID}`);
    await expect(page.locator("dialog[open]").getByRole("link", { name: /You've connected a token for repos on other accounts/ })).toHaveAttribute("href", "#c/66666666-6666-4666-8666-666666666666");
  });

  test("a GitHub app that may write shows no fix", async ({ page }) => {
    await open(page, world({ connections: [ghApp({ config: { ...APP_CONFIG, canWrite: true } })] }), `#c/${GH_ID}`);
    await expect(page.locator("dialog[open]").getByRole("link", { name: "Let Weemuu open pull requests" })).toHaveCount(0);
  });

  // earth.gl's key (coffee C5) is Weemuu's own, so it isn't behind KEYS_ON: no roles, no Weemuu.
  test("earth.gl light and weather: pasted, tested and saved, with no one who may use it", async ({ page }) => {
    const w = world({ connections: [] });
    await open(page, w);
    await page.getByRole("link", { name: /earth\.gl light and weather/ }).first().click();
    const d = page.locator("dialog[open]");
    await expect(d.getByText(/Only your city's place goes to earth\.gl/)).toBeVisible();
    await d.getByLabel("Paste the key").fill("fake-earthgl-key-for-tests-Zz90");
    await d.getByRole("button", { name: "Test and save" }).click();
    await expect(page.locator("dialog[open]").getByText("Works. Saved as …Zz90.")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("fake-earthgl-key-for-tests");
    expect(w.sent[0]!.body).toMatchObject({ kind: "api_key", provider: "earthgl", label: "earth.gl" });
    expect((w.sent[0]!.body as { roles?: unknown }).roles).toBeUndefined();
    await expect(page.locator("dialog[open]").getByText("Weemuu reads your city's weather and light with it, for the coffee machine. No Weemuu uses it.")).toBeVisible();
    await expect(page.locator("dialog[open]").getByRole("heading", { name: "Who may use it" })).toHaveCount(0);
  });

  // Adding API keys waits for the owner's go (KEYS_ON in connections.ts).
  test.skip("a Gemini key: get it at AI Studio, test and save, then pick the image model", async ({ page }) => {
    const w = world({ connections: [] });
    await open(page, w, "#new-gemini");
    const d = page.locator("dialog[open]");
    await expect(d.getByRole("link", { name: "Get a key at aistudio.google.com" })).toHaveAttribute("href", "https://aistudio.google.com/app/api-keys");
    await d.getByLabel("Paste the key").fill("fake-gemini-key-for-tests-Ab12");
    await d.getByRole("button", { name: "Test and save" }).click();
    await expect(page.locator("dialog[open]").getByText("Works. Saved as …Ab12.")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("fake-gemini-key-for-tests");
    expect(w.sent[0]!.body).toMatchObject({ kind: "api_key", provider: "gemini", roles: ["designer"] });
    const model = page.locator("dialog[open]").getByLabel("Image model");
    await model.selectOption("imagen-4");
    await page.locator("dialog[open]").getByRole("button", { name: "Use this model" }).click();
    await expect(page.locator("dialog[open]").getByText("Saved. Your Designer makes images with it.")).toBeVisible();
    expect(w.sent.at(-1)).toEqual({ at: "PATCH /api/connections/55555555-5555-4555-8555-555555555555", body: { model: "imagen-4" } });
  });

  test("a server: its own read-only user, one block to run as root, then Test says the key only runs the checks", async ({ page }) => {
    const w = world({ connections: [], testResult: "failed" });
    await open(page, w, "#new-server");
    const d = page.locator("dialog[open]");
    await d.getByLabel("Name").fill("tiles-02");
    await d.getByLabel("Server address").fill("203.0.113.40:2222");
    await d.getByRole("button", { name: "Make the key" }).click();
    expect(w.sent[0]!.body).toEqual({ kind: "server", host: "203.0.113.40", port: 2222, label: "tiles-02", mode: "setup" });
    const p = page.locator("dialog[open]");
    await expect(p.getByRole("heading", { name: "1 · Run this on the server, as root" })).toBeVisible();
    await expect(p.getByLabel("The block to run as root")).toContainText("useradd --system --create-home weemuu");
    await expect(p.getByLabel("The block to run as root")).toContainText('command="/usr/local/lib/weemuu/check"');
    await expect(p.getByRole("button", { name: "Copy the block" })).toBeVisible();
    await p.getByRole("button", { name: "Test" }).click();
    await expect(p.getByText("Permission denied. The key isn't on the server yet. Add the line, then test again.")).toBeVisible();
    w.testResult = "ok";
    await page.locator("dialog[open]").getByRole("button", { name: "Test" }).click();
    const done = page.locator("dialog[open]");
    await expect(done.getByText("Connected; this key only runs Weemuu's checks", { exact: true })).toBeVisible();
    await expect(done.locator(".conn-flag")).toHaveCount(0);
    await expect(done.getByRole("link", { name: "See it in Servers" })).toHaveAttribute("href", "/servers.html#44444444-4444-4444-8444-444444444444");
    await foundations(page);
  });

  test("a server: an existing user is allowed, and its weaknesses are flagged on the card", async ({ page }) => {
    const w = world({ connections: [] });
    await open(page, w, "#new-server");
    const d = page.locator("dialog[open]");
    await d.getByLabel("Server address").fill("203.0.113.40");
    await d.getByText("Use an existing user").click();
    await d.getByLabel("User").fill("deploy");
    await d.getByText("Only from one address").click();
    await d.getByLabel("Only from this address (optional)").fill("198.51.100.7");
    await d.getByRole("button", { name: "Make the key" }).click();
    expect(w.sent[0]!.body).toEqual({ kind: "server", host: "203.0.113.40", label: "203.0.113.40", mode: "existing", user: "deploy", from: "198.51.100.7" });
    const p = page.locator("dialog[open]");
    // The from= crew-server put in the line is shown as it is.
    await expect(p.getByLabel("The line for authorized_keys")).toHaveText(`from="198.51.100.7",${LINE}`);
    // Before any check: any command is known, the rest is unknown.
    await expect(p.getByText("This key can run any command.")).toBeVisible();
    await expect(p.getByText("Unknown whether this user has sudo.")).toBeVisible();
    await p.getByRole("button", { name: "Test" }).click();
    await expect(page.locator("dialog[open]").getByText("This key can run any command.")).toBeVisible();
    await expect(page.locator("dialog[open]").getByText("Unknown whether this user is in the docker group.")).toBeVisible();
    await page.keyboard.press("Escape");
    const row = page.getByRole("listitem").filter({ hasText: "deploy@203.0.113.40" });
    await expect(row).toContainText("This user has sudo.");
    await expect(row).toContainText("Password login is on.");
    await foundations(page);
  });

  test("a server set up with Weemuu's own user shows its root block again after a reload", async ({ page }) => {
    const w = world({ connections: [] });
    await open(page, w, "#new-server");
    await page.locator("dialog[open]").getByLabel("Server address").fill("203.0.113.40");
    await page.locator("dialog[open]").getByRole("button", { name: "Make the key" }).click();
    await page.locator("dialog[open]").getByLabel("The block to run as root").waitFor();
    await page.reload();
    const d = page.locator("dialog[open]");
    await expect(d.getByLabel("The block to run as root")).toContainText('restrict,command="/usr/local/lib/weemuu/check"');
    await expect(d.getByText("Add this line to ~/.ssh/authorized_keys")).toHaveCount(0);
    // The card lists what isn't seen yet, in one line.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listitem").filter({ hasText: "weemuu@203.0.113.40" })).toContainText("Unknown until checked: what the key may run, sudo, the docker group, root login, password login and whose user it is.");
  });

  test("a server: refuses a user in the address, and a bad from address", async ({ page }) => {
    const w = world();
    await open(page, w, "#new-server");
    const d = page.locator("dialog[open]");
    await d.getByLabel("Server address").fill("deploy@203.0.113.40");
    await d.getByRole("button", { name: "Make the key" }).click();
    await expect(d.getByText(/Just the server's name or IP; Weemuu makes its own user/)).toBeVisible();
    await d.getByLabel("Server address").fill("203.0.113.40");
    await d.getByText("Only from one address").click();
    await d.getByLabel("Only from this address (optional)").fill("anywhere");
    await d.getByRole("button", { name: "Make the key" }).click();
    await expect(d.getByText(/Write an IP like 198\.51\.100\.7/)).toBeVisible();
    expect(w.sent).toEqual([]);
  });

  test("a server's grants: each Weemuu read or read-and-change, in one PATCH; the key stays in Weemuu", async ({ page }) => {
    const w = world({ connections: [gh(), srv({ grants: [{ agentId: "a2", level: "read" }] }), key()] });
    await open(page, w, `#c/${SRV_ID}`);
    const d = page.locator("dialog[open]");
    const section = d.getByRole("heading", { name: "Who can use it" });
    await expect(section).toBeVisible();
    await expect(d.getByText("Weemuu runs their commands with its own key and logs every one; the key never reaches them.")).toBeVisible();
    await expect(d.getByLabel("Duuni on tiles-02").locator("option")).toHaveText(["No access", "Read only", "Read and change"]);
    await expect(d.getByLabel("Duuni on tiles-02")).toHaveValue("none");
    await expect(d.getByLabel("Feeni on tiles-02")).toHaveValue("read");
    await d.getByLabel("Duuni on tiles-02").selectOption("write");
    await d.getByLabel("Feeni on tiles-02").selectOption("none");
    await d.getByRole("button", { name: "Save" }).click();
    await expect(d.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(w.sent.at(-1)).toEqual({ at: `PATCH /api/connections/${SRV_ID}`, body: { grants: [{ agentId: "a1", level: "write" }] } });
    await foundations(page);
  });

  test("Claude signed out: sign in again in Set up, from the real check", async ({ page }) => {
    await open(page, world({ claude: { installed: true, signedIn: false, ranOut: false, plan: null } }), "#claude");
    const d = page.locator("dialog[open]");
    await expect(d).toContainText("Claude signed this server out, which happens now and then. Chats are paused and your Weemuus are waiting. Nothing is lost.");
    await expect(d.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/setup.html#claude");
  });

  test("a panel closes back to the list with Escape", async ({ page }) => {
    await open(page, world(), "#add");
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page).toHaveURL(/connections\.html$/);
  });
});

test.describe("Telegram", () => {
  test("leads Connections while it isn't set up, with one 28 px title, until Not now puts it away", async ({ page }) => {
    const w = world();
    await open(page, w);
    await expect(page.locator("main h1")).toHaveCSS("font-size", "28px");
    const hero = page.getByRole("region", { name: "Answer from your phone" });
    await expect(hero.getByRole("link", { name: "Connect Telegram" })).toHaveAttribute("href", "#telegram");
    await expect(page.getByText("Slack comes after Telegram.")).toBeVisible();
    await foundations(page);
    await hero.getByRole("button", { name: "Not now" }).click();
    await expect(hero).toHaveCount(0);
    await open(page, w);
    await expect(page.getByRole("region", { name: "Answer from your phone" })).toHaveCount(0);
  });

  test("its card and the list's rows keep their words across the card, at every size", async ({ page }, info) => {
    const w = world();
    await open(page, w);
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/connections-${info.project.name}.png`, fullPage: true });
    await expectTextColumnsWide(page, ".conn-hero", ".conn-hero__text");
    await expectTextColumnsWide(page, ".conn-row", ".conn-row__text");
    // The tile and the title share a row; the buttons have their own.
    const hero = page.getByRole("region", { name: "Answer from your phone" });
    const tile = await hero.locator(".conn-hero__icon").boundingBox();
    const acts = await hero.locator(".conn-hero__acts").boundingBox();
    const text = await hero.locator(".conn-hero__text").boundingBox();
    expect(acts!.y).toBeGreaterThanOrEqual(text!.y + text!.height - 1);
    expect(tile!.y).toBeLessThan(text!.y + 24);
  });

  test("connects a bot from BotFather, pairs the owner's phone, then sends a test", async ({ page }) => {
    const w = world();
    await open(page, w);
    const row = page.locator(".conn-row").filter({ hasText: "Telegram" });
    await expect(row).toContainText("Not connected");
    await open(page, w, "#telegram");
    const d = page.locator("dialog[open]");
    await expect(d.locator(".conn-meta")).toHaveText("Reaches only your own chat · Not connected");
    await expect(d.getByRole("region", { name: "Step 1 of 3: Make your bot" })).toBeVisible();
    await expect(d.locator(".conn-step:not([hidden])")).toHaveCount(1);
    await expect(d.getByRole("link", { name: /Open BotFather/ })).toHaveAttribute("href", "https://t.me/BotFather");
    await foundations(page);
    await d.getByLabel("Paste the bot's token").fill("999999999:ZZbbccddeeffgghhiijjkkllmmnnooppqqr");
    await d.getByRole("button", { name: "Check and connect" }).click();
    await expect(d.getByRole("status").first()).toContainText("doesn't know that token");
    await d.getByLabel("Paste the bot's token").fill("123456789:AAbbccddeeffgghhiijjkkllmmnnooppqqr");
    await d.getByRole("button", { name: "Check and connect" }).click();
    const paired = page.locator("dialog[open]");
    await expect(paired.getByRole("region", { name: "Step 2 of 3: Tie it to your phone" })).toBeVisible();
    await expect(paired.locator(".conn-meta")).toHaveText("Reaches only your own chat · Waiting for your phone");
    await expect(paired.getByRole("link", { name: /Open in Telegram/ })).toHaveAttribute("href", "https://t.me/weemuu_photon_bot?start=abcdef0123456789abcd");
    await foundations(page);
    // The owner presses Start on the phone: the page notices.
    w.telegram = { connected: true, bot: "weemuu_photon_bot", paired: { name: "Ada" }, pairLink: null, pairExpires: null };
    await expect(page.locator("dialog[open]")).toContainText("paired with Ada", { timeout: 8000 });
    await expect(page.locator("dialog[open]").getByRole("region", { name: "Step 3 of 3: Send a test ask" })).toBeVisible();
    await page.locator("dialog[open]").getByRole("button", { name: "Send a test" }).click();
    await expect(page.locator("dialog[open]").getByRole("status").first()).toHaveText("Sent. Look in Telegram.");
    await expect(page.locator("dialog[open]").getByRole("heading", { name: "Telegram is connected" })).toBeVisible();
    await expect(page.locator("dialog[open]").locator(".conn-step:not([hidden])")).toHaveCount(1);
    await foundations(page);
    expect(w.sent.map((x) => x.at)).toEqual(["POST /api/telegram", "POST /api/telegram", "POST /api/telegram/test"]);
  });
});
