// Organise projects at phone, touch and desktop sizes, with crew-server faked and live-shaped data
// (several main projects, projects with 1 to 5 repos at their access levels, one with work going
// on, Weemuu's own): move a repo (drag, or tap then Move here), rename a project and a main
// project, put a project under another main project, Undo, Save with only what changed, the
// server's reason when it refuses (409 would_widen: never more than today), the waiting map's
// line, and the empty page.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { shellBody } from "./shell-fixtures.ts";

type Level = "off" | "read" | "work" | "ship";
const proj = (id: string, name: string, brandId: string | null, repos: string[], more: { access?: Level; busy?: string | null; fixed?: boolean } = {}) => {
  const access = more.access ?? "off";
  // As the server says it (projects.ts whyNotHide): open work, or repos read while not Off.
  const mayHide = more.busy ? `${name} has open work. Finish or drop it first.` : repos.length && access !== "off" ? `${name} reads its repos. Turn it Off first, or move its repos out.` : null;
  return { id, name, brandId, repos: repos.map((r) => `example-org/${r}`), readYes: access !== "off", access, busy: more.busy ?? null, fixed: more.fixed ?? false, hidden: false, mayHide };
};
const STATE = {
  brands: [
    { id: "atlas", name: "Atlas", fixed: false },
    { id: "peer", name: "Peer", fixed: false },
    { id: "photon", name: "Photon", fixed: false },
    { id: "weemuu", name: "Weemuu", fixed: true },
  ],
  projects: [
    proj("atlas-forecast", "Atlas forecast", "atlas", ["atlas", "atlas-api"]),
    proj("cashbook", "Cashbook", "atlas", ["cashbook"], { access: "read" }),
    proj("earth-gl", "earnest.io", "atlas", ["earnest.io", "earnestio-userbackend"]),
    proj("weather-tiles", "Weather tiles", "atlas", ["unheardWeatherFetcher", "unheardWeatherTiler", "gfs-tiles", "unheardheard"]),
    proj("peer-gl", "peer.gl", "peer", ["peer.gl", "peer-user"]),
    proj("photon-insight", "Photon Insight", "photon", ["photon-insight", "photon-logistics-insight", "photon-map", "photon-catalog", "photon-fetch-hais"]),
    proj("photon-lens", "Photon lens", "photon", ["photon-licemodel", "photon-lusedagbok", "photon-matilsynet"], { busy: `Work is open there ("Add the lens layer"). Move its repos once it's done or dropped.` }),
    proj("photon-streaming", "Photon streaming", "photon", ["photon-streamer", "photon-receiver", "photon-camera", "photon-manager"], { access: "work" }),
    proj("photon-ocean", "Photon ocean", "photon", ["photon-ocean"], { access: "read" }),
    proj("crew-sandbox", "Crew sandbox", null, ["crew-sandbox", "crew-sandbox-2"]),
    proj("weemuu", "Weemuu", "weemuu", [], { fixed: true }),
  ],
  map: { open: 17, lead: "Duuni" },
};
type Fake = { saved: unknown[]; refuse?: { error: string; message: string }; empty?: boolean };
/** The nav's projects (GET /api/shell), from the same projects, so the sidebar and the page agree. */
const navProjects = (st: typeof STATE) => ({
  brands: st.brands.map((b) => ({ id: b.id, name: b.name, shared: null, projects: st.projects.filter((x) => x.brandId === b.id).map((x) => ({ id: x.id, name: x.name, brandId: b.id })) })),
  projects: st.projects.filter((x) => x.brandId === null).map((x) => ({ id: x.id, name: x.name, brandId: null })),
});

