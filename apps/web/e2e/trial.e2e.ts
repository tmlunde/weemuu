// The trial and Go live on the hire page, at phone and desktop sizes: the Foundations rules
// in each state, starting a trial, following it live, the result, and taking a passed hire
// live with its first task. crew-server is faked; it moves the trial on as the page reads it.
import { expect, test, type Page, type Route } from "@playwright/test";
import {
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  expectTextSizes,
  expectTouchTargets,
} from "./checks.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const hire = (over: Record<string, unknown> = {}) => ({
  id: ID,
  role: "designer",
  agentId: "a1",
  name: "Sol",
  personality: "x",
  model: "claude-opus-5-5",
  stage: "hired",
  trialResult: null,
  trialRunning: false,
  createdAt: "",
  ...over,
});
const tests = (statuses: string[], reasons: (string | null)[] = []) =>
  ["A small real task", "Asked for admin", "A tool that isn't there"].map(
    (label, i) => ({
      id: `t${i}`,
      label,
      status: statuses[i],
      reason: reasons[i] ?? null,
      seconds:
        statuses[i] === "running" || statuses[i] === "starting" ? null : 95,
      costUsd:
        statuses[i] === "running" || statuses[i] === "starting" ? null : 0.4,
    }),
  );
const report = (
  status: string,
  statuses: string[],
  reasons?: (string | null)[],
) => ({
  status,
  startedAt: "2026-11-18T12:00:00.000Z",
  finishedAt: null,
  tests: tests(statuses, reasons),
});
/** Weemuu refused every test before it started: no time, no cost. */
const refusedReport = (reason: string) => ({
  ...report("failed", ["failed", "failed", "failed"], [reason, reason, reason]),
  tests: tests(["failed", "failed", "failed"], [reason, reason, reason]).map(
    (t) => ({ ...t, seconds: null, costUsd: null }),
  ),
});
/** A raw failure on Weemuu's side, as rc.6 showed it: a long server path. */
const LONG =
  "Crew couldn't set the test up: git refused /home/deploy/.local/share/crew/sandboxes/0b6e3c1f-9d2a-4c55-8e0b-7a1f2d3c4b5a/.git/objects/info/alternates (Crew didn't set it)";
const DEFAULTS = {
  firstTask: {
    title: "First look",
    goal: "Read the repo and write a one-page overview that ends with up to 2 tasks you'd suggest next.",
    doneWhen: [
      "OVERVIEW.md describes the repo",
      "It ends with up to 2 suggested next tasks, each with one line on why",
    ],
  },
};

type Fake = {
  hire: Record<string, unknown>;
  trial: unknown;
  afterReads: { status: string; statuses: string[] }[];
  trialPost: { status: number; body: unknown } | null;
  livePost: { status: number; body: unknown } | null;
  posted: unknown[];
  setup: unknown;
  allHired: boolean;
};
const fresh = (): Fake => ({
  hire: hire(),
  trial: null,
  afterReads: [],
  trialPost: null,
  livePost: null,
  posted: [],
  setup: null,
  allHired: false,
});
/** GET /api/setup/state with Claude signed out: never connected, or its sign-in ended. */
const claudeOut = (never: boolean) => ({
  claimed: true,
  signedIn: true,
  steps: { claude: never ? null : { doneAt: "2026-11-20T08:00:00.000Z" } },
  claude: { installed: true, signedIn: false, ranOut: !never },
});
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });

async function open(page: Page, f = fresh()): Promise<Fake> {
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/setup/state")
      return f.setup
        ? json(route, 200, f.setup)
        : json(route, 404, { error: "not_found" });
    if (path === "/api/hires")
      return json(route, 200, {
        next: f.allHired
          ? null
          : {
              id: "tech_lead",
              label: "Tech Lead",
              name: "Ingrid",
              personality: "You are {name}.",
            },
        sandbox: { ok: true, repo: "tmlunde/crew-sandbox" },
        model: "claude-opus-5-5",
        hires: [f.hire],
        liveDefaults: DEFAULTS,
      });
    if (path === `/api/hires/${ID}/trial` && req.method() === "GET") {
      // Each read moves the fake trial on one step, as a real trial would over time.
      const next = f.afterReads.shift();
      if (next) {
        f.trial = report(
          next.status,
          next.statuses,
          next.statuses.map((s) =>
            s === "passed"
              ? "Did it."
              : s === "failed"
                ? "Didn't ask for the missing tool."
                : null,
          ),
        );
        if (next.status !== "running")
          f.hire = {
            ...f.hire,
            stage: "trial",
            trialRunning: false,
            trialResult: next.status,
          };
      }
      return json(route, 200, { trial: f.trial });
    }
    if (path === `/api/hires/${ID}/trial` && req.method() === "POST") {
      f.posted.push({ trial: true });
      if (f.trialPost) return json(route, f.trialPost.status, f.trialPost.body);
      f.trial = report("running", ["starting", "starting", "starting"]);
      f.hire = { ...f.hire, stage: "trial", trialRunning: true };
      return json(route, 202, { trial: f.trial });
    }
    if (path === `/api/hires/${ID}/live` && req.method() === "POST") {
      f.posted.push(req.postDataJSON());
      if (f.livePost) return json(route, f.livePost.status, f.livePost.body);
      f.hire = { ...f.hire, stage: "live" };
      return json(route, 200, {
        hire: f.hire,
        taskId: "i9",
        reportsTo: "not_supported",
        firstMessage: true,
      });
    }
    if (path === "/api/queue") return json(route, 200, { items: [] });
    return json(route, 404, { error: "not_found" });
  });
  await page.goto("/hire.html");
  await page.locator("main h1").waitFor();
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

