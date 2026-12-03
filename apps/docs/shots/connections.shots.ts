// Set up › Connections: GitHub (the app, with its repos), a server and a Gemini key, all working;
// then the GitHub panel open.
import { fakeConnections, GITHUB_ID } from "./fakes-projects.ts";
import { desktopOnly, shell, shoot, test } from "./shoot.ts";

test("connections", async ({ page }) => {
  desktopOnly();
  await fakeConnections(page);
  await shell(page);
  await page.goto("/connections.html");
  await page.locator("main h1").waitFor();
  await shoot(page, "connections");
  await page.goto(`/connections.html#c/${GITHUB_ID}`);
  await page.locator("dialog[open] h2").first().waitFor();
  await shoot(page, "connections-github");
});
