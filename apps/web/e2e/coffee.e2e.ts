// What they may bring up (coffee.html, coffee C2) at all three sizes: the Foundations rules, each
// control saving at once with what it changed, the city placed with this device's location (to two
// decimals on the server), a refused save saying nothing changed, and a member turned away.
// crew-server is faked in the browser (lean/coffee-routes.ts's shapes).
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

type Settings = {
  topics: Record<"done" | "outside" | "city" | "starter", boolean>;
  city: { name: string; lat: number | null; lon: number | null } | null;
  industries: string[];
  sources: { url: string; host: string }[];
  chattiness: "morning" | "few" | "off";
};
type Fake = { settings: Settings; puts: Record<string, unknown>[]; refuse?: number; status?: number; role?: string };

const DEFAULTS: Settings = { topics: { done: true, outside: true, city: true, starter: true }, city: null, industries: [], sources: [], chattiness: "morning" };
const fresh = (over: Partial<Settings> = {}): Fake => ({ settings: { ...DEFAULTS, ...over }, puts: [] });

async function open(page: Page, f: Fake = fresh()): Promise<Fake> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const json = (s: number, body: unknown) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/api/shell") return json(200, { brands: [], projects: [], team: [], waiting: 0, states: {}, me: { role: f.role ?? "owner" } });
    if (p !== "/api/coffee/settings") return json(404, { error: "not_found" });
    if (f.status) return json(f.status, { error: "forbidden" });
    const answer = () => json(200, { settings: f.settings, suggested: ["Aquaculture", "Weather and maps"] });
    if (method === "GET") return answer();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    f.puts.push(body);
    if (f.refuse) return json(f.refuse, { error: "bad_input", field: "sources", message: "server words never shown" });
    const next = { ...f.settings, ...body } as Settings;
    if (body.topics) next.topics = { ...f.settings.topics, ...(body.topics as Settings["topics"]) };
    if (Array.isArray(body.sources)) next.sources = (body.sources as string[]).map((u) => ({ url: u.startsWith("http") ? u : `https://${u}/`, host: u.replace(/^https?:\/\//, "").replace(/\/.*$/, "") }));
    if (body.city && typeof body.city === "object") {
      const c = body.city as { name: string; lat?: number; lon?: number };
      next.city = { name: c.name, lat: c.lat === undefined ? null : Math.round(c.lat * 100) / 100, lon: c.lon === undefined ? null : Math.round(c.lon * 100) / 100 };
    }
    f.settings = next;
    return answer();
  });
  await page.goto("/coffee.html");
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return f;
}

const status = (page: Page) => page.locator("main [role=status]");

for (const [name, over] of [
  ["the defaults", {}],
  ["everything set", { city: { name: "Bergen", lat: 60.39, lon: 5.32 }, industries: ["Aquaculture"], sources: [{ url: "https://fishfarmingexpert.com/", host: "fishfarmingexpert.com" }], chattiness: "few" }],
] as const)
  test(`passes the Foundations rules: ${name}`, async ({ page }) => {
    await open(page, fresh(over as Partial<Settings>));
    await expectNoAxeViolations(page);
    await expectNoAxeViolations(page, ["best-practice"]);
    await expectTouchTargets(page);
    await expectTextSizes(page);
    await expectNoSidewaysScroll(page);
  });

test("a topic's switch saves at once and says so; topics not built yet say when they start", async ({ page }) => {
  const f = await open(page);
  const starter = page.getByRole("switch", { name: "A conversation starter" });
  await expect(starter).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("Starts with coffee chats.")).toBeVisible();
  await starter.click();
  await expect(page.getByRole("switch", { name: "A conversation starter" })).toHaveAttribute("aria-checked", "false");
  await expect(status(page)).toHaveText("A conversation starter: off.");
  expect(f.puts).toEqual([{ topics: { starter: false } }]);
  await expect(page.getByRole("switch", { name: "A conversation starter" })).toBeFocused();
});

test("the city: typed, then placed once with this device's location", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 60.392993, longitude: 5.324152 });
  const f = await open(page);
  await expect(page.getByText("No city yet.")).toBeVisible();
  await page.getByRole("button", { name: "Use this device's location" }).click();
  await expect(status(page)).toHaveText("Type the city's name first.");
  await page.getByLabel("City", { exact: true }).fill("Bergen");
  await page.getByRole("button", { name: "Save the city" }).click();
  await expect(status(page)).toHaveText("City: Bergen.");
  await expect(page.getByText(/^Not placed yet/)).toBeVisible();
  await page.getByRole("button", { name: "Use this device's location" }).click();
  await expect(page.getByText("Placed at 60.39, 5.32, to about a kilometre.")).toBeVisible();
  expect(f.puts.at(-1)).toEqual({ city: { name: "Bergen", lat: 60.392993, lon: 5.324152 } });
});

test("industries: suggested from the projects, added and removed", async ({ page }) => {
  const f = await open(page);
  await expect(page.getByText("Suggested from your projects:")).toBeVisible();
  await page.getByRole("button", { name: "Add Aquaculture" }).click();
  await expect(status(page)).toHaveText("Added Aquaculture.");
  await expect(page.getByRole("button", { name: "Add Aquaculture" })).toHaveCount(0);
  await page.getByLabel("Add an industry").fill("Shipping");
  await page.getByLabel("Add an industry").press("Enter");
  await expect(status(page)).toHaveText("Added Shipping.");
  await page.getByRole("button", { name: "Remove Aquaculture" }).click();
  expect(f.puts.map((b) => b.industries)).toEqual([["Aquaculture"], ["Aquaculture", "Shipping"], ["Shipping"]]);
});

test("sources: added and removed; a refused one says nothing changed", async ({ page }) => {
  const f = await open(page);
  await page.getByLabel("Add a source").fill("fishfarmingexpert.com");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await expect(page.getByText("fishfarmingexpert.com", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Remove fishfarmingexpert.com" }).click();
  await expect(page.getByText("None yet.")).toBeVisible();
  f.refuse = 400;
  await page.getByLabel("Add a source").fill("not a site");
  await page.getByLabel("Add a source").press("Enter");
  await expect(status(page)).toHaveText("That isn't a web address Weemuu can use, like example.com/news. Nothing changed.");
  await expect(page.getByText("server words never shown")).toHaveCount(0);
});

test("how chatty: three choices, one picked, saved at once", async ({ page }) => {
  const f = await open(page);
  await expect(page.getByRole("radio", { name: /Once in the morning/ })).toBeChecked();
  await page.getByRole("radio", { name: /A few times a day/ }).check();
  await expect(status(page)).toHaveText("A few times a day.");
  await expect(page.getByRole("radio", { name: /A few times a day/ })).toBeChecked();
  expect(f.puts).toEqual([{ chattiness: "few" }]);
  await expect(page.getByText(/Never on an evening or a weekend\./)).toBeVisible();
});

test("a member is told only the owner chooses", async ({ page }) => {
  const f = fresh();
  f.status = 403;
  f.role = "member";
  await open(page, f);
  await expect(page.getByText("Only the owner chooses what the team brings up.")).toBeVisible();
});
