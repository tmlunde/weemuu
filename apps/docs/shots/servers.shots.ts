// Servers: the list with the first server open beside it (desktop), the list alone (phone), and
// one server opened on a phone.
import { answerServers, S1 } from "./fakes-servers.ts";
import { isPhone, shoot, test } from "./shoot.ts";

test("servers", async ({ page }) => {
  await page.route("**/api/**", (route) => answerServers(route));
  await page.goto("/servers.html");
  await page.getByRole("list", { name: "Servers" }).waitFor();
  await shoot(page, "servers");
});

test("server", async ({ page }) => {
  test.skip(!isPhone(page), "on a desktop the list shows the first server already");
  await page.route("**/api/**", (route) => answerServers(route));
  await page.goto(`/servers.html#${S1}`);
  await page.locator("main h1").first().waitFor();
  await shoot(page, "server");
});