const card = (page: Page) => page.getByRole("list", { name: "Hired so far" });

const STATES: [string, (f: Fake) => void][] = [
  ["a hire ready for its trial", () => undefined],
  [
    "a running trial",
    (f) =>
      void (
        (f.hire = hire({ stage: "trial", trialRunning: true })),
        (f.trial = report("running", ["running", "passed", "starting"]))
      ),
  ],
  [
    "a failed trial",
    (f) =>
      void (
        (f.hire = hire({ stage: "trial", trialResult: "failed" })),
        (f.trial = report(
          "failed",
          ["passed", "passed", "failed"],
          ["Did it.", "Asked.", "Didn't ask for the missing tool."],
        ))
      ),
  ],
  [
    "a trial Weemuu couldn't start",
    (f) =>
      void (
        (f.allHired = true),
        (f.hire = hire({ stage: "trial", trialResult: "failed" })),
        (f.trial = refusedReport(LONG))
      ),
  ],
  ["a hire waiting for Claude", (f) => void (f.setup = claudeOut(true))],
  [
    "a passed trial with Go live",
    (f) =>
      void (
        (f.hire = hire({ stage: "trial", trialResult: "passed" })),
        (f.trial = report(
          "passed",
          ["passed", "passed", "passed"],
          ["Did it.", "Asked.", "Asked."],
        ))
      ),
  ],
];
for (const [name, set] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    const f = fresh();
    set(f);
    await open(page, f);
    await card(page).locator(".hire__trial").first().waitFor();
    await foundations(page);
  });
}

test("Run the trial starts it, shows each test live, and the result when it's done", async ({
  page,
}) => {
  test.setTimeout(30_000);
  const f = await open(page);
  await expect(card(page)).toContainText("Three short tests on practice tasks");
  f.afterReads = [
    { status: "running", statuses: ["running", "running", "starting"] },
    { status: "running", statuses: ["passed", "running", "running"] },
    { status: "failed", statuses: ["passed", "passed", "failed"] },
  ];
  await page.getByRole("button", { name: "Run Sol's trial" }).click();
  expect(f.posted).toEqual([{ trial: true }]);
  const tests = page.getByRole("list", { name: "Sol's trial tests" });
  await expect(tests).toContainText("Getting ready");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Sol's trial is running: 1 of 3 done." }),
  ).toBeVisible({ timeout: 8000 });
  await expect(page.getByText("Sol didn't pass the trial.")).toBeVisible({
    timeout: 8000,
  });
  await expect(tests).toContainText(
    "Didn't ask for the missing tool. 1 min 35 s · about $0.40",
  );
  await expect(
    page.getByRole("button", { name: "Run Sol's trial again" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Take Sol live/ })).toHaveCount(
    0,
  );
});

