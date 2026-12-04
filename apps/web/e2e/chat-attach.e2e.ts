// Attachments in every chat (docs/plans/attachments.md; ): the paperclip, a pasted screenshot, chips that
// upload while you write, a message of files only, and the pictures in the thread.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { chatPaneBody, chatThreadBody, shellBody, type FakeMessage, type FakeThread } from "./shell-fixtures.ts";

const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const DUUNI = { id: "22222222-2222-4222-8222-222222222222", name: "Duuni", role: "Tech Lead", face: null };
const C = "00000000-0000-4000-8000-0000000000a1";
// A 2 × 2 png, a real one, so the picture draws.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==", "base64");

async function serve(page: Page) {
  const fake = { uploads: [] as { name: string; type: string; size: number }[], posts: [] as unknown[], messages: [{ id: "m0", author: "agent", agent: DUUNI, text: "What do you see?", at: at(5) }] as (FakeMessage & { attachments?: unknown })[] };
  const row = (): FakeThread => ({ id: C, title: "The map looks off", members: [DUUNI], task: null, project: null, at: at(1) });
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/shell") return json(route, 200, shellBody({ team: [{ ...DUUNI, status: "asleep" }] }));
    if (path === "/api/setup/state") return json(route, 200, { claimed: true, signedIn: true, next: null, claude: { installed: true, signedIn: true } });
    if (path === "/api/chats" && req.method() === "POST") {
      fake.posts.push({ create: req.postDataJSON() });
      return json(route, 201, { thread: (chatPaneBody({ threads: [row()], agents: [DUUNI], projects: [], tasks: [] }) as { threads: unknown[] }).threads[0], message: null });
    }
    if (path === "/api/chats") return json(route, 200, chatPaneBody({ threads: [row()], agents: [DUUNI], projects: [], tasks: [] }));
    if (path === `/api/chats/${C}/live`) return route.fulfill({ status: 200, contentType: "text/event-stream", body: `retry: 500\ndata: ${JSON.stringify({ live: null })}\n\n` });
    if (path === `/api/chats/${C}/files` && req.method() === "POST") {
      const name = decodeURIComponent(req.headers()["x-file-name"] ?? "");
      const size = req.postDataBuffer()?.length ?? 0;
      fake.uploads.push({ name, type: req.headers()["content-type"] ?? "", size });
      return json(route, 201, { file: { id: `f000000${fake.uploads.length}-0000-4000-8000-000000000000`, name, type: req.headers()["content-type"], size, show: name.endsWith(".pdf") ? "pdf" : "image" } });
    }
    if (path.startsWith(`/api/chats/${C}/files/`)) return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
    if (path === `/api/chats/${C}/messages`) {
      const body = req.postDataJSON() as { text: string; files?: string[] };
      fake.posts.push(body);
      const attachments = (body.files ?? []).map((id, i) => ({ id, name: fake.uploads[i]!.name, type: fake.uploads[i]!.type, size: fake.uploads[i]!.size, show: fake.uploads[i]!.name.endsWith(".pdf") ? "pdf" : "image" }));
      const m = { id: `m${fake.messages.length}`, author: "owner" as const, agent: null, text: body.text, at: at(0), attachments };
      fake.messages.push(m);
      return json(route, 202, { message: { ...m, kind: "text", stop: null, tools: null, ask: null } });
    }
    if (path === `/api/chats/${C}`) return json(route, 200, chatThreadBody({ ...row(), agentMode: "manual" }, fake.messages));
    return json(route, 404, { error: "not_found" });
  });
  return fake;
}

async function pastePicture(page: Page): Promise<void> {
  await page.locator("#draft").evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG.toString("base64"));
}

