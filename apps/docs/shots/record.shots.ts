// A task's record (n.html?PHO-21): a full-path task in Build, its steps, checks and plans.
import { WORK_FULL } from "../../web/e2e/work-fixtures.ts";
import { KOOTI, shell, shoot, test, WORLD, type Route } from "./shoot.ts";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

test("record", async ({ page }) => {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/names") return json(route, { keys: ["PHO", "PMAP", "LIG"] });
    if (p === "/api/names/PHO-21") return json(route, WORK_FULL);
    if (p === "/api/team") return json(route, { members: [{ id: "lead", name: "Duuni", role: "Tech Lead", status: "working" }, { id: "feeni", name: "Feeni", role: "Designer", status: "idle" }, { id: "kooti", name: "Kooti", role: "Tester", status: "idle" }] });
    return json(route, { error: "not_found" }, 404);
  });
  await shell(page, { team: [...WORLD.team, KOOTI] });
  await page.goto("/n.html?PHO-21");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await shoot(page, "record");
});
