// First run (setup.html): Create your Weemuu from the one-time link, Claude signed in with Duuni
// joined, and the setup hub once every step is done.
import { at, CODE, fakeServer, fresh, mapped, open } from "../../web/e2e/onboarding-fixtures.ts";
import { desktopOnly, shell, shoot, test } from "./shoot.ts";

test("setup-claim", async ({ page }) => {
  desktopOnly();
  await open(page, `#code=${CODE}`, fresh());
  await shoot(page, "setup-claim");
});

test("setup-claude", async ({ page }) => {
  await open(page, "#claude", at("claude"));
  await page.getByRole("button", { name: /Sign in with Claude/ }).click();
  await page.getByLabel("The code Claude showed you").fill("good-code");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("joined as your Tech Lead").waitFor();
  await shoot(page, "setup-claude");
});

test("setup-hub", async ({ page }) => {
  desktopOnly();
  await fakeServer(page, mapped());
  await shell(page);
  await page.goto("/setup.html");
  await page.locator("h1").first().waitFor();
  await shoot(page, "setup-hub");
});
