// Every built page loads without an uncaught error, even when crew-server answers nothing
// useful. (A Node-only import that only breaks the dev server is caught by bundle.test.ts.)
import { expect, test } from "@playwright/test";

const PAGES = ["/", "/queue.html", "/chat.html", "/chat.html?project=x", "/work.html", "/n.html?PHO-1", "/team.html", "/setup.html", "/hire.html", "/project.html", "/project.html?id=x&view=architecture", "/servers.html", "/connections.html", "/tools.html", "/map-servers.html", "/weemuu.html?id=x", "/lessons.html", "/members.html", "/conversations.html?id=x", "/library.html?brand=weemuu", "/show.html?id=x", "/organise.html", "/new-project.html"];

for (const path of PAGES) {
  test(`${path} loads without an uncaught error`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "signed_out" }) }));
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
  });
}
