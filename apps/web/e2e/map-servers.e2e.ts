// Map my servers (plan "Terminal feel", M5) at phone and desktop sizes, with crew-server faked:
// the ask, the read-only scan per server, the proposal as the landing's board (move a repo, make a
// new project, rename, Escape, why each is there), what couldn't be placed, and Create with the
// owner's edits, or the server's word when it refuses.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { shellBody } from "./shell-fixtures.ts";

const SERVERS = [
  { id: "s1", label: "eu-b-photon01", surveying: false, error: null, folders: 3, sites: 1 },
  { id: "s2", label: "eu-a-earnest01", surveying: false, error: "The script on the server is older than this Weemuu. Run the setup block again.", folders: 0, sites: 0 },
];
const proj = (key: string, brand: string, name: string, repos: string[], sure: boolean, label: string | null) => ({
  key, brand, name, about: null, repos, sure, sites: sure ? ["app.photon.example"] : [], why: sure ? "Its folder on photon01 holds the repo, and app.photon.example passes to it." : "Its name.",
  servers: label ? [{ id: "s1", label, dirs: ["/home/photon/photon-receiver"] }] : [],
  evidence: [{ k: "Repo", v: repos.join(", ") }, ...(label ? [{ k: "Folders", v: `${label}: /home/photon/photon-receiver` }] : [])],
});
const PROPOSAL = {
  id: "m1", at: "2026-11-25T10:00:00Z", brands: ["Photon", "earnest.io", "Greenleaf"], summary: "",
  projects: [proj("p1", "Photon", "Receiver", ["example-org/photon-receiver"], true, "eu-b-photon01"), proj("p2", "earnest.io", "Ledger", ["example-org/ledger"], false, null), proj("p3", "Photon", "Lens model", ["example-org/load-model"], false, null),
    { ...proj("m1", "Photon", "Photon map", ["example-org/photon-map"], false, null), why: "Photon's map.", evidence: [{ k: "Now", v: "A project already, with no main project" }], move: { projectId: "map" } }],
  unplaced: { repos: ["example-org/oldbox"], running: [{ server: "eu-b-photon01", what: "photon-analyzer" }] },
  created: null as unknown,
};
type Fake = { phase: string; started: unknown[]; created: unknown[]; polls: number; refuse?: string };

