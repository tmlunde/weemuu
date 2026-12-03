// Tools: programs to install for the team, and each Weemuu's tools with their switches.
import { fresh, open } from "./fakes-tools.ts";
import { desktopOnly, shoot, test } from "./shoot.ts";

test("tools", async ({ page }) => {
  desktopOnly();
  const f = fresh();
  f.lesson = [f.kits[1]!.agents[0]!.id];
  f.notes = [];
  await open(page, f);
  await shoot(page, "tools");
});
