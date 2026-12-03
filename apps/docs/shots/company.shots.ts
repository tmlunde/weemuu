// Company: the one answer (asks per thing shipped, six weeks of bars), quality held, and the rows
// one tap deeper; then Culture, the picker of the company's ways of working.
import { ACTS, NORMAL, SETTINGS, STYLES, teamView, WAYS, WEEK } from "../../web/e2e/company-fixtures.ts";
import { fake } from "./fakes-team.ts";
import { clockAt, desktopOnly, shell, shoot, test } from "./shoot.ts";

const ANSWERS: Record<string, unknown> = {
  "/api/team": teamView(),
  "/api/company": NORMAL,
  "/api/company/acts": ACTS,
  "/api/company/week": WEEK,
  "/api/company/settings": SETTINGS,
  "/api/company/culture": { styles: ["learning", "results"], you: null, words: { styles: STYLES, ways: WAYS, max: 2 } },
};

for (const [name, hash] of [["company", ""], ["company-culture", "#culture"]] as const)
  test(name, async ({ page }) => {
    desktopOnly();
    await fake(page, (p) => ANSWERS[p]);
    await shell(page, { team: teamView().members.map((m) => ({ ...m })) });
    await clockAt(page, "2026-12-01T09:10:00Z");
    await page.goto(`/company.html${hash}`);
    await page.locator("main h1").waitFor();
    await page.waitForTimeout(800);
    await shoot(page, name);
  });
