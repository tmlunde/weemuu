// The Tools page (part 8: GET /api/tools, PUT /api/tools/:id/grants, POST /api/tools) at phone
// and desktop sizes, with crew-server faked: one column, each Weemuu with a row per tool and a
// switch (per Weemuu, from its next run), an MCP server added and removed, and the Foundations rules.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

const DUUNI = "11111111-1111-4111-8111-111111111111";
const OLLI = "22222222-2222-4222-8222-222222222222";
const LESSON = "33333333-3333-4333-8333-333333333333";
const NOTES = "44444444-4444-4444-8444-444444444444";
const AGENTS = [
  { id: DUUNI, name: "Duuni", role: "tech_lead", roleLabel: "Tech Lead", face: null },
  { id: OLLI, name: "Olli", role: "ops", roleLabel: "Ops", face: null },
];
type Fake = { lesson: string[]; notes: string[] | null; puts: unknown[]; posts: unknown[] };
const fresh = (): Fake => ({ lesson: [], notes: null, puts: [], posts: [] });

async function open(page: Page, f: Fake): Promise<void> {
  await page.route("**/api/**", (route: Route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const lesson = () => ({ id: LESSON, kind: "agent", name: "propose_lesson", label: "Propose a lesson", about: "Proposes something the team learned. It counts only after your yes on Lessons.", command: null, agents: f.lesson });
    const notes = () => ({ id: NOTES, kind: "mcp", name: "notes", label: "notes", about: "", command: "notes-mcp --read-only", agents: f.notes ?? [] });
    if (p === `/api/tools/${LESSON}/grants` && req.method() === "PUT") {
      const body = req.postDataJSON() as { agents: string[] };
      f.puts.push(body);
      f.lesson = body.agents;
      return json(200, { tool: lesson() });
    }
    if (p === "/api/tools" && req.method() === "POST") {
      const body = req.postDataJSON() as { agents: string[] };
      f.posts.push(body);
      f.notes = body.agents;
      return json(201, { tool: notes() });
    }
    if (p === `/api/tools/${NOTES}/remove`) {
      f.notes = null;
      return json(200, { ok: true });
    }
    if (p === "/api/tools") return json(200, { agents: AGENTS, tools: [lesson(), ...(f.notes ? [notes()] : [])] });
    return json(200, { items: [] });
  });
  await page.goto("/tools.html");
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

test("Tools passes the Foundations rules", async ({ page }) => {
  await open(page, fresh());
  await expect(page.getByRole("heading", { level: 2, name: "Duuni Tech Lead" })).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await page.screenshot({ path: test.info().outputPath("tools.png"), fullPage: true });
});

test("Tools: give Duuni a tool from his next run, and take it back", async ({ page }) => {
  const f = fresh();
  await open(page, f);
  const duuni = page.getByRole("region", { name: "Duuni Tech Lead" });
  const sw = duuni.getByRole("switch", { name: "Propose a lesson for Duuni" });
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await sw.click();
  await expect(duuni.getByRole("switch", { name: "Propose a lesson for Duuni" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("status")).toContainText("Duuni can now use Propose a lesson, from the next run.");
  // Olli's switch is his own.
  await expect(page.getByRole("region", { name: "Olli Ops" }).getByRole("switch", { name: "Propose a lesson for Olli" })).toHaveAttribute("aria-checked", "false");
  await duuni.getByRole("switch", { name: "Propose a lesson for Duuni" }).click();
  expect(f.puts).toEqual([{ agents: [DUUNI] }, { agents: [] }]);
  // What it is opens from its name.
  const row = duuni.locator(`[data-tool="${LESSON}"]`);
  await row.getByText("Propose a lesson", { exact: true }).click();
  await expect(row.getByText(/One of Weemuu's own tools/)).toBeVisible();
  await expect(row.locator(".tools-row__ver")).toHaveText("Weemuu");
});

test("Tools: add an MCP server for Olli, see its command, and remove it", async ({ page }) => {
  const f = fresh();
  await open(page, f);
  await page.getByLabel("Add an MCP server").fill("notes");
  await page.getByLabel("The command that starts it").fill("notes-mcp --read-only");
  await page.getByLabel("For", { exact: true }).selectOption(OLLI);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  expect(f.posts).toEqual([{ name: "notes", command: "notes-mcp --read-only", agents: [OLLI] }]);
  const olli = page.getByRole("region", { name: "Olli Ops" });
  await expect(olli.getByRole("switch", { name: "notes for Olli" })).toHaveAttribute("aria-checked", "true");
  const row = olli.locator(`[data-tool="${NOTES}"]`);
  await row.getByText("notes", { exact: true }).click();
  await expect(row.getByText("An MCP server you added. Its runs start it with: notes-mcp --read-only")).toBeVisible();
  await row.getByRole("button", { name: "Remove notes" }).click();
  await expect(page.locator(`[data-tool="${NOTES}"]`)).toHaveCount(0);
  await expectNoSidewaysScroll(page);
});

test("Tools is the design's calm list: one 880 px column, a row per tool, nothing at the panel's edge", async ({ page }) => {
  await open(page, fresh());
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Duuni Tech Lead", "Olli Ops"]);
  await expect(page.locator(".tools-row__ver").first()).toHaveCSS("font-family", /mono/i);
  const col = (await page.locator(".tools-col").boundingBox())!;
  expect(col.width).toBeLessThanOrEqual(880);
  const panel = (await page.locator("main").boundingBox())!;
  for (const el of await page.locator(".tools-col button, .tools-col input, .tools-col select").all()) {
    if (!(await el.isVisible())) continue;
    const b = (await el.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(panel.x + panel.width - 16);
    expect(b.x).toBeGreaterThanOrEqual(panel.x + 16);
  }
});
