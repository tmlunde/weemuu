// Screenshots of every onboarding screen and state, at 390 (phone) and 1280 (desktop), to compare
// with the design canvas by eye. Skipped unless SHOTS_DIR names a folder:
//   SHOTS_DIR=/tmp/onb pnpm --filter @workforce/web exec playwright test e2e/onboarding-shots.e2e.ts --project=phone --project=desktop
import { test, type Page } from "@playwright/test";
import { at, CODE, fresh, ghApp, mapped, open, serverConn, type Fake } from "./onboarding-fixtures.ts";

const dir = process.env.SHOTS_DIR;
test.skip(!dir, "SHOTS_DIR not set");

async function shot(page: Page, name: string, isMobile: boolean): Promise<void> {
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${dir}/${name}-${isMobile ? "390" : "1280"}.png`, fullPage: true, animations: "disabled" });
}

async function go(page: Page, hash: string, f: Fake, isMobile: boolean): Promise<Fake> {
  if (!isMobile) await page.setViewportSize({ width: 1280, height: 800 });
  return open(page, hash, f);
}

test("onboarding, every screen", async ({ page, isMobile }) => {
  test.setTimeout(180_000);
  const m = isMobile;

  await go(page, `#code=${CODE}`, fresh(), m);
  await shot(page, "01-create", m);
  await page.getByLabel("Your name").fill("Kari Nordmann");
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create your Weemuu" }).click();
  await shot(page, "01b-create-error", m);

  await go(page, "#code=MUU-AAAA-BBBB", fresh(), m);
  await shot(page, "02-create-used-link", m);

  await go(page, "#name", at("name"), m);
  await shot(page, "03-name-empty", m);
  await page.getByLabel("Name", { exact: true }).fill("Unheard");
  await shot(page, "03b-name-filled", m);

  await go(page, "#hello", at("you"), m);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir}/04-hello-${m ? "390" : "1280"}.png` });

  await go(page, "#you", at("you"), m);
  await page.getByLabel("What you do").fill("Founder");
  await shot(page, "05-you", m);

  await go(page, "#claude", at("claude"), m);
  await shot(page, "06-claude-signed-out", m);
  await page.getByRole("button", { name: /Sign in with Claude/ }).click();
  await page.getByLabel("The code Claude showed you").fill("wrong-code");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Claude didn't accept that code").waitFor();
  await shot(page, "07-claude-failed-sign-in", m);
  await page.getByLabel("The code Claude showed you").fill("good-code");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Duuni is joining").waitFor();
  await shot(page, "08-claude-duuni-joining", m);
  await page.getByText("joined as your Tech Lead").waitFor();
  await page.getByRole("button", { name: "Heavy" }).click();
  await shot(page, "08b-claude-signed-in-heavy", m);

  const failing = at("claude");
  failing.claude.signedIn = true;
  failing.lead = null;
  failing.leadFail = { status: 409, error: "no_sandbox", message: "Weemuu needs its practice repo first: run pnpm sandbox." };
  await go(page, "#claude", failing, m);
  await page.getByText("Duuni couldn't join yet").waitFor();
  await shot(page, "09-claude-duuni-failed", m);

  await go(page, "#github", at("github"), m);
  await shot(page, "10-github-not-connected", m);
  const gh = at("github");
  gh.github = ghApp();
  await go(page, "#github", gh, m);
  await shot(page, "11-github-connected", m);

  await go(page, "#servers", at("servers"), m);
  await shot(page, "12-servers-empty", m);
  const sv = at("servers");
  sv.github = ghApp();
  sv.servers = [serverConn("s1", "eu-b-photon01"), serverConn("s2", "eu-a-earnest02")];
  sv.keyAdded = { s2: false };
  await go(page, "#servers", sv, m);
  await page.getByLabel("Server", { exact: true }).fill("deploy@eu-a-earnest03");
  await page.getByRole("button", { name: "Add" }).click();
  await shot(page, "13-servers-hosts-key", m);
  await page.getByRole("button", { name: /Scan 3 servers/ }).click();
  await page.getByText(/Read 2 of 3|Scanning/).first().waitFor();
  await page.waitForTimeout(2500);
  await shot(page, "14-servers-scanned", m);

  await go(page, "#telegram", at("telegram"), m);
  await shot(page, "15-telegram-start", m);
  await page.getByLabel("The bot's token").fill("123456:ABC-DEF");
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByRole("link", { name: /Open in Telegram/ }).waitFor();
  await shot(page, "16-telegram-pair", m);
  const tg = at("telegram");
  tg.telegram = { connected: true, bot: "weemuu_unheard_bot", paired: { name: "Kari" }, pairLink: null, pairExpires: null };
  await go(page, "#telegram", tg, m);
  await shot(page, "17-telegram-paired", m);

  await go(page, "#land", mapped(), m);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${dir}/18-land-writing-${m ? "390" : "1280"}.png`, fullPage: true });
  await page.getByText("Couldn't place").waitFor();
  await shot(page, "19-land-board", m);
  await page.getByRole("button", { name: "Move oldbox" }).click();
  await shot(page, "20-land-picked-move-here", m);
  await page.getByRole("group", { name: "Photon insight" }).getByRole("button", { name: "Move here" }).click();
  await shot(page, "21-land-moved-undo", m);
  if (!m) {
    // Mid-drag: the target under the pointer rings.
    const chip = page.getByRole("button", { name: "Move photon-camera" });
    const target = page.getByRole("button", { name: /New project · drop a repo here/ }).first();
    await chip.hover();
    await page.mouse.down();
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 8 });
    await page.mouse.move(box.x + 24, box.y + box.height / 2, { steps: 2 });
    await shot(page, "22-land-dragging", m);
    await page.mouse.up();
    await shot(page, "23-land-new-project", m);
  } else {
    await page.getByRole("button", { name: "Move photon-camera" }).click();
    await page.getByRole("button", { name: /New Photon project with photon-camera/ }).click();
    await shot(page, "23-land-new-project", m);
  }
  await page.getByRole("button", { name: /Create \d+ projects/ }).click();
  await page.getByText(/Created \d+ projects/).waitFor();
  await shot(page, "24-land-created", m);

  const empty = at("telegram");
  empty.steps.telegram = { doneAt: new Date().toISOString() };
  await go(page, "#land", empty, m);
  await shot(page, "25-land-empty", m);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await go(page, "#land", mapped(), m);
  await shot(page, "26-land-reduced-motion", m);
  await go(page, "#you", at("you"), m);
  await shot(page, "27-you-reduced-motion", m);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const done = mapped();
  await go(page, "", done, m);
  await shot(page, "28-setup-hub", m);
});
