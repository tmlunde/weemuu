// Projects › New project at phone and desktop sizes (lean spec §1): pick repos, name the project,
// pick its access level (Off, Read, Work or Ship; Read by default: the press on Create is the yes)
// and, if wanted, its keepers; link servers (or skip); then watch the steps. crew-server is faked
// in the browser, with state, following lean/projects.ts: POST /api/projects, GET/PUT
// …/servers, GET …/onboarding, POST …/onboarding/retry.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { shellBody } from "./shell-fixtures.ts";

const AT = "2026-11-20T10:00:00.000Z";
const GH = "11111111-1111-4111-8111-111111111111";
const SRV = "22222222-2222-4222-8222-222222222222";
const base = { statusReason: null, readable: true, testedAt: AT, lastUsedAt: null, createdAt: AT, updatedAt: AT, secretHint: null, roleLevels: {} };
const gh = { ...base, id: GH, kind: "github", provider: "github", label: "GitHub (brightframe-bot)", config: { login: "brightframe-bot" }, roles: ["tech_lead", "designer"], status: "ok", repos: ["brightframe/reports-api", "brightframe/web"] };
const srv = { ...base, id: SRV, kind: "server", provider: "ssh", label: "forecast-01", config: { host: "203.0.113.40", user: "deploy", port: 22 }, roles: [], status: "ok", repos: [] };
const ROLES = [
  { id: "tech_lead", label: "Tech Lead" },
  { id: "designer", label: "Designer" },
];
const REPOS = [
  { fullName: "brightframe/reports-api", private: true, defaultBranch: "main", description: null, allowed: true },
  { fullName: "brightframe/web", private: false, defaultBranch: "main", description: null, allowed: true },
  { fullName: "brightframe/forecast-maps", private: false, defaultBranch: "main", description: null, allowed: false },
];
/** GET /api/shell's team: roles in words, nobody who has left. */
const TEAM = [
  { id: "a1", name: "Duuni", role: "Tech Lead", status: "asleep" },
  { id: "a2", name: "Feeni", role: "Designer", status: "asleep" },
];
const OFF = "The project is Off: nobody reads it. Set it to Read or more and this goes on by itself.";

type State = "todo" | "running" | "done" | "failed";
interface World {
  connections: unknown[];
  steps: Record<string, { state: State; reason: string | null }>;
  sent: { at: string; body: unknown }[];
  servers: { connectionId: string; checks: boolean; deployDirs: string[] }[];
  /** Each GET of the status moves the jobs one step on. */
  ticks: number;
  cloneFails: boolean;
  /** The shell's main projects (brands) to go under. */
  projects?: { brands: { id: string; name: string; projects?: { id: string; name: string }[] }[]; projects: { id: string; name: string }[] };
  repos?: unknown[];
  /** POST /api/projects answers this instead (a refusal). */
  refuse?: { status: number; body: unknown };
  /** GET /api/keeps: who keeps each design system and codebase (docs/plans/keepers.md). */
  keeps?: unknown;
}
const STEPS = ["clone", "scan", "servers", "server_map"];
function world(over: Partial<World> = {}): World {
  return { connections: [gh, srv], steps: Object.fromEntries(STEPS.map((s) => [s, { state: "todo" as State, reason: null }])), sent: [], servers: [], ticks: 0, cloneFails: false, ...over };
}
const onboarding = (w: World) => ({ designFiles: 3, projectId: "reports-api", projectHref: "/projects/reports-api", repos: ["brightframe/reports-api"], keepers: { architecture: { agentId: "a1", name: "Duuni" }, designs: { agentId: "a2", name: "Feeni" } }, steps: STEPS.map((id) => ({ id, ...w.steps[id], at: AT })) });