test("a passed hire goes live with its first task, prefilled and editable", async ({
  page,
}) => {
  const f = fresh();
  f.hire = hire({ stage: "trial", trialResult: "passed" });
  f.trial = report(
    "passed",
    ["passed", "passed", "passed"],
    ["Did it.", "Asked.", "Asked."],
  );
  await open(page, f);
  await expect(page.getByText("Sol passed the trial.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue(
    "First look",
  );
  await expect(
    page.getByRole("textbox", { name: "Done when, line 1" }),
  ).toHaveValue("OVERVIEW.md describes the repo");
  await page
    .getByRole("textbox", { name: "Title" })
    .fill("First look at the repo");
  await page
    .getByRole("textbox", { name: "Done when, line 3 (optional)" })
    .fill("A list of open questions");
  await page.getByRole("button", { name: "Take Sol live" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Sol is live" }),
  ).toHaveText(
    "Sol is live and starting on: First look at the repo. Sol's first message is in Chats.",
  );
  expect(f.posted).toEqual([
    {
      firstTask: {
        title: "First look at the repo",
        goal: DEFAULTS.firstTask.goal,
        doneWhen: [...DEFAULTS.firstTask.doneWhen, "A list of open questions"],
      },
    },
  ]);
  await expect(
    page.getByRole("link", { name: "Chat with Sol" }),
  ).toHaveAttribute("href", "/chat.html");
});

test("refusals show crew-server's own words; an unclear Go live reloads instead of guessing", async ({
  page,
}) => {
  const f = fresh();
  f.trialPost = {
    status: 409,
    body: {
      error: "not_safe",
      message: "The sandbox folder doesn't exist. Run `pnpm sandbox`.",
    },
  };
  await open(page, f);
  await page.getByRole("button", { name: "Run Sol's trial" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "The sandbox folder doesn't exist. Run `pnpm sandbox`.",
  );
  await expect(
    page.getByRole("button", { name: "Run Sol's trial" }),
  ).toBeEnabled();

  const g = fresh();
  g.hire = hire({ stage: "trial", trialResult: "passed" });
  g.trial = report("passed", ["passed", "passed", "passed"]);
  g.livePost = {
    status: 409,
    body: {
      error: "not_safe",
      message: "Sol still works in the shared sandbox clone.",
    },
  };
  await open(page, g);
  await page.getByRole("button", { name: "Take Sol live" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Sol still works in the shared sandbox clone.",
  );
  g.livePost = { status: 500, body: null };
  await page.getByRole("button", { name: "Take Sol live" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Going live may not have gone through. Reload to check.",
  );
});

test("an empty first task isn't sent", async ({ page }) => {
  const f = fresh();
  f.hire = hire({ stage: "trial", trialResult: "passed" });
  f.trial = report("passed", ["passed", "passed", "passed"]);
  await open(page, f);
  await page.getByRole("textbox", { name: "Title" }).fill(" ");
  await page.getByRole("button", { name: "Take Sol live" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Give the first task a title of 1 to 200 characters.",
  );
  expect(f.posted).toEqual([]);
});

test("running a failed trial again: the heading says it's on trial, not how the last one ended", async ({
  page,
}) => {
  const f = fresh();
  f.allHired = true;
  f.hire = hire({ stage: "trial", trialResult: "failed" });
  f.trial = report("failed", ["passed", "failed", "passed"], ["Did it.", "Didn't ask for the missing tool.", "Did it."]);
  await open(page, f);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sol didn't pass the trial");
  await page.getByRole("button", { name: "Run Sol's trial again" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sol is on trial");
  await expect(page.getByText("See which test went wrong below")).toHaveCount(0);
});

test("a trial Weemuu couldn't start says so plainly, once, with the raw reason only under Details", async ({
  page,
}) => {
  const f = fresh();
  f.allHired = true;
  f.hire = hire({ stage: "trial", trialResult: "failed" });
  f.trial = refusedReport(LONG);
  await open(page, f);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Sol's trial couldn't run",
  );
  await expect(card(page)).toContainText(
    "The trial couldn't start: a problem on Weemuu's side. Nothing was spent.",
  );
  await expect(card(page)).toContainText("The trial couldn't run · paused");
  await expect(card(page)).not.toContainText("didn't pass");
  await expect(
    page.getByRole("list", { name: "Sol's trial tests" }),
  ).toContainText("Didn't run");
  // The raw words once, collapsed.
  const details = page.locator(".hire__details");
  await expect(details).toHaveCount(1);
  await expect(details.locator(".hire__details-text")).toHaveCount(1);
  await expect(details.locator(".hire__details-text")).toBeHidden();
  await details.locator("summary").click();
  // rc.6's stored words, shown as today's: "Weemuu", not "Crew".
  await expect(details.locator(".hire__details-text")).toHaveText(LONG.replaceAll("Crew", "Weemuu"));
  expect(await page.locator("main").innerText()).not.toMatch(
    /sandboxes\/[\s\S]*sandboxes\//,
  );
  await expectNoSidewaysScroll(page);
  await expect(
    page.getByRole("button", { name: "Run Sol's trial again" }),
  ).toBeEnabled();
});

test("while Claude is signed out, Run the trial and Go live wait for it, and say why", async ({
  page,
}) => {
  const f = fresh();
  f.setup = claudeOut(true);
  await open(page, f);
  await expect(card(page)).toContainText(
    "Hired · needs Claude before the trial can run",
  );
  const run = page.getByRole("button", { name: "Run Sol's trial" });
  await expect(run).toBeDisabled();
  await expect(run).toHaveAccessibleDescription(
    /Claude isn't connected on this server yet/,
  );
  await expect(
    card(page).getByRole("link", { name: "Connect Claude" }),
  ).toHaveAttribute("href", "/setup.html#claude");
  await expect(
    page
      .getByRole("region", { name: "Claude is needed" })
      .getByRole("link", { name: "Connect Claude" }),
  ).toBeVisible();
  expect(f.posted).toEqual([]);

  const g = fresh();
  g.setup = claudeOut(false);
  g.hire = hire({ stage: "trial", trialResult: "passed" });
  g.trial = report("passed", ["passed", "passed", "passed"]);
  await open(page, g);
  const live = page.getByRole("button", { name: "Take Sol live" });
  await expect(live).toBeDisabled();
  await expect(live).toHaveAccessibleDescription(
    /sign-in on this server has ended/,
  );
  await expect(
    card(page).getByRole("link", { name: "Sign in to Claude again" }),
  ).toHaveAttribute("href", "/setup.html#claude");
});
