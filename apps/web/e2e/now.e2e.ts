// "Now" in a thread (Now ] on the head line, chat.html), at phone and desktop sizes: the Foundations rules,
// the steps of a live run read every 2 s, a step opening to its raw output as text, idle,
// Pause, and the composer: beside Now on a wide screen, back when Now closes on a phone.
// crew-server is faked.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { chatPaneBody, chatThreadBody } from "./shell-fixtures.ts";

const SOL = { id: "a1", name: "Sol", role: "Designer" };
const THREAD = "00000000-0000-4000-8000-0000000000a1";
const ROW = { id: THREAD, title: "Hello script", members: [SOL] };
const LIVE = {
  live: true,
  task: { id: "i1", title: "Add a hello script" },
  run: { id: "r1", status: "running", startedAt: "2026-11-18T12:00:00.000Z", finishedAt: null },
  steps: [
    { kind: "start", title: "Started" },
    { kind: "read", title: "Reading README.md" },
    { kind: "write", title: "Wrote hello.sh (+2 lines)", detail: "File created successfully" },
    { kind: "run", title: "Ran: bash ./hello.sh → hello", detail: "hello\n<img src=x onerror=alert(1)>" },
    { kind: "refused", title: "Refused: curl -sS https://example.com", detail: "Permission to use Bash with command curl was denied." },
  ],
};
type Fake = { reads: unknown[]; posted: string[]; pause: { status: number; body: unknown }; resume: { status: number; body: unknown }; gets: number; nowReply: { status: number; body: unknown } | null };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function open(page: Page, reads: unknown[]): Promise<Fake> {
  const f: Fake = { reads, posted: [], pause: { status: 200, body: { paused: true } }, resume: { status: 200, body: { resumed: true } }, gets: 0, nowReply: null };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === `/api/chats/${THREAD}`) return json(route, 200, chatThreadBody(ROW, [{ id: "m1", author: "agent", agent: SOL, text: "Starting now.", at: "2026-11-18T12:00:00.000Z" }]));
    if (path === "/api/chats") return json(route, 200, chatPaneBody({ threads: [ROW], agents: [SOL] }));
    if (path === "/api/agents/a1/now") {
      f.gets++;
      if (f.nowReply) return json(route, f.nowReply.status, f.nowReply.body);
      return json(route, 200, f.reads.length > 1 ? f.reads.shift() : f.reads[0]);
    }
    if (path === "/api/agents/a1/pause" && req.method() === "POST") {
      f.posted.push(path);
      return json(route, f.pause.status, f.pause.body);
    }
    if (path === "/api/agents/a1/resume" && req.method() === "POST") {
      f.posted.push(path);
      return json(route, f.resume.status, f.resume.body);
    }
    if (path === "/api/queue") return json(route, 200, { items: [] });
    return json(route, 404, { error: "not_found" });
  });
  // Now starts closed on each test's first page; it remembers itself after that.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("now-test")) {
      sessionStorage.setItem("now-test", "1");
      localStorage.removeItem("weemuu.now.open");
    }
  });
  await page.goto(`/chat.html?thread=${THREAD}`);
  await page.locator(".chat-head").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return f;
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const nowTab = (page: Page) => page.getByRole("button", { name: /^Now/ });
/** Opens Now if it's closed. */
const openNow = async (page: Page) => {
  if ((await nowTab(page).getAttribute("aria-expanded")) !== "true") await nowTab(page).click();
};
const steps = (page: Page) => page.getByRole("list", { name: "What Sol is doing" });

test("Now passes the Foundations rules, live and idle", async ({ page }) => {
  await open(page, [LIVE]);
  await openNow(page);
  await expect(steps(page).getByRole("listitem")).toHaveCount(5);
  await foundations(page);
  await open(page, [{ live: false, task: { id: "i1", title: "Add a hello script" }, run: { ...LIVE.run, status: "succeeded", finishedAt: new Date(Date.now() - 20 * 60_000).toISOString() }, steps: [] }]);
  await openNow(page);
  await expect(page.getByRole("status").filter({ hasText: "Not working right now" })).toHaveText("Not working right now. Last: Add a hello script (20 minutes ago).");
  await foundations(page);
});

test("shows the live run's steps, reads again while it's live, and stops when it's done", async ({ page }) => {
  test.setTimeout(20_000);
  const more = { ...LIVE, steps: [...LIVE.steps, { kind: "commit", title: "Committed: Add hello script" }] };
  const done = { ...more, live: false, run: { ...LIVE.run, status: "succeeded", finishedAt: new Date().toISOString() } };
  await open(page, [LIVE, more, done]);
  await expect(nowTab(page)).toHaveAttribute("aria-expanded", "false");
  await openNow(page);
  await expect(nowTab(page)).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("status").filter({ hasText: "Sol is working on" })).toHaveText("Sol is working on: Add a hello script");
  await expect(steps(page)).toContainText("Reading README.md");
  await expect(steps(page)).toContainText("Committed: Add hello script", { timeout: 6000 });
  await expect(page.getByRole("status").filter({ hasText: "Not working right now" })).toBeVisible({ timeout: 6000 });
});

