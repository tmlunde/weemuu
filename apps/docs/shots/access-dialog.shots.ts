// The access level dialog, opened from Access in a project's header: the four levels with their
// words, Work picked over the current Read.
import { fakeMadeOf, SCAN_TEAM } from "./fakes-projects.ts";
import { desktopOnly, shell, shoot, test } from "./shoot.ts";

test("access-dialog", async ({ page }) => {
  desktopOnly();
  await fakeMadeOf(page);
  await shell(page, { projects: { brands: [{ id: "photon", name: "Photon", projects: [{ id: "photon-scan", name: "Photon Scan" }, { id: "photon-map", name: "Photon Map" }] }], projects: [] }, states: { "photon-scan": "moving" }, team: SCAN_TEAM });
  await page.goto("/project.html?id=photon-scan&view=architecture");
  await page.getByRole("button", { name: /^Access Read/ }).click();
  const sheet = page.getByRole("dialog", { name: "What may the team do on Photon Scan?" });
  await sheet.getByRole("radio", { name: /^Work/ }).check();
  await shoot(page, "access-dialog");
});
