// A brand's design library (Photon's): the head, who keeps it, the sections and the overview card;
// then one section (Colour) with a colour picked and its panel open.
import { replies } from "../../web/e2e/library-fixtures.ts";
import { desktopOnly, shoot, test } from "./shoot.ts";

test("library", async ({ page }) => {
  desktopOnly();
  const all = replies();
  // No shot reaches Google: a library's Google Fonts are refused, as in the e2e tests.
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route("**/api/**", (route) => {
    const r = all[new URL(route.request().url()).pathname] ?? { status: 404, body: { error: "not_found" } };
    return route.fulfill({ status: r.status, contentType: r.type ?? "application/json", body: typeof r.body === "string" ? r.body : JSON.stringify(r.body) });
  });
  await page.goto("/library.html?brand=photon");
  await page.locator("main h1").waitFor();
  await shoot(page, "library");
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await page.getByRole("button", { name: "Deep sea" }).click();
  await shoot(page, "library-colour");
});
