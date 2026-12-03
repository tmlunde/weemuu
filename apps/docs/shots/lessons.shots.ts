// Lessons: a lesson a Weemuu proposes, with its three answers, over the lessons in use.
import { fake, lessonsAnswers } from "./fakes-team.ts";
import { clockAt, desktopOnly, shell, shoot, test } from "./shoot.ts";

test("lessons", async ({ page }) => {
  desktopOnly();
  await fake(page, lessonsAnswers);
  await shell(page, { waiting: 1, lessonWaits: true });
  await clockAt(page, "2026-12-01T09:10:00Z");
  await page.goto("/lessons.html");
  await page.locator("main h1").waitFor();
  await shoot(page, "lessons");
});