test("a step opens to its raw output, shown as text and never as markup", async ({ page }) => {
  await open(page, [LIVE]);
  await openNow(page);
  await steps(page).getByText("Ran: bash ./hello.sh → hello").click();
  const detail = steps(page).locator("pre").filter({ hasText: "hello" });
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("<img src=x onerror=alert(1)>");
  await expect(page.locator("main img:not(.wf-still)")).toHaveCount(0);
});

const IDLE = { live: false, task: { id: "i1", title: "Add a hello script" }, run: { ...LIVE.run, status: "succeeded", finishedAt: "2026-11-18T12:05:00.000Z" }, steps: [], paused: null };

test("Pause pauses the agent and says so; a refusal says why", async ({ page }) => {
  const f = await open(page, [LIVE]);
  await openNow(page);
  f.pause = { status: 502, body: { error: "paperclip_failed", message: "Paperclip didn't pause the agent. Try again, or pause it in Paperclip." } };
  await page.getByRole("button", { name: "Pause Sol" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Paperclip didn't" })).toBeVisible();
  f.pause = { status: 200, body: { paused: true } };
  f.reads = [{ ...IDLE, paused: { by: "owner", reason: "Owner paused Sol from Now", at: null, canResume: true } }];
  await page.getByRole("button", { name: "Pause Sol" }).click();
  await expect(page.getByRole("status").filter({ hasText: "paused" })).toHaveText("You paused Sol.");
  await expect(page.getByRole("button", { name: "Pause Sol" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Resume Sol" })).toBeVisible();
  await expect(page.getByText("in Paperclip")).toHaveCount(0);
  expect(f.posted).toEqual(["/api/agents/a1/pause", "/api/agents/a1/pause"]);
});

test("a paused agent shows why, and Resume resumes it within the rules", async ({ page }) => {
  const f = await open(page, [{ ...IDLE, paused: { by: "watchdog", reason: "Sol woke itself up.", at: null, canResume: true } }]);
  await openNow(page);
  await expect(page.getByRole("status").filter({ hasText: "Weemuu paused" })).toHaveText("Weemuu paused Sol: Sol woke itself up. Check Needs you before you resume Sol.");
  // One thing to do about it, as a button.
  await expect(page.getByRole("link", { name: "Open what needs you" })).toHaveAttribute("href", "/n.html?task=i1");
  await expect(page.getByRole("link", { name: "Open its record" })).toHaveAttribute("href", "/n.html?task=i1");
  await foundations(page);
  // Past a used-up budget: crew-server refuses, and the page says why and links to the limit.
  f.resume = { status: 409, body: { error: "budget_stopped", message: "This month's limit for Sol is used up, so Sol stays paused." } };
  await page.getByRole("button", { name: "Resume Sol" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "used up" })).toHaveText("This month's limit for Sol is used up. Raise it and Weemuu resumes Sol by itself.");
  await expect(page.getByRole("link", { name: "See this month on Team" })).toHaveAttribute("href", "/team.html");
  f.resume = { status: 200, body: { resumed: true } };
  f.reads = [IDLE];
  await page.getByRole("button", { name: "Resume Sol" }).click();
  await expect(page.getByRole("status").filter({ hasText: "resumed" })).toHaveText("Sol is resumed. Sol still starts only work you approve.");
  await expect(page.getByRole("button", { name: "Pause Sol" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume Sol" })).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "used up" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Raise the monthly limit" })).toBeHidden();
});

test("a refused Resume says what's wrong in one sentence, with the checks folded under it", async ({ page }) => {
  const f = await open(page, [{ ...IDLE, paused: { by: "budget", reason: "Paused Sol because the team's monthly budget is used up", at: null, canResume: true } }]);
  await openNow(page);
  await expect(page.getByRole("status").filter({ hasText: "limit" })).toHaveText("This month's limit is used up, so Weemuu paused Sol. Raise the limit and Weemuu resumes Sol by itself.");
  await expect(page.getByRole("link", { name: "See this month on Team" })).toBeVisible();
  f.resume = { status: 409, body: { error: "not_safe", message: "Weemuu won't resume Sol: its working folder isn't the sandbox any more: its origin isn't crew-sandbox (x); Weemuu couldn't check its run settings (env, extraArgs), because the checks above failed." } };
  await page.getByRole("button", { name: "Resume Sol" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "won't resume" })).toHaveText("Weemuu won't resume Sol: Sol's working folder isn't the one Weemuu set up.");
  const why = page.getByText("What Weemuu checked");
  await expect(why).toBeVisible();
  await expect(page.getByText("its origin isn't crew-sandbox")).toBeHidden();
  await why.click();
  await expect(page.getByText("its origin isn't crew-sandbox")).toBeVisible();
  await expect(page.getByText("because the checks above failed")).toHaveCount(0);
  await foundations(page);
});

test("the 90% pause says the owner presses Resume, and Resume goes on", async ({ page }) => {
  const f = await open(page, [{ ...IDLE, paused: { by: "month_90", reason: "Paused Sol: the team has used 90% of the monthly cost limit ($27.00 of $30.00)", at: null, canResume: true } }]);
  await openNow(page);
  await expect(page.getByRole("status").filter({ hasText: "90%" })).toHaveText("The team has used 90% of this month's limit, so Weemuu paused Sol and cancelled nothing. Press Resume when you want Sol to go on; Weemuu won't resume Sol by itself.");
  // Raising the limit wouldn't resume Sol, so the page doesn't offer it as the fix.
  await expect(page.getByRole("link", { name: "Raise the monthly limit" })).toHaveCount(0);
  f.resume = { status: 200, body: { resumed: true } };
  f.reads = [IDLE];
  await page.getByRole("button", { name: "Resume Sol" }).click();
  await expect(page.getByRole("status").filter({ hasText: "resumed" })).toHaveText("Sol is resumed. Sol still starts only work you approve.");
  await expect(page.getByRole("button", { name: "Pause Sol" })).toBeVisible();
});

test("a hire waiting for its trial has no Resume", async ({ page }) => {
  await open(page, [{ ...IDLE, paused: { by: "hire", reason: null, at: null, canResume: false } }]);
  await openNow(page);
  await expect(page.getByRole("status").filter({ hasText: "new hire" })).toHaveText("Sol is a new hire, paused until you take Sol live after the trial.");
  await expect(page.getByRole("button", { name: "Resume Sol" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Pause Sol" })).toBeHidden();
});

test("] opens and closes Now; on a phone Now takes the thread's place, on a wide screen it sits beside it", async ({ page }, info) => {
  await open(page, [LIVE]);
  const draft = page.locator("#draft");
  await expect(nowTab(page)).toHaveAttribute("aria-expanded", "false");
  // The name in the head is a link to the Weemuu's page now: leave the field without clicking it.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("]");
  await expect(nowTab(page)).toHaveAttribute("aria-expanded", "true");
  await expect(steps(page)).toContainText("Reading README.md");
  if (info.project.name === "phone") await expect(draft).toBeHidden();
  else await expect(draft).toBeVisible();
  // Typing ] in the message box is just a ].
  await nowTab(page).click();
  await expect(draft).toBeVisible();
  await draft.fill("a");
  await draft.press("]");
  await expect(draft).toHaveValue("a]");
  await expect(nowTab(page)).toHaveAttribute("aria-expanded", "false");
});

test("switching Now → Chat → Now quickly runs one reading loop, not two", async ({ page }) => {
  test.setTimeout(20_000);
  const f = await open(page, [LIVE]);
  for (let i = 0; i < 3; i++) {
    await nowTab(page).click();
    await nowTab(page).click();
  }
  await openNow(page);
  await expect(steps(page)).toContainText("Reading README.md");
  const at = f.gets;
  await page.waitForTimeout(4200);
  // One loop reads every 2 s: about 2 more reads in 4 s, not 4 or more.
  expect(f.gets - at).toBeLessThanOrEqual(3);
});

test("stops reading when signed out or the agent is gone; keeps trying, more slowly, when the server fails", async ({ page }) => {
  test.setTimeout(30_000);
  const f = await open(page, [LIVE]);
  f.nowReply = { status: 404, body: { error: "not_found", message: "There's no such agent on your team." } };
  await openNow(page);
  await expect(page.getByRole("alert").filter({ hasText: "no such agent" })).toBeVisible();
  const stopped = f.gets;
  await page.waitForTimeout(4500);
  expect(f.gets).toBe(stopped);

  await nowTab(page).click();
  f.nowReply = { status: 502, body: { error: "paperclip_failed", message: "Paperclip didn't answer." } };
  await openNow(page);
  await expect(page.getByRole("alert").filter({ hasText: "Paperclip didn't answer." })).toBeVisible();
  const before = f.gets;
  f.nowReply = null;
  // Retries after 4 s (backoff), then it's back.
  await expect(steps(page)).toContainText("Reading README.md", { timeout: 8000 });
  expect(f.gets).toBeGreaterThan(before);
});