async function open(page: Page, f: Fake): Promise<void> {
  await page.route("**/api/**", (route: Route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const state = () => ({
      phase: f.phase,
      error: null,
      lead: { id: "duuni", name: "Duuni" },
      servers: f.phase === "surveying" ? SERVERS.map((s, i) => ({ ...s, surveying: i === 1, error: null })) : SERVERS,
      proposal: f.phase === "ready" ? PROPOSAL : null,
    });
    if (p === "/api/map-servers" && req.method() === "POST") {
      f.started.push(req.postDataJSON());
      f.phase = "surveying";
      return json(202, state());
    }
    if (p === "/api/map-servers") {
      if (f.phase === "surveying" && ++f.polls > 1) f.phase = "ready";
      return json(200, state());
    }
    if (p === "/api/map-servers/create") {
      f.created.push(req.postDataJSON());
      if (f.refuse) return json(400, { error: "bad_input", message: f.refuse });
      return json(200, { ...state(), proposal: { ...PROPOSAL, created: [{ key: "p1", projectId: "receiver", error: null }, { key: "p3", projectId: null, error: "A project has its repo already." }, { key: "m1", projectId: "map", error: null }] } });
    }
    if (p === "/api/shell") return json(200, shellBody({ projects: { brands: [{ id: "photon", name: "Photon" }] } }));
    return json(200, { items: [] });
  });
  await page.goto("/map-servers.html");
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

test("Map my servers: ask, watch it read each server, reshape the proposal on the board, and create with the edits", async ({ page, isMobile, hasTouch }) => {
  const f: Fake = { phase: "idle", started: [], created: [], polls: 0 };
  await open(page, f);
  const brands = page.getByLabel("Your main projects");
  await expect(brands).toHaveValue("Photon");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await brands.fill("Photon, earnest.io and Greenleaf");
  await page.getByRole("button", { name: "Scan the servers" }).click();
  expect(f.started).toEqual([{ brands: ["Photon", "earnest.io", "Greenleaf"], note: null }]);
  // Each server's line while it is read, then the proposal as a board.
  await expect(page.getByText("Reading what runs…")).toBeVisible();
  const board = page.getByRole("group", { name: "Proposed projects" });
  await expect(board).toBeVisible({ timeout: 8000 });
  await expect(page.getByText("2 running on your servers, under 1 main one, ticked. One is a project you have already: it's placed, not made. 2 more come from repos that don't run on a server I read: below, unticked. 1 thing runs with no repo, and 1 repo I couldn't place.")).toBeVisible();
  // What runs comes first, ticked; projects from a repo alone wait under "On GitHub only", unticked.
  await expect(page.getByRole("heading", { name: /^Running on your servers/ })).toBeVisible();
  await expect(board.getByRole("group", { name: "Receiver" })).toBeVisible();
  await expect(board.getByRole("group", { name: "Ledger" })).toBeHidden();
  await expect(page.getByText("photon-analyzer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create 1 project, place 1" })).toBeVisible();
  await expect(page.getByText("2 of 4 chosen")).toBeVisible();
  // Why a project is there, folded under its repos.
  await board.getByRole("group", { name: "Receiver" }).getByText("Why").click();
  await expect(board.getByRole("group", { name: "Receiver" })).toContainText("app.photon.example passes to it");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: test.info().outputPath("map-servers.png"), fullPage: true });

  // Move a repo that couldn't be placed into a project: drag with a mouse, tap then Move here without.
  if (!isMobile && !hasTouch) await page.getByRole("button", { name: "Move oldbox" }).dragTo(board.getByRole("group", { name: "Receiver" }));
  else {
    await page.getByRole("button", { name: "Move oldbox" }).click();
    await board.getByRole("group", { name: "Receiver" }).getByRole("button", { name: "Move here" }).click();
  }
  await expect(page.getByText("Moved oldbox to Receiver.")).toBeVisible();
  // GitHub only opened for the move, so its New project targets were there, and stays open.
  await expect(board.getByRole("group", { name: "Ledger" })).toBeVisible();
  // A new project from a repo, under another main project.
  await page.getByRole("button", { name: "Move load-model" }).click();
  await page.getByRole("button", { name: "New earnest.io project with load-model" }).click();
  await expect(page.getByText("Made a new project from load-model, under earnest.io.")).toBeVisible();
  // The keys: Enter on a chip picks it, Escape puts it down again.
  await page.getByRole("button", { name: "Move photon-receiver" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Moving photon-receiver: tap Move here on a project")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Drag a repo to another project · or tap it, then Move here")).toBeVisible();
  // A project there is already stays as it is; the rest can be renamed before Create.
  await expect(page.getByRole("button", { name: "photon-map, stays in this project" })).toBeDisabled();
  await page.getByRole("button", { name: "Rename project Receiver" }).click();
  await page.getByLabel("New name for project Receiver").fill("Sound receiver");
  await page.keyboard.press("Enter");
  await expect(board.getByRole("group", { name: "Sound receiver" })).toBeVisible();
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);

  await page.getByRole("button", { name: "Create 2 projects, place 1" }).click();
  await expect.poll(() => f.created).toEqual([
    {
      proposalId: "m1",
      keys: ["p1", "m1"],
      repos: { p1: ["example-org/photon-receiver", "example-org/oldbox"] },
      add: [{ brand: "earnest.io", name: "load-model", repos: ["example-org/load-model"] }],
      names: { p1: "Sound receiver" },
    },
  ]);
  await expect(page.getByText("✓ Created 1 project, placed 1 you had under main projects")).toBeVisible();
  await expect(page.getByRole("link", { name: "Photon map → Photon" })).toHaveAttribute("href", "/conversations.html?id=map");
  await expect(page.getByRole("link", { name: "Receiver" })).toHaveAttribute("href", "/conversations.html?id=receiver");
  await expect(page.getByText(/Lens model \(A project has its repo already\.\)/)).toBeVisible();
});

test("Map my servers: when Create is refused, the server's reason shows and the edits stay", async ({ page }) => {
  const f: Fake = { phase: "ready", started: [], created: [], polls: 0, refuse: "example-org/oldbox isn't on a GitHub connection you've let Weemuu read." };
  await open(page, f);
  await page.getByRole("button", { name: "Move oldbox" }).click();
  await page.getByRole("group", { name: "Receiver" }).getByRole("button", { name: "Move here" }).click();
  await page.getByRole("button", { name: "Create 1 project, place 1" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "isn't on a GitHub connection" })).toBeVisible();
  expect(f.created).toEqual([{ proposalId: "m1", keys: ["p1", "m1"], repos: { p1: ["example-org/photon-receiver", "example-org/oldbox"] } }]);
  await expect(page.getByText("Moved oldbox to Receiver.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create 1 project, place 1" })).toBeEnabled();
});

test("/map servers is in the palette", async ({ page }) => {
  await open(page, { phase: "idle", started: [], created: [], polls: 0 });
  await page.keyboard.press("Control+k");
  await page.keyboard.type("map");
  await expect(page.getByRole("dialog", { name: "Find anything" }).getByRole("option").first()).toContainText("/map servers");
});
