// Fakes for the docs shots of New project and Connections, copied in short from the inline fakes in
// apps/web/e2e/new-project.e2e.ts and connections.e2e.ts (GET answers only: the shots press nothing
// that saves). Made-up names only: brightframe is a made-up GitHub account, 203.0.113.0/24 is the
// documentation address range.
import { ARCHITECTURE, RUNS, sol } from "../../web/e2e/projects-fixtures.ts";
import type { Page, Route } from "./shoot.ts";

const AT = "2026-11-20T10:00:00.000Z";
const GH = "11111111-1111-4111-8111-111111111111";
const SRV = "22222222-2222-4222-8222-222222222222";
const KEY = "33333333-3333-4333-8333-333333333333";
const base = { statusReason: null, readable: true, testedAt: AT, lastUsedAt: null, createdAt: AT, updatedAt: AT, secretHint: null, roleLevels: {} };
const ROLES = [
  { id: "tech_lead", label: "Tech Lead" },
  { id: "designer", label: "Designer" },
  { id: "writer", label: "Writer" },
];
const AGENTS = [
  { id: "a1", name: "Duuni", role: "tech_lead" },
  { id: "a2", name: "Feeni", role: "designer" },
];
const json = (route: Route, status: number, b: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });

// ---- New project (new-project.e2e.ts) ----
const ghToken = { ...base, id: GH, kind: "github", provider: "github", label: "GitHub (brightframe-bot)", config: { login: "brightframe-bot" }, roles: ["tech_lead", "designer"], status: "ok", repos: ["brightframe/reports-api", "brightframe/web"] };
const server = { ...base, id: SRV, kind: "server", provider: "ssh", label: "forecast-01", config: { host: "203.0.113.40", user: "deploy", port: 22 }, roles: [], status: "ok", repos: [] };
const NEW_REPOS = [
  { fullName: "brightframe/reports-api", private: true, defaultBranch: "main", description: null, allowed: true },
  { fullName: "brightframe/web", private: false, defaultBranch: "main", description: null, allowed: true },
  { fullName: "brightframe/forecast-maps", private: false, defaultBranch: "main", description: null, allowed: false },
];

/** GET answers New project reads: connections, the repos the GitHub connection shares, keepers. */
export async function fakeNewProject(page: Page): Promise<void> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/connections") return json(route, 200, { connections: [ghToken, server], roles: ROLES.slice(0, 2), kinds: ["github", "api_key", "server"], github: { deviceFlow: false }, spentThisMonthUsd: {} });
    if (p === `/api/connections/${GH}/repos`) return json(route, 200, { repos: NEW_REPOS });
    if (p === "/api/keeps") return json(route, 200, { designSystems: [{ id: "brightframe", name: "Brightframe", keeper: { id: "a2", name: "Feeni" } }], codebases: [] });
    return json(route, 404, { error: "not_found" });
  });
}

// ---- Connections (connections.e2e.ts) ----
// A fake public key, made at run time so no key-looking text is in the repo.
const PUB = `ssh-ed25519 ${"A".repeat(68)} weemuu-tiles.example.org`;
const APP_CONFIG = { method: "app", appId: 101, slug: "weemuu-brightframe", installationId: 9001, account: "brightframe", manageUrl: "https://github.com/settings/installations/9001" };
const ghApp = { ...base, id: GH, kind: "github", provider: "github_app", label: "GitHub", config: APP_CONFIG, roles: ["tech_lead", "designer"], roleLevels: { tech_lead: "write", designer: "read" }, status: "ok", repos: ["brightframe/web", "brightframe/reports-api"] };
const srv = { ...base, id: SRV, kind: "server", provider: "ssh", label: "tiles-02", config: { host: "203.0.113.40", user: "weemuu", port: 22, publicKey: PUB, access: "read_only", flags: { keyAnyCommand: false, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: false, sharedUser: false } }, roles: [], status: "ok", repos: [] };
const gemini = { ...base, id: KEY, kind: "api_key", provider: "gemini", label: "Gemini", config: { models: ["imagen-4", "imagen-4-fast"], model: "imagen-4" }, roles: ["designer"], status: "ok", secretHint: "x7Qa", repos: [] };
const CONN_REPOS = [
  { fullName: "brightframe/web", private: false, defaultBranch: "main", description: null, allowed: true, project: { id: "web", name: "Web" } },
  { fullName: "brightframe/reports-api", private: true, defaultBranch: "main", description: null, allowed: true, project: null },
  { fullName: "brightframe/old-site", private: false, defaultBranch: "master", description: null, allowed: false, project: null },
];

/** GET answers Connections reads: a GitHub app, a server and a Gemini key, all working. */
export async function fakeConnections(page: Page): Promise<void> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/connections") return json(route, 200, { connections: [ghApp, srv, gemini], roles: ROLES, kinds: ["github", "api_key", "server"], github: { deviceFlow: true }, spentThisMonthUsd: { [KEY]: 3.2 }, agents: AGENTS });
    if (p === `/api/connections/${GH}/repos`) return json(route, 200, { repos: CONN_REPOS });
    if (p === "/api/setup/state") return json(route, 200, { signedIn: true, next: null, claude: { installed: true, signedIn: true, ranOut: false, plan: "max" } });
    if (p === "/api/telegram") return json(route, 200, { connected: true, bot: "weemuu_example_bot", paired: { name: "Kari" }, pairLink: null, pairExpires: null });
    if (p === "/api/queue") return json(route, 200, { items: [] });
    return json(route, 404, { error: "not_found" });
  });
}
export const GITHUB_ID = GH;

// ---- A project's Made of (projects.e2e.ts, projects-fixtures.ts) ----
/** The e2e fixture's Tech Lead, as a Weemuu name. */
const lead = { ...sol, name: "Duuni" };
/** Photon Scan's Architecture, at Read, with its codebases. The e2e fixture's script-in-a-name part is named plainly here. */
export const SCAN_ARCHITECTURE = {
  ...ARCHITECTURE,
  keeper: lead,
  runs: RUNS,
  items: ARCHITECTURE.items.map((i) => (i.id === "web" ? { ...i, title: "web" } : i)),
  repos: [
    { id: "r1", fullName: "photon/scan", keeper: { id: lead.id, name: lead.name } },
    { id: "r2", fullName: "photon/scan-analyzer", keeper: null },
  ],
};
export const SCAN_TEAM = [
  { id: lead.id, name: lead.name, role: lead.role, status: "working", face: { colour: "#3D5FA8", ears: "nub" } },
  { id: "des1", name: "Feeni", role: "Designer", status: "asleep", face: { colour: "#B04A8C", ears: "flop" } },
];

/** GET /api/projects/photon-scan/made-of (any view) answers SCAN_ARCHITECTURE. */
export async function fakeMadeOf(page: Page): Promise<void> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/projects/photon-scan/made-of") return json(route, 200, SCAN_ARCHITECTURE);
    return json(route, 404, { error: "not_found" });
  });
}
