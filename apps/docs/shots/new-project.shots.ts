// New project: a repo picked, its name, its main project, its keepers and the access level (Read).
import { fakeNewProject } from "./fakes-projects.ts";
import { desktopOnly, shell, shoot, test } from "./shoot.ts";

test("new-project", async ({ page }) => {
  desktopOnly();
  await fakeNewProject(page);
  await shell(page, {
    projects: { brands: [{ id: "brightframe", name: "Brightframe", projects: [{ id: "tiles", name: "Tiles" }] }], projects: [] },
    states: {},
    team: [
      { id: "a1", name: "Duuni", role: "Tech Lead", status: "asleep", face: { colour: "#3D5FA8", ears: "nub" } },
      { id: "a2", name: "Feeni", role: "Designer", status: "asleep", face: { colour: "#B04A8C", ears: "flop" } },
    ],
  });
  await page.goto("/new-project.html?repo=brightframe%2Fweb&brand=brightframe");
  await page.getByLabel("Project name").waitFor();
  await shoot(page, "new-project", { fullPage: true });
});
