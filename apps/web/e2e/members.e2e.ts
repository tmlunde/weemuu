// Members (part 8b, direction B) at phone, touch and desktop sizes: the invite panel (Join as,
// Expires after, Make an invite link, or send to an email), members with how they sign in and
// their role, Remove with its confirm, open invites with Copy link and Cancel; an admin can't touch
// the owner; a member's nav has no Setup, no Members and no Needs you. crew-server is faked in the
// browser. With MEMBER_SHOTS=<folder>, screenshots.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

type Role = "owner" | "admin" | "member";
const OWNER = { id: "00000000-0000-4000-8000-000000000001", name: "Ada Owner", email: "ada@photon.example", role: "owner", methods: ["google", "passkey"], createdAt: "2026-11-01T10:00:00Z", lastSeenAt: "2026-12-01T09:00:00Z", linked: true };
const MARTE = { id: "00000000-0000-4000-8000-000000000002", name: "Marte Solheim", email: "marte@photon.example", role: "admin", methods: ["google"], createdAt: "2026-11-20T10:00:00Z", lastSeenAt: new Date().toISOString(), linked: true };
const JONAS = { id: "00000000-0000-4000-8000-000000000003", name: "Jonas Berg", email: "jonas.berg@gmail.com", role: "member", methods: ["passkey"], createdAt: "2026-11-20T10:00:00Z", lastSeenAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), linked: true };
const KARI = { id: "abcdefghijklmnopqrstuv", role: "member", email: "kari@photon.example", createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 86_400_000 - 60_000).toISOString(), by: "Ada Owner" };

type Fake = { members: Record<string, unknown>[]; invites: Record<string, unknown>[]; calls: [string, unknown][] };
const fresh = (): Fake => ({ members: [OWNER, MARTE, JONAS].map((m) => ({ ...m })), invites: [{ ...KARI }], calls: [] });

async function open(page: Page, as: Role = "owner", f: Fake = fresh(), path = "/members.html"): Promise<Fake> {
  const me = as === "owner" ? OWNER.id : as === "admin" ? MARTE.id : JONAS.id;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (s: number, body: unknown) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/api/shell") return json(200, { brands: [], projects: [], team: [], waiting: as === "owner" ? 1 : 0, lessonWaits: false, me: { role: as } });
    if (p === "/api/session") return json(200, { signedIn: true, expiresAt: "2026-12-08T00:00:00.000Z", role: as, name: as === "member" ? "Jonas Berg" : "Ada Owner" });
    if (p === "/api/members" && req.method() === "GET") {
      if (as === "member") return json(403, { error: "owner_only" });
      return json(200, { members: f.members.map((m) => ({ ...m, you: m.id === me })), invites: f.invites, accountOn: true, team: "Photon" });
    }
    if (p === "/api/members/invites" && req.method() === "POST") {
      const body = req.postDataJSON() as { role: string; days: number; email?: string };
      f.calls.push(["invite", body]);
      const invite = { id: "zyxwvutsrqponmlkjihgfe", role: body.role, email: body.email ?? null, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + body.days * 86_400_000).toISOString(), by: "Ada Owner" };
      f.invites.unshift(invite);
      return json(201, { invite, link: "https://weemuu.com/i/eyJ2IjoxfQ.c2ln", mailed: body.email ? true : null });
    }
    const inv = /^\/api\/members\/invites\/([A-Za-z0-9_-]+)(\/link)?$/.exec(p);
    if (inv && inv[2]) return json(200, { link: `https://weemuu.com/i/${inv[1]}.sig` });
    if (inv && req.method() === "DELETE") {
      f.calls.push(["cancel", inv[1]]);
      f.invites = f.invites.filter((i) => i.id !== inv[1]);
      return json(200, { cancelled: true });
    }
    const mem = /^\/api\/members\/([0-9a-f-]{36})$/.exec(p);
    if (mem && req.method() === "PATCH") {
      const body = req.postDataJSON() as { role: string };
      f.calls.push(["role", [mem[1], body.role]]);
      f.members = f.members.map((m) => (m.id === mem[1] ? { ...m, role: body.role } : m));
      return json(200, {});
    }
    if (mem && req.method() === "DELETE") {
      f.calls.push(["remove", mem[1]]);
      f.members = f.members.filter((m) => m.id !== mem[1]);
      return json(200, { sessionsEnded: 1 });
    }
    if (p === "/api/home") return json(200, { needs: [], team: [{ id: "a1", name: "Duuni", role: "tech_lead", status: "asleep" }], projects: [], setup: null, readiness: null });
    if (p === "/api/health") return json(200, { status: "ok", service: "crew-server", instance: "x" });
    return json(404, { error: "not_found" });
  });
  await page.goto(path);
  await page.locator("main h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return f;
}