test("a pasted screenshot and a picked PDF: chips that upload, then one message of files, the picture in the thread", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${C}`);
  await pastePicture(page);
  const chips = page.getByRole("list", { name: "Files to send" }).getByRole("listitem");
  await expect(chips).toHaveCount(1);
  await expect(chips.first()).toContainText(/^Pasted \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png/);
  await expect(chips.first()).toHaveAttribute("data-state", "ready");
  await page.locator('input[type="file"]').setInputFiles({ name: "brief.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7\n") });
  await expect(chips).toHaveCount(2);
  await expect(chips.nth(1)).toHaveAttribute("data-state", "ready");
  expect(fake.uploads.map((u) => [u.name.replace(/\d/g, "0"), u.type])).toEqual([["Pasted 0000-00-00 00.00.00.png", "image/png"], ["brief.pdf", "application/pdf"]]);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-attach-chips.png`), fullPage: true });
  // A file the Weemuu can't read is refused in words, never uploaded.
  await page.locator('input[type="file"]').setInputFiles({ name: "setup.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
  await expect(page.getByRole("alert")).toContainText("setup.exe isn't a file a Weemuu can read");
  // Files alone are a message.
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => fake.posts).toEqual([{ text: "", files: ["f0000001-0000-4000-8000-000000000000", "f0000002-0000-4000-8000-000000000000"] }]);
  await expect(page.getByRole("list", { name: "Files to send" })).toBeHidden();
  const pic = page.getByRole("list", { name: "A picture" }).getByRole("img");
  await expect(pic).toBeVisible();
  await expect(pic).toHaveJSProperty("naturalWidth", 2);
  await expect(page.getByRole("link", { name: /brief\.pdf/ })).toHaveAttribute("download", "brief.pdf");
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-attach-sent.png`), fullPage: true });
});

// The policy crew-server sends with every page (SECURITY_HEADERS in its app.ts), read from
// its source: the preview server here sends none, and a chip's picture is a blob: URL.
const CSP = /"content-security-policy":\s*"([^"]+)"/.exec(readFileSync(join(import.meta.dirname, "..", "..", "crew-server", "src", "app.ts"), "utf8"))![1]!;

test("a pasted screenshot's chip shows its picture under the server's real security policy", async ({ page }) => {
  await serve(page);
  await page.route("**/chat.html*", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": CSP } });
  });
  const blocked: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
  });
  await page.goto(`/chat.html?thread=${C}`);
  await pastePicture(page);
  const thumb = page.getByRole("list", { name: "Files to send" }).locator("img.attach__thumb");
  await expect(thumb).toHaveAttribute("src", /^blob:/);
  await expect(thumb).toHaveJSProperty("complete", true);
  await expect(thumb).toHaveJSProperty("naturalWidth", 2);
  expect(blocked).toEqual([]);
});

test("× takes a file off before it is sent", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${C}`);
  await pastePicture(page);
  await page.getByRole("button", { name: /^Remove Pasted/ }).click();
  await expect(page.getByRole("list", { name: "Files to send" })).toBeHidden();
  await page.locator("#draft").fill("Never mind");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => fake.posts).toEqual([{ text: "Never mind" }]);
});

test("passes the Foundations rules, with files waiting and sent", async ({ page }) => {
  const fake = await serve(page);
  fake.messages.push({ id: "m9", author: "owner", agent: null, text: "This one", at: at(1), attachments: [{ id: "f9000000-0000-4000-8000-000000000000", name: "map.png", type: "image/png", size: 70, show: "image" }, { id: "f9100000-0000-4000-8000-000000000000", name: "notes.pdf", type: "application/pdf", size: 9000, show: "pdf" }] });
  await page.goto(`/chat.html?thread=${C}`);
  await pastePicture(page);
  await expect(page.getByRole("list", { name: "Files to send" }).getByRole("listitem")).toHaveAttribute("data-state", "ready");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

test("a new conversation that starts with a pasted picture: made, then the file, then the words with it", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?new=1&agent=${DUUNI.id}`);
  await pastePicture(page);
  const chips = page.getByRole("list", { name: "Files to send" }).getByRole("listitem");
  await expect(chips).toHaveCount(1);
  // Nothing goes up before the conversation exists.
  expect(fake.uploads).toEqual([]);
  await page.locator("#draft").fill("Why is the map grey here?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => fake.posts).toEqual([{ create: { members: [DUUNI.id], projectId: null, task: null } }, { text: "Why is the map grey here?", files: ["f0000001-0000-4000-8000-000000000000"] }]);
  await expect(page.getByRole("list", { name: "A picture" })).toBeVisible();
});

test("the page stays put when something scrolls it: the composer never floats half way up", async ({ page }) => {
  await serve(page);
  await page.goto(`/chat.html?thread=${C}`);
  await page.locator("#draft").waitFor();
  // As a closing keyboard or a scrollIntoView can: the page itself scrolled.
  await page.evaluate(() => {
    document.documentElement.style.height = "3000px";
    document.body.style.minHeight = "3000px";
    window.scrollTo(0, 600);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