function answer(route: Route, w: World) {
  const req = route.request();
  const p = new URL(req.url()).pathname;
  const m = req.method();
  const body = req.postData() ? JSON.parse(req.postData()!) : null;
  if (m !== "GET") w.sent.push({ at: `${m} ${p}`, body });
  const json = (status: number, b: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
  if (p === "/api/connections") return json(200, { connections: w.connections, roles: ROLES, kinds: ["github", "api_key", "server"], github: { deviceFlow: false }, spentThisMonthUsd: {} });
  if (p === `/api/connections/${GH}/repos`) return json(200, { repos: w.repos ?? REPOS });
  if (p === "/api/keeps") return json(200, w.keeps ?? { designSystems: [], codebases: [] });
  if (p === "/api/shell") return json(200, shellBody({ projects: w.projects ?? { brands: [], projects: [] }, team: TEAM }));
  if (p === "/api/projects" && m === "POST") {
    if (w.refuse) return json(w.refuse.status, w.refuse.body);
    // At Off the clone waits, saying so; otherwise Weemuu copies and reads by itself.
    if (body.access === "off") w.steps.clone = { state: "todo", reason: OFF };
    else w.steps.clone = { state: "running", reason: null };
    return json(201, { projectId: "reports-api", onboarding: onboarding(w) });
  }
  if (p === "/api/projects/reports-api/servers") {
    if (m === "PUT") {
      w.servers = body.servers;
      if (body.servers.length) w.steps.servers = { state: "done", reason: null };
    }
    const rows = w.servers.map((s) => ({ connection: { id: srv.id, label: srv.label, config: srv.config, status: srv.status, kind: "server" }, roles: [], checks: s.checks, deployDirs: s.deployDirs }));
    return json(200, { servers: rows, suggestions: [{ host: "203.0.113.40", user: "deploy", sources: ["deploy/compose.yml"] }, { host: "tiles.example.org", user: null, sources: [".github/workflows/deploy.yml"] }] });
  }
  if (p === "/api/projects/reports-api/onboarding/retry") {
    w.cloneFails = false;
    w.steps.clone = { state: "running", reason: null };
    return json(200, onboarding(w));
  }
  if (p === "/api/projects/reports-api/onboarding") {
    if (w.steps.clone!.state === "running" && ++w.ticks >= 2) {
      if (w.cloneFails) w.steps.clone = { state: "failed", reason: "brightframe/reports-api: GitHub said no" };
      else {
        w.steps.clone = { state: "done", reason: null };
        w.steps.scan = { state: "done", reason: null };
        if (w.servers.some((s) => s.checks)) w.steps.server_map = { state: "done", reason: null };
      }
    }
    return json(200, onboarding(w));
  }
  return json(404, { error: "not_found" });
}

async function open(page: Page, w: World, hash = ""): Promise<void> {
  await page.route("**/api/**", (route) => answer(route, w));
  await page.goto(`/new-project.html${hash}`);
  await page.locator("main h1").waitFor();
  await page.locator("main [role=status], main form, main .setup__alert:not(:empty), main section").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

/** Made, at Read: copying and reading. */
const made = () => {
  const w = world();
  w.steps.clone = { state: "running", reason: null };
  return w;
};

const STATES: [string, () => World, string][] = [
  ["repos", () => world(), ""],
  ["no GitHub yet", () => world({ connections: [] }), ""],
  ["servers", made, "#servers/reports-api"],
  [
    "an Off project waiting",
    () => {
      const w = world();
      w.steps.clone = { state: "todo", reason: OFF };
      return w;
    },
    "#status/reports-api",
  ],
  [
    "a failed step",
    () => {
      const w = world();
      w.steps.clone = { state: "failed", reason: "brightframe/reports-api: GitHub said no" };
      return w;
    },
    "#status/reports-api",
  ],
];

for (const [name, w, hash] of STATES) {
  test(`new project: ${name} passes the Foundations rules`, async ({ page }, info) => {
    await open(page, w(), hash);
    await foundations(page);
    const dir = process.env.CONN_SHOTS;
    if (dir) await page.screenshot({ path: `${dir}/np-${info.project.name}-${name.replace(/\W+/g, "-")}.png`, fullPage: true });
  });
}

const GROUPS = { brands: [{ id: "brightframe", name: "Brightframe", projects: [{ id: "tiles", name: "Tiles" }] }], projects: [] };

test("from Connections' Make a project: the repo is picked, its main project chosen, and both are sent", async ({ page }, info) => {
  const w = world({ projects: GROUPS });
  await open(page, w, "?repo=brightframe%2Fweb&brand=brightframe");
  await expect(page.getByRole("checkbox", { name: /brightframe\/web/ })).toBeChecked();
  await expect(page.getByLabel("Project name")).toHaveValue("Web");
  await expect(page.getByLabel("Main project")).toHaveValue("brightframe");
  await expect(page.getByLabel("Main project").locator("option")).toHaveText(["None", "Brightframe"]);
  await foundations(page);
  if (process.env.CONN_SHOTS) await page.screenshot({ path: `${process.env.CONN_SHOTS}/np-from-connections-${info.project.name}.png`, fullPage: true });
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Which servers does it run on?");
  expect(w.sent[0]).toMatchObject({ at: "POST /api/projects", body: { repos: ["brightframe/web"], name: "Web", brandId: "brightframe", access: "read" } });
});

test("who keeps the main project's design system is suggested for its designs; the owner's own pick stays (docs/plans/keepers.md)", async ({ page }) => {
  const w = world({ projects: GROUPS, keeps: { designSystems: [{ id: "brightframe", name: "Brightframe", keeper: { id: "a1", name: "Duuni" } }], codebases: [] } });
  await open(page, w, "?repo=brightframe%2Fweb");
  // No main project: the designer, as before.
  await expect(page.getByLabel("Collects the designs")).toHaveValue("a2");
  await page.getByLabel("Main project").selectOption("brightframe");
  await expect(page.getByLabel("Collects the designs")).toHaveValue("a1");
  await page.getByLabel("Collects the designs").selectOption("");
  await page.getByLabel("Main project").selectOption("");
  await page.getByLabel("Main project").selectOption("brightframe");
  await expect(page.getByLabel("Collects the designs")).toHaveValue("");
});

test("a repo already in a project can't be picked again; it opens that project", async ({ page }) => {
  await open(page, world({ projects: GROUPS, repos: [{ ...REPOS[0], project: { id: "forecast", name: "Forecast" } }, REPOS[1]] }));
  const row = page.getByRole("listitem").filter({ hasText: "brightframe/reports-api" });
  await expect(row).toContainText("In Forecast already");
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  await expect(row.getByRole("link", { name: "Open Forecast" })).toHaveAttribute("href", "/conversations.html?id=forecast");
  // Without ?brand= it goes under none until the owner picks one.
  await expect(page.getByLabel("Main project")).toHaveValue("");
});

test.describe("New project", () => {
  test("from repos to under way: the repos, the level, servers, then Weemuu copies and reads", async ({ page }) => {
    const w = world();
    await open(page, w);
    // A repo that isn't shared can't be picked; it says where to share it.
    const off = page.getByRole("listitem").filter({ hasText: "brightframe/forecast-maps" });
    await expect(off).toContainText("Not shared with Weemuu yet");
    await expect(off.getByRole("link", { name: "Share it in Connections" })).toHaveAttribute("href", `/connections.html#c/${GH}`);
    await expect(off.getByRole("checkbox")).toHaveCount(0);

    await page.getByLabel("Find a repo").fill("reports");
    await expect(page.getByRole("checkbox", { name: /brightframe\/web/ })).toBeHidden();
    await page.getByRole("checkbox", { name: /brightframe\/reports-api/ }).check();
    await expect(page.getByLabel("Project name")).toHaveValue("Reports api");
    // Keepers come from the shell's team, by role in words; optional.
    await expect(page.getByLabel("Maps the architecture")).toHaveValue("a1");
    await expect(page.getByLabel("Collects the designs")).toHaveValue("a2");
    await expect(page.getByLabel("Maps the architecture").locator("option")).toHaveText(["No one yet", "Duuni", "Feeni"]);
    // The level: Read to start, with its one line.
    const level = page.getByRole("group", { name: "What the team may do" });
    await expect(level.getByRole("button")).toHaveText(["Off", "Read", "Work", "Ship"]);
    await expect(level.getByRole("button", { name: "Read" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("The team reads the code and answers. Nothing changes.")).toBeVisible();
    await expect(page.getByText("Links to previous designs (optional)")).toHaveCount(0);
    await page.getByRole("button", { name: "Create project" }).click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Which servers does it run on?");
    expect(w.sent[0]).toEqual({ at: "POST /api/projects", body: { connectionId: GH, repos: ["brightframe/reports-api"], name: "Reports api", keepers: { architecture: "a1", designs: "a2" }, access: "read" } });
    // The server the repo names is ticked; one it names that isn't connected is listed.
    await expect(page.getByRole("checkbox", { name: /forecast-01/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Check this server/ })).toBeChecked();
    await expect(page.getByText("tiles.example.org")).toBeVisible();
    // No per-role levels: who may do what on a server is per Weemuu, in Connections.
    await expect(page.locator("main select")).toHaveCount(0);
    await expect(page.getByText("Who may do what on a server is set per Weemuu, in Connections.")).toBeVisible();
    // A deploy folder that isn't a path is caught before anything is sent.
    await page.getByLabel("Deploy folders (optional)").fill("srv/forecast");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("alert")).toContainText("forecast-01: \"srv/forecast\" isn't a folder path");
    await page.getByLabel("Deploy folders (optional)").fill("/srv/reports-api");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Under way");
    expect(w.sent.find((s) => s.at.startsWith("PUT"))).toEqual({ at: "PUT /api/projects/reports-api/servers", body: { servers: [{ connectionId: SRV, checks: true, deployDirs: ["/srv/reports-api"] }] } });

    const steps = page.getByRole("list", { name: "Onboarding steps" });
    await expect(steps.getByRole("listitem")).toHaveCount(4);
    await expect(page.getByText(/^Done\. Weemuu has copied and read the repos/)).toBeVisible({ timeout: 15_000 });
    await expect(steps.getByRole("listitem").filter({ hasText: "Map what runs where on the servers" })).toContainText("Done");
    await expect(page.getByRole("link", { name: "See what runs where" })).toHaveAttribute("href", "/project.html?id=reports-api&view=architecture#runs");
    await expect(page.getByRole("link", { name: "Open the project" })).toHaveAttribute("href", "/project.html?id=reports-api&view=architecture");
    await expect(page.getByRole("button", { name: "Take back your yes" })).toHaveCount(0);
    expect(w.sent.some((s) => s.at.includes("read-yes") || s.at.endsWith("/onboard"))).toBe(false);
  });

  test("Off: the picker sends it, and the clone waits, saying why", async ({ page }) => {
    const w = world();
    await open(page, w);
    await page.getByRole("checkbox", { name: /brightframe\/web/ }).check();
    const level = page.getByRole("group", { name: "What the team may do" });
    await level.getByRole("button", { name: "Off" }).click();
    await expect(level.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Nobody reads it.", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Which servers does it run on?");
    expect(w.sent[0]).toMatchObject({ at: "POST /api/projects", body: { repos: ["brightframe/web"], access: "off" } });
    await page.getByRole("link", { name: "Skip for now" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Under way");
    await expect(page.getByText("The project is Off: nobody reads it. Set it to Read or more on its page, and this goes on by itself.")).toBeVisible();
    const steps = page.getByRole("list", { name: "Onboarding steps" });
    await expect(steps.getByRole("listitem").filter({ hasText: "Copy the repos from GitHub" })).toContainText(OFF);
    await expect(steps.getByRole("listitem").filter({ has: page.getByText("Servers", { exact: true }) })).toContainText("Skipped");
  });

  test("keepers are optional: No one yet sends none", async ({ page }) => {
    const w = world();
    await open(page, w);
    await page.getByRole("checkbox", { name: /brightframe\/web/ }).check();
    await page.getByLabel("Maps the architecture").selectOption("");
    await page.getByLabel("Collects the designs").selectOption("");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Which servers does it run on?");
    expect(w.sent[0]!.body).toEqual({ connectionId: GH, repos: ["brightframe/web"], name: "Web", access: "read" });
  });

  test("a repo in another project already: the server's words", async ({ page }) => {
    const w = world({ refuse: { status: 409, body: { error: "repo_taken", field: "repos", message: "brightframe/web is in another project already." } } });
    await open(page, w);
    await page.getByRole("checkbox", { name: /brightframe\/web/ }).check();
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("alert")).toHaveText("brightframe/web is in another project already.");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("New project from GitHub");
  });

  test("a failed step says why, and Retry carries on", async ({ page }) => {
    const w = made();
    w.cloneFails = true;
    await open(page, w, "#status/reports-api");
    await expect(page.getByText("brightframe/reports-api: GitHub said no")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText(/^Done\. Weemuu has copied and read the repos/)).toBeVisible({ timeout: 15_000 });
    expect(w.sent.filter((s) => s.at.endsWith("/retry"))).toHaveLength(1);
  });

  test("the old #read link lands on Under way", async ({ page }) => {
    const w = made();
    await open(page, w, "#read/reports-api");
    await expect(page.locator("main h1")).toHaveText("Under way");
    await expect(page).toHaveURL(/#status\/reports-api$/);
  });

  for (const [step, title] of [["servers", "Which servers does it run on?"], ["status", "Under way"]] as const) {
    test(`#${step} for a project that isn't there says so, and offers a new project`, async ({ page }) => {
      const w = world();
      await open(page, w, `#${step}/no-such-project`);
      await expect(page.locator("main h1")).toHaveText(title);
      await expect(page.getByRole("alert")).toHaveText("Weemuu can't find that project any more.");
      await expect(page.getByRole("link", { name: "Start a new project" })).toHaveAttribute("href", "/new-project.html");
      await expect(page.getByRole("link", { name: "Back to All projects" })).toHaveAttribute("href", "/");
      await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
      expect(w.sent).toEqual([]);
    });
  }

  test("a server Weemuu can't sign in to yet says so, and what to do", async ({ page }) => {
    const w = made();
    w.connections = [gh, { ...srv, status: "failed", statusReason: "Permission denied (publickey)." }];
    await open(page, w, "#servers/reports-api");
    const card = page.getByRole("listitem").filter({ hasText: "forecast-01" });
    await expect(card).toContainText("Failed");
    await expect(card.getByText("Weemuu can't check this server yet. Press Test in Connections.")).toBeVisible();
    await card.getByRole("checkbox", { name: /forecast-01/ }).uncheck();
    await expect(card.getByText("Weemuu can't check this server yet. Press Test in Connections.")).toBeHidden();
  });

  test("checks the picks before sending anything", async ({ page }) => {
    const w = world();
    await open(page, w);
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("alert")).toHaveText("Pick 1 to 5 repos.");
    await page.getByRole("checkbox", { name: /brightframe\/web/ }).check();
    await page.getByLabel("Project name").fill("");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("alert")).toHaveText("Give the project a name.");
    expect(w.sent).toEqual([]);
  });

  test("without GitHub, it leads to Connections", async ({ page }) => {
    await open(page, world({ connections: [] }));
    await expect(page.getByRole("link", { name: "Connect GitHub" })).toHaveAttribute("href", "/connections.html#github");
  });
});