const isPhone = (page: Page) => page.viewportSize()!.width < 760;
async function side(page: Page) {
  if (isPhone(page)) {
    test.skip(true, "a phone has the bottom bar, not the sidebar (docs/plans/simple-nav.md)");
  }
  const nav = page.getByRole("navigation", { name: "Weemuu" });
  await expect(nav).toBeVisible();
  return nav;
}
const shot = async (page: Page, name: string) => {
  const dir = process.env.MEMBER_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/members-${page.viewportSize()!.width}-${name}.png`, fullPage: true });
};
const rows = (page: Page) => page.getByRole("list", { name: /^Members · / }).getByRole("listitem");

test("the page passes the Foundations rules, with a link made and a remove open", async ({ page }) => {
  await open(page);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Make an invite link" }).click();
  await page.getByRole("button", { name: "Remove Jonas Berg" }).click();
  await expectNoAxeViolations(page);
  await expectNoSidewaysScroll(page);
});

test("the page as the design: the panel, members with how they sign in, the open invite", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Members");
  await expect(page.getByText("People who can sign in to Photon. Only people you invite can join.")).toBeVisible();
  const panel = page.getByRole("region", { name: "Invite people to Photon" });
  await expect(panel.getByRole("combobox", { name: "Join as" })).toHaveValue("member");
  await expect(panel.getByRole("combobox", { name: "Expires after" })).toHaveValue("7");
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).first()).toContainText("Ada Owner (you)");
  await expect(rows(page).first()).toContainText("Google + passkey");
  await expect(rows(page).first()).toContainText("Owner");
  await expect(rows(page).nth(1)).toContainText("Google · today");
  await expect(rows(page).nth(2)).toContainText("Passkey · 2 days ago");
  await expect(page.getByRole("combobox", { name: "Jonas Berg's role" })).toHaveValue("member");
  const invited = page.getByRole("list", { name: "Invited" }).getByRole("listitem");
  await expect(invited).toContainText("kari@photon.example");
  await expect(invited).toContainText("Member · sent today · expires in 7 days");
  await shot(page, "owner");
});

test("Make an invite link as an Admin for 30 days, and send one to an email", async ({ page }) => {
  const f = await open(page);
  await page.getByRole("combobox", { name: "Join as" }).selectOption("admin");
  await page.getByRole("combobox", { name: "Expires after" }).selectOption("30");
  await page.getByRole("button", { name: "Make an invite link" }).click();
  await expect(page.getByRole("textbox", { name: "Invite link" })).toHaveValue("https://weemuu.com/i/eyJ2IjoxfQ.c2ln");
  expect(f.calls[0]).toEqual(["invite", { role: "admin", days: 30 }]);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("alert")).toHaveText("Write the email address first.");
  await page.getByRole("textbox", { name: "Or send it to an email" }).fill("ola@photon.example");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Sent to ola@photon.example. It works once.")).toBeVisible();
  expect(f.calls[1]).toEqual(["invite", { role: "member", days: 7, email: "ola@photon.example" }]);
  await shot(page, "link-made");
});

test("change a role; Remove asks first and signs them out; Cancel an invite", async ({ page }) => {
  const f = await open(page);
  await page.getByRole("combobox", { name: "Jonas Berg's role" }).selectOption("admin");
  await expect.poll(() => f.calls[0]).toEqual(["role", [JONAS.id, "admin"]]);
  await page.getByRole("button", { name: "Remove Jonas Berg" }).click();
  const confirm = page.getByRole("group", { name: "Remove Jonas Berg?" });
  await expect(confirm).toContainText("They are signed out at once");
  await confirm.getByRole("button", { name: "Remove Jonas Berg" }).click();
  await expect(rows(page)).toHaveCount(2);
  expect(f.calls.at(-1)).toEqual(["remove", JONAS.id]);
  await page.getByRole("button", { name: "Cancel the invite for kari@photon.example" }).click();
  await expect(page.getByRole("list", { name: "Invited" })).toHaveCount(0);
  expect(f.calls.at(-1)).toEqual(["cancel", KARI.id]);
});

test("an admin manages members but not the owner; their nav's Setup holds Members only", async ({ page }) => {
  await open(page, "admin");
  await expect(page.getByRole("combobox", { name: "Ada Owner's role" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Ada Owner" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Marte Solheim" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove Jonas Berg" })).toBeVisible();
  const nav = await side(page);
  await expect(nav.getByRole("link", { name: "Members" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Connections" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: /^Needs you/ })).toHaveCount(0);
});

test("a member's nav has no Setup, no Members and no Needs you; Members itself says it isn't theirs", async ({ page }) => {
  await open(page, "member");
  await expect(page.getByRole("alert")).toHaveText("Only the owner and admins see the members.");
  const nav = await side(page);
  await expect(nav.getByRole("link", { name: /^Team/ })).toBeVisible();
  // Work is everyone's; only the owner's carries the count (Your turn).
  await expect(nav.getByRole("link", { name: "Work", exact: true })).toBeVisible();
  for (const name of ["Members", "Connections", "Servers", "Tools", "Lessons", /^Needs you/]) await expect(nav.getByRole("link", { name })).toHaveCount(0);
  await expect(nav.getByRole("button", { name: "Setup" })).toHaveCount(0);
});

test("a new member's Home: the welcome once, no New project, no Needs you; Got it puts it away", async ({ page }) => {
  await open(page, "member", fresh(), "/?welcome=1");
  const welcome = page.getByRole("region", { name: "Welcome" });
  await expect(welcome).toContainText("Welcome to the team, Jonas.");
  await expect(welcome).toContainText("You're on it as a Member.");
  await expect(welcome.getByRole("link", { name: "Say hi in Chat" })).toHaveAttribute("href", "/chat.html");
  await expect(page.getByRole("link", { name: "New project" })).toHaveCount(0);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await welcome.getByRole("button", { name: "Got it" }).click();
  await expect(welcome).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("");
});