async function open(page: Page, f: Fake): Promise<void> {
  await page.route("**/api/**", (route: Route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const state = f.empty ? { brands: [{ id: "weemuu", name: "Weemuu", fixed: true }], projects: [], map: { open: 0, lead: "Duuni" } } : STATE;
    if (p === "/api/organise" && req.method() === "POST") {
      f.saved.push(req.postDataJSON());
      if (f.refuse) return json(409, f.refuse);
      // As the server answers a Save that moved repos: the projects' architecture read again.
      const rereads = [
        { projectId: "photon-insight", name: "Photon Insight", started: true, why: null },
        { projectId: "photon-ocean", name: "Photon ocean", started: true, why: null },
      ];
      return json(200, { ...STATE, projects: STATE.projects.map((x) => (x.id === "cashbook" ? { ...x, name: "Cashbook API" } : x)), rereads });
    }
    if (p === "/api/organise") return json(200, state);
    if (p === "/api/shell") return json(200, shellBody({ projects: f.empty ? {} : navProjects(STATE), mapWaiting: state.map }));
    if (p === "/api/projects") return json(200, f.empty ? { brands: [], projects: [] } : navProjects(STATE));
    return json(200, { items: [] });
  });
  await page.goto("/organise.html");
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const group = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
/** A full-page picture from the top: the sidebar is fixed, so a picture taken scrolled draws it lower down. */
async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.ORG_SHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${process.env.ORG_SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true });
}

test("Organise projects: the projects under their main projects, a waiting map, and the house rules", async ({ page }) => {
  await open(page, { saved: [] });
  await expect(page.getByRole("heading", { name: "Organise projects", level: 1 })).toBeVisible();
  await expect(page.getByText("Duuni's map of your servers waits: 17 proposed projects.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Review Duuni's map" })).toHaveAttribute("href", "/map-servers.html");
  // Each main project with its projects; the projects with none last; Weemuu's own, fixed.
  await expect(group(page, "Main project Atlas")).toContainText("4 projects");
  await expect(group(page, "Main project No main project")).toContainText("Crew sandbox");
  await expect(group(page, "Photon Insight").getByRole("button", { name: /^Move / })).toHaveCount(5);
  await expect(group(page, "Photon lens")).toContainText("3 repos · work going on");
  await expect(page.getByRole("button", { name: "photon-licemodel, stays in this project" })).toBeDisabled();
  // Each project with its access level; a level closes nothing here, the server checks the move.
  await expect(group(page, "Photon streaming")).toContainText("4 repos · Work");
  await expect(group(page, "Photon ocean")).toContainText("1 repo · Read");
  await expect(group(page, "Crew sandbox")).toContainText("2 repos · Off");
  await expect(group(page, "Weemuu")).toContainText("Weemuu's own look");
  await expect(group(page, "Weemuu").getByRole("combobox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Nothing to save" })).toBeDisabled();
  // The shell as on every page: on a wide screen the sidebar sits at the top, scrolled or not,
  // and lists the same projects the page shows.
  if (page.viewportSize()!.width >= 760) {
    const nav = page.getByRole("navigation", { name: "Weemuu" });
    await expect(nav.getByRole("link", { name: "Photon Insight" })).toBeVisible();
    await expect(nav.getByText("No projects yet.")).toHaveCount(0);
    expect((await nav.boundingBox())!.y).toBeLessThan(20);
    await group(page, "Crew sandbox").scrollIntoViewIfNeeded();
    expect((await nav.boundingBox())!.y).toBeLessThan(20);
  }
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: test.info().outputPath("organise.png"), fullPage: true });
  await shot(page, "organise");
});

