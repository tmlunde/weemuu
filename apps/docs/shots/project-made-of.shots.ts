// A project's Made of, on Architecture: the parts read from the repo, what differs, and the Access
// level in the header (Read).
import { fakeMadeOf, SCAN_TEAM } from "./fakes-projects.ts";
import { desktopOnly, shell, shoot, test } from "./shoot.ts";

test("project-made-of", async ({ page }) => {
  desktopOnly();
  await fakeMadeOf(page);
  await shell(page, { projects: { brands: [{ id: "photon", name: "Photon", projects: [{ id: "photon-scan", name: "Photon Scan" }, { id: "photon-map", name: "Photon Map" }] }], projects: [] }, states: { "photon-scan": "moving" }, team: SCAN_TEAM });
  await page.goto("/project.html?id=photon-scan&view=architecture");
  await page.getByRole("button", { name: /^Access Read/ }).waitFor();
  await shoot(page, "project-made-of", { fullPage: true });
});