test("Organise projects: move a repo, rename, put a project under another main project, undo, and save only what changed", async ({ page, isMobile, hasTouch }) => {
  const f: Fake = { saved: [] };
  await open(page, f);
  // A repo into another project: drag with a mouse, tap then Move here without.
  if (!isMobile && !hasTouch) {
    // Both in sight first: a scroll in the middle of an HTML drag drops it.
    await group(page, "Photon ocean").scrollIntoViewIfNeeded();
    await page.getByRole("button", { name: "Move photon-map" }).dragTo(group(page, "Photon ocean"));
  } else {
    await page.getByRole("button", { name: "Move photon-map" }).click();
    // While a repo is picked, a project with work going on says why, and offers no Move here;
    // a project at a level is open (the server refuses a move that would widen).
    await expect(group(page, "Photon lens")).toContainText("Work is open there");
    await expect(group(page, "Photon lens").getByRole("button", { name: "Move here" })).toHaveCount(0);
    await expect(group(page, "Photon streaming").getByRole("button", { name: "Move here" })).toHaveCount(1);
    if (process.env.ORG_SHOTS) await page.screenshot({ path: `${process.env.ORG_SHOTS}/organise-picked-${test.info().project.name}.png`, fullPage: false });
    await group(page, "Photon ocean").getByRole("button", { name: "Move here" }).click();
  }
  await expect(page.getByText("Moved photon-map to Photon ocean.")).toBeVisible();
  await expect(group(page, "Photon ocean").getByRole("button", { name: "Move photon-map" })).toBeVisible();
  // Rename a project and a main project: tap the name, type, Enter.
  await page.getByRole("button", { name: "Rename project Cashbook" }).click();
  await page.getByLabel("New name for project Cashbook").fill("Cashbook API");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Renamed Cashbook to Cashbook API.")).toBeVisible();
  await page.getByRole("button", { name: "Rename main project Atlas" }).click();
  await page.getByLabel("New name for main project Atlas").fill("earnest.io");
  await page.keyboard.press("Enter");
  await expect(group(page, "Main project earnest.io")).toBeVisible();
  // A project under another main project.
  await page.getByLabel("Main project of Crew sandbox").selectOption({ label: "Peer" });
  await expect(page.getByText("Put Crew sandbox under Peer.")).toBeVisible();
  await expect(group(page, "Main project Peer")).toContainText("Crew sandbox");
  // The group with no main project goes once it's empty.
  await expect(group(page, "Main project No main project")).toHaveCount(0);
  await expect(page.getByText("4 unsaved changes")).toBeVisible();
  // Undo takes the last change back, then the one before.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(group(page, "Main project No main project")).toContainText("Crew sandbox");
  await expect(page.getByText("Renamed the main project Atlas to earnest.io.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(group(page, "Main project Atlas")).toBeVisible();
  await expect(page.getByText("Renamed Cashbook to Cashbook API.")).toBeVisible();
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await shot(page, "organise-changes");

  // Save sends only what changed, then the page shows the projects as they are now.
  await page.getByRole("button", { name: "Save 2 changes" }).click();
  await expect.poll(() => f.saved).toEqual([{ moves: [{ repo: "example-org/photon-map", to: "photon-ocean" }], names: { cashbook: "Cashbook API" } }]);
  await expect(page.getByRole("status").filter({ hasText: "Saved. Weemuu is reading the architecture of Photon Insight and Photon ocean again, from their repos as they are now (free, no agent)." })).toBeVisible();
  await shot(page, "organise-saved");
  await expect(page.getByRole("button", { name: "Nothing to save" })).toBeDisabled();
  await expect(group(page, "Cashbook API")).toBeVisible();
});

test("Organise projects: hide a project and show it again; one that's read or busy says why first", async ({ page }) => {
  const f: Fake = { saved: [] };
  await open(page, f);
  // A project the team reads: Hide says what to do, and nothing changes.
  await page.getByRole("button", { name: "Hide Cashbook" }).click();
  await expect(page.getByRole("alert")).toHaveText("Cashbook reads its repos. Turn it Off first, or move its repos out.");
  await expect(page.getByRole("button", { name: "Nothing to save" })).toBeDisabled();
  // Weemuu's example: hidden, it leaves its group and waits in Hidden; Undo and Show again bring it back.
  await page.getByRole("button", { name: "Hide Weemuu" }).click();
  await expect(page.getByText("Hid Weemuu.")).toBeVisible();
  await expect(group(page, "Main project Weemuu")).toHaveCount(0);
  const hidden = page.getByRole("region", { name: "Hidden projects" });
  await expect(hidden).toContainText("Hidden · 1");
  await expect(hidden).toContainText("Weemuu");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(hidden).toHaveCount(0);
  await page.getByRole("button", { name: "Hide Weemuu" }).click();
  // An Off project with repos may go too.
  await page.getByRole("button", { name: "Hide Crew sandbox" }).click();
  await expect(hidden).toContainText("Hidden · 2");
  await hidden.getByRole("button", { name: "Show again: Crew sandbox" }).click();
  await expect(page.getByText("Showed Crew sandbox again.")).toBeVisible();
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectNoSidewaysScroll(page);
  await shot(page, "organise-hidden");
  await page.getByRole("button", { name: "Save 1 change" }).click();
  await expect.poll(() => f.saved).toEqual([{ hidden: { weemuu: true } }]);
});

test("Organise projects: + New project leads to New project; + New main project is named and takes a project", async ({ page }) => {
  const f: Fake = { saved: [] };
  await open(page, f);
  await expect(page.getByRole("link", { name: "+ New project" })).toHaveAttribute("href", "/new-project.html");
  await page.getByRole("button", { name: "+ New main project" }).click();
  await expect(page.getByText("Added the main project New main project.")).toBeVisible();
  await page.getByRole("button", { name: "Rename main project New main project" }).click();
  await page.getByLabel("New name for main project New main project").fill("Oldbox");
  await page.keyboard.press("Enter");
  await page.getByLabel("Main project of Crew sandbox").selectOption({ label: "Oldbox" });
  await expect(group(page, "Main project Oldbox")).toContainText("Crew sandbox");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await shot(page, "organise-new-main");
  await page.getByRole("button", { name: "Save 2 changes" }).click();
  await expect.poll(() => f.saved).toEqual([{ brands: { "crew-sandbox": "new-1" }, newBrands: { "new-1": "Oldbox" } }]);
});

test("Organise projects: when Save is refused, the server's reason shows and the changes stay", async ({ page }) => {
  const reason = "example-org/photon-map is at off in Photon Insight; Cashbook is at read. Lower Cashbook first, or raise Photon Insight.";
  const f: Fake = { saved: [], refuse: { error: "would_widen", message: reason } };
  await open(page, f);
  await page.getByRole("button", { name: "Move photon-map" }).click();
  await group(page, "Cashbook").getByRole("button", { name: "Move here" }).click();
  await page.getByRole("button", { name: "Save 1 change" }).click();
  await expect(page.getByRole("alert").filter({ hasText: reason })).toBeVisible();
  expect(f.saved).toEqual([{ moves: [{ repo: "example-org/photon-map", to: "cashbook" }] }]);
  await expect(group(page, "Cashbook").getByRole("button", { name: "Move photon-map" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save 1 change" })).toBeEnabled();
  // Escape lets go of a picked repo.
  await page.getByRole("button", { name: "Move atlas-api" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Moving atlas-api: tap Move here on a project")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Drag a repo to another project · or tap it, then Move here")).toBeVisible();
});

test("Organise projects: with no projects yet, the ways to make them", async ({ page }) => {
  await open(page, { saved: [], empty: true });
  await expect(page.getByRole("main").getByText(/^No projects yet\./)).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "New project" })).toHaveAttribute("href", "/new-project.html");
  await expect(page.getByRole("main").getByRole("link", { name: "Map my servers" })).toHaveAttribute("href", "/map-servers.html");
  await expectNoAxeViolations(page);
});

test("/organise projects is in the palette", async ({ page }) => {
  await open(page, { saved: [] });
  await page.keyboard.press("Control+k");
  await page.keyboard.type("organise");
  await expect(page.getByRole("dialog", { name: "Find anything" }).getByRole("option").first()).toContainText("/organise projects");
});
