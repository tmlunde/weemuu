// Chat (part 5) at phone, touch and desktop sizes: the one page for
// every thread. The pane's sections (Needs you, Pinned, Recent) and filters, a row opening its
// thread in place, tool calls folded, an ask card opening the Weemuu↔Weemuu thread read-only,
// the stop line, sending and the reply coming in, a new conversation about a task, the mode pill,
// ⌘K, folding the pane to the rail ([ and ⌘\), the phone's switcher sheet, a project's
// Conversations, and the old pages' redirect. crew-server is faked (shell-fixtures.ts).
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { allowItem, chatPaneBody, chatThreadBody, shellBody, type FakeMessage, type FakeThread } from "./shell-fixtures.ts";

const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const OLLI = { id: "11111111-1111-4111-8111-111111111111", name: "Olli", role: "Ops", face: { colour: "#A0522D", ears: "tuft" } };
const DUUNI = { id: "22222222-2222-4222-8222-222222222222", name: "Duuni", role: "Tech Lead", face: { colour: "#2E4FA3", ears: "nub" } };
const P = { id: "33333333-3333-4333-8333-333333333333", name: "Photon Scan" };
const T1 = "00000000-0000-4000-8000-000000000001";
const T2 = "00000000-0000-4000-8000-000000000002";
const T3 = "00000000-0000-4000-8000-000000000003";
const PEER = "00000000-0000-4000-8000-000000000004";
const DONE = "00000000-0000-4000-8000-000000000005";
const NEW = "00000000-0000-4000-8000-000000000009";

const threads = (): FakeThread[] => [
  { id: T1, title: "502 on map.photon.example", members: [OLLI], project: P, task: "PHO-41", needsYou: "Wants to change photon02 · Allow?", last: { who: "Olli", text: "I need your yes once.", at: at(4) }, at: at(4) },
  { id: PEER, title: "Was PG_POOL_SIZE renamed?", members: [OLLI, DUUNI], project: P, task: "PHO-41", peer: { from: OLLI, to: DUUNI }, last: { who: "Duuni", text: "Yes, in PR #212.", at: at(7) }, at: at(7) },
  { id: T2, title: "<img src=x onerror=alert(1)> Ops, day to day", members: [OLLI], pinned: true, last: { who: "You", text: "Remind me Friday", at: at(60 * 24) }, at: at(60 * 24) },
  { id: T3, title: "Analyzer into the compose stack", members: [DUUNI], project: P, last: { who: "Duuni", text: "The plan is ready.", at: at(60 * 30) }, at: at(60 * 30) },
  { id: DONE, title: "Tuesday test run", members: [DUUNI], project: P, task: "PHO-12", closed: true, last: { who: "Duuni", text: "All passed.", at: at(60 * 90) }, at: at(60 * 90) },
];

type Fake = { posts: { path: string; body: unknown }[]; patches: unknown[]; replyAfter: number; gets: number; messages: Record<string, FakeMessage[]>; stop: boolean; live?: () => unknown; failed?: boolean; turns?: number };

const T1_MESSAGES = (): FakeMessage[] => [
  { id: "m1", author: "owner", text: "map.photon.example gives 502 since this morning. Can you look?", at: at(10) },
  { id: "m2", author: "agent", agent: OLLI, text: "Found it. `catalog-api` stops at start with **KeyError**.", at: at(9), tools: { calls: 5, seconds: 41, what: "Looked at photon02", items: [
    { t: "say", text: "Let me look at the service." },
    { t: "step", id: "a", tool: "ssh", arg: "photon02, systemctl status catalog-api", result: "exit 3 · 12 lines", ok: true },
    { t: "step", id: "b", tool: "Read", arg: "deploy/compose.yml", result: "54 lines", ok: true },
    { t: "step", id: "c", tool: "Read", arg: "src/site_data/config.py", result: "88 lines", ok: true },
    { t: "step", id: "d", tool: "Bash", arg: "git log -S PG_POOL_SIZE", result: "No such command", ok: false },
  ] } },
  { id: "m3", author: "agent", agent: OLLI, kind: "ask", text: "Was PG_POOL_SIZE renamed in the last deploy?", at: at(8), ask: { chatId: PEER, from: { ...OLLI }, to: { ...DUUNI }, status: "answered", messages: 2 } },
];

async function serve(page: Page, o: { stop?: boolean } = {}): Promise<Fake> {
  const fake: Fake = { posts: [], patches: [], replyAfter: 1, gets: 0, stop: !!o.stop, messages: { [T1]: T1_MESSAGES(), [T2]: [], [T3]: [], [PEER]: [{ id: "p1", author: "agent", agent: OLLI, text: "Was PG_POOL_SIZE renamed?", at: at(8) }, { id: "p2", author: "agent", agent: DUUNI, text: "Yes, in PR #212.", at: at(7) }], [DONE]: [], [NEW]: [] } };
  const pane = () => chatPaneBody({ threads: threads(), agents: [DUUNI, OLLI], projects: [{ ...P, leadId: DUUNI.id }], tasks: [{ ref: "PHO-41", projectId: P.id, threads: 2 }, { ref: "PHO-12", projectId: P.id, threads: 1, done: true }], leadId: DUUNI.id });
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    if (path === "/api/shell") return json(route, 200, shellBody({ projects: { brands: [{ id: "b1", name: "Photon", projects: [P] }] }, team: [{ ...DUUNI, status: "asleep" }, { ...OLLI, status: "working" }], waiting: 2 }));
    if (path === "/api/setup/state") return json(route, 200, { claimed: true, signedIn: true, next: null, claude: { installed: true, signedIn: true } });
    if (path === "/api/chats" && method === "POST") {
      fake.posts.push({ path, body: req.postDataJSON() });
      const b = req.postDataJSON() as { text?: string };
      fake.messages[NEW] = [{ id: "n1", author: "owner", text: b.text ?? "", at: at(0) }];
      return json(route, 201, { thread: chatThreadBody({ id: NEW, title: "Deploys fail loudly", members: [DUUNI, OLLI], project: P, task: "PHO-41" }, []).thread, message: fake.messages[NEW]![0] });
    }
    if (path === "/api/chats") return json(route, 200, pane());
    const m = /^\/api\/chats\/([^/]+)(\/messages|\/live)?$/.exec(path);
    if (m) {
      const id = m[1]!;
      if (m[2] === "/live") {
        const live = fake.live?.() ?? null;
        // The page holds a stream; one event and a quick retry stands in for it.
        if ((req.headers().accept ?? "").includes("text/event-stream")) return route.fulfill({ status: 200, contentType: "text/event-stream", body: `retry: 200\ndata: ${JSON.stringify({ live })}\n\n` });
        return json(route, 200, { live });
      }
      const row = threads().find((t) => t.id === id) ?? { id: NEW, title: "Deploys fail loudly", members: [DUUNI, OLLI], project: P, task: "PHO-41" };
      if (m[2] === "/messages") {
        const b = req.postDataJSON() as { text: string };
        fake.posts.push({ path, body: b });
        const msg: FakeMessage = { id: `o${fake.posts.length}`, author: "owner", text: b.text, at: at(0) };
        fake.messages[id] = [...(fake.messages[id] ?? []), msg];
        fake.replyAfter = fake.turns ?? 2;
        return json(route, 202, { message: { kind: "text", stop: null, tools: null, ask: null, agent: null, ...msg } });
      }
      if (method === "PATCH") {
        fake.patches.push(req.postDataJSON());
        return json(route, 200, { thread: chatThreadBody(row, []).thread });
      }
      fake.gets++;
      let replying = null;
      if (fake.replyAfter > 1) {
        fake.replyAfter--;
        replying = { id: row.members[0]!.id, name: row.members[0]!.name };
      } else if (fake.replyAfter === 1 && fake.messages[id]!.at(-1)?.author === "owner") {
        fake.messages[id]!.push(fake.failed ? { id: "f1", author: "weemuu", kind: "stop", stop: "failed", text: "No answer came this time. Send your message again.", at: at(0) } : fake.stop ? { id: "s1", author: "weemuu", kind: "stop", stop: "usage_limit", text: "Claude's usage limit is reached, so no Weemuu can answer until it resets. Send your message again then.", at: at(0) } : { id: "r1", author: "agent", agent: row.members[0]!, text: "<script>alert(1)</script> On it.", at: at(0) });
      }
      return json(route, 200, chatThreadBody({ ...row, agentMode: "manual", parent: id === PEER ? { id: T1, title: "502 on map.photon.example" } : null }, fake.messages[id] ?? [], { replying, items: id === T1 ? [allowItem({ id: "i1", agent: OLLI, server: "photon02", task: "PHO-41", chatId: T1, commands: ["systemctl restart map-api"], createdAt: at(3) })] : [], siblings: id === T1 ? [threads()[1]!] : [] }));
    }
    return json(route, 404, { error: "not_found" });
  });
  return fake;
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 760;

test("opens a thread: the pane's sections, the context chip, tool calls folded, the ask card and the Allow card", async ({ page }) => {
  await serve(page);
  await page.goto(`/chat.html?thread=${T1}`);
  await expect(page.locator(".chat-head__title, .chat-head__switch").filter({ visible: true })).toContainText("502 on map.photon.example");
  // The steps fold to one line like Claude Code's, and open to each call with its result.
  const trail = page.locator(".run-trail");
  await expect(trail.locator(".run-trail__line")).toHaveText("Looked at photon02 · 5 tool calls · 41 s");
  await trail.locator(".run-trail__line").click();
  await expect(trail.locator(".run-step__line").first()).toHaveText("ssh(photon02, systemctl status catalog-api)");
  await expect(trail.locator(".run-step__result").first()).toHaveText("⎿ exit 3 · 12 lines");
  await expect(trail.locator(".run-say")).toHaveText("Let me look at the service.");
  await expect(trail.locator(".run-group__line")).toHaveText("Read 2 files");
  await expect(trail.locator(".run-step--failed .run-step__line")).toHaveText("Bash(git log -S PG_POOL_SIZE)");
  await expect(page.locator(".chat-askcard")).toContainText("Olli asked Duuni");
  await expect(page.locator(".chat-askcard")).toContainText("Answered · 2 messages");
  // Part 6: the Allow card where it was asked, the same card as on Needs you.
  await expect(page.getByRole("article", { name: "Olli wants to make changes on server photon02 for this task" })).toContainText("Asked once for PHO-41, then remembered until it's done. Reads on photon02 never ask.");
  await expect(page.locator(".chat-mode")).toContainText("Manual");
  if (!isPhone(page)) {
    await expect(page.locator(".chat-pane .chats-group__label")).toHaveText(["Needs you", "Pinned", "Recent"]);
    await expect(page.locator(".chat-pane [data-thread]").first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".chat-head .ctx-chip")).toHaveText("Photon Scan›PHO-41");
    await expect(page.locator(".chat-head__more")).toContainText("1 more on PHO-41");
    // A done task's thread is out of Recent, and a search finds it.
    await expect(page.locator(".chat-pane")).not.toContainText("Tuesday test run");
    await page.locator(".chat-pane__search").fill("tuesday");
    await expect(page.locator(".chat-pane")).toContainText("Done tasks");
    await page.locator(".chat-pane__search").fill("");
    // Agent text is text, never HTML.
    await expect(page.locator(".chat-pane")).toContainText("<img src=x onerror=alert(1)> Ops, day to day");
    await page.locator(".chat-chip", { hasText: "Between Weemuus" }).click();
    await expect(page.locator(".chat-pane [data-thread]")).toHaveCount(1);
  }
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

test("an ask card opens the Weemuu↔Weemuu thread, read-only, with the way back", async ({ page }) => {
  await serve(page);
  await page.goto(`/chat.html?thread=${T1}`);
  await page.locator(".chat-askcard").click();
  await expect(page).toHaveURL(new RegExp(`thread=${PEER}`));
  await expect(page.locator(".chat-readonly")).toContainText("Olli asked Duuni. You can read it here");
  await expect(page.locator("#draft")).toHaveCount(0);
  await expect(page.locator(".chat-msg__guest")).toHaveText(["Olli · Ops", "Duuni · Tech Lead"]);
  await page.locator(".chat-readonly a").click();
  await expect(page).toHaveURL(new RegExp(`thread=${T1}`));
});

test("sends a message and the reply comes in as text; a usage limit is one stop line", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${T3}`);
  await page.locator("#draft").fill("Shall we ship it?");
  await page.locator(".chat__send").click();
  await expect(page.locator(".chat-msg--owner").last()).toContainText("Shall we ship it?");
  await expect(page.locator(".chat-msg--agent").last()).toContainText("<script>alert(1)</script> On it.");
  expect(fake.posts).toEqual([{ path: `/api/chats/${T3}/messages`, body: { text: "Shall we ship it?" } }]);
  fake.stop = true;
  await page.locator("#draft").fill("Again?");
  await page.locator(".chat__send").click();
  await expect(page.locator(".chat-stop")).toContainText("usage limit is reached");
});

test("sound: off until turned on in the head, kept on this device; on, the Weemuu says its name and babbles a new reply, never history", async ({ page }) => {
  // Count what would play: every AudioBufferSourceNode started.
  await page.addInitScript(() => {
    const w = window as unknown as { played: number };
    w.played = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
      w.played++;
      return start.apply(this, a);
    };
  });
  await serve(page);
  await page.goto(`/chat.html?thread=${T3}`);
  const speaker = page.locator(".chat-head__sound").filter({ visible: true });
  await expect(speaker).toHaveAttribute("aria-pressed", "false");
  await expect(speaker).toHaveAccessibleName(/^Sound off/);
  // History is never said, even with sound on.
  expect(await page.evaluate(() => (window as unknown as { played: number }).played)).toBe(0);
  await speaker.click();
  await expect(speaker).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("weemuu.sound"))).toBe("on");
  await expect.poll(() => page.evaluate(() => (window as unknown as { played: number }).played)).toBe(1);
  await page.locator("#draft").fill("Shall we ship it?");
  await page.locator(".chat__send").click();
  await expect(page.locator(".chat-msg--agent").last()).toContainText("On it.");
  await expect.poll(() => page.evaluate(() => (window as unknown as { played: number }).played)).toBe(2);
  await page.screenshot({ path: test.info().outputPath("chat-sound-on.png") });
  await page.reload();
  await expect(page.locator(".chat-head__sound").filter({ visible: true })).toHaveAttribute("aria-pressed", "true");
  await speaker.click();
  expect(await page.evaluate(() => localStorage.getItem("weemuu.sound"))).toBe("off");
});

test("a run's end shows each thing once: the live pencil and ink give way to the one saved reply or stop line", async ({ page }) => {
  const fake = await serve(page);
  const said = "I'm not on any of your servers.";
  const writing = { seq: 3, startedAt: at(0), phase: "writing", text: said, earlier: [], doing: null, steps: 1, stopped: null, trail: [{ t: "step", id: "s1", tool: "Read", arg: "notes.md", result: "3 lines", ok: true }, { t: "say", text: said }] };
  fake.live = () => (fake.replyAfter > 1 ? writing : null);
  fake.turns = 3;
  await page.goto(`/chat.html?thread=${T3}`);
  await page.locator("#draft").fill("Are you on my servers?");
  await page.locator(".chat__send").click();
  // While it writes: the reply once, in ink; not also as the trail's pencil words.
  await expect(page.locator(".chat-msg--live")).toBeVisible();
  await expect(page.locator(".chat-msg--live").getByText(said)).toHaveCount(1);
  // Done: the saved reply only.
  await expect(page.locator(".chat-msg--live")).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator(".chat__log").getByText("On it.")).toHaveCount(1);
  await expect(page.locator(".chat__log").getByText(said)).toHaveCount(0);

  // A run that failed: an older server kept its live words, marked stopped. One grey stop line, nothing else.
  fake.failed = true;
  fake.live = () => (fake.replyAfter > 1 ? writing : { ...writing, seq: 9, phase: "stopped", stopped: "No answer came this time. Send your message again." });
  await page.locator("#draft").fill("Again?");
  await page.locator(".chat__send").click();
  await expect(page.locator(".chat-stop")).toHaveCount(1, { timeout: 15000 });
  await expect(page.locator(".chat-msg--live")).toHaveCount(0);
  await expect(page.getByText("No answer came this time.")).toHaveCount(1);
  await expect(page.locator(".chat__log").getByText(said)).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test("the team's sign-in ran out: a plain sentence and its Sign in for the team, never the code", async ({ page }) => {
  const fake = await serve(page);
  fake.messages[T3] = [
    { id: "q1", author: "owner", text: "Are you there?", at: at(2) },
    { id: "s9", author: "weemuu", kind: "stop", stop: "team_signed_out", text: "The team's own Claude sign-in has run out, so no Weemuu can answer. Sign in for the team, then send your message again.", at: at(1) },
  ];
  await page.goto(`/chat.html?thread=${T3}`);
  const stop = page.locator(".chat-stop");
  await expect(stop).toHaveCount(1);
  await expect(stop).toContainText("The team's own Claude sign-in has run out");
  await expect(page.getByText("team_signed_out")).toHaveCount(0);
  const go = stop.getByRole("link", { name: "Sign in for the team" });
  await expect(go).toHaveAttribute("href", "/setup.html#claude");
  await expect(go).toHaveClass(/pill--your-turn/);
  const hit = await go.evaluate((e) => e.getBoundingClientRect().height + 2 * Math.max(0, -parseFloat(getComputedStyle(e, "::after").top) || 0));
  expect(hit).toBeGreaterThanOrEqual(44);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
});

test("the head's Now is the word alone, no bracket beside it, a 44 px target, and ] still toggles it", async ({ page }) => {
  await serve(page);
  await page.goto(`/chat.html?thread=${T3}`);
  const now = page.locator(".chat-head .chat-now__toggle");
  await expect(now).toHaveText("Now");
  await expect(now).toHaveAttribute("aria-keyshortcuts", "]");
  // Nothing in the head reads as a bracket or a bar: no key cap, no ::before or ::after mark.
  const marks = await page.locator(".chat-head").evaluate((head) => {
    const found: string[] = [];
    for (const el of [head, ...head.querySelectorAll("*")]) {
      for (const pseudo of ["::before", "::after"]) {
        const c = getComputedStyle(el, pseudo).content;
        if (c && c !== "none" && c !== "normal" && /[[\](){}|\u2502\u2503\u2758\u2759\u275A\u258C]/.test(c)) found.push(`${el.className}${pseudo} ${c}`);
      }
      const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent?.trim()).join("");
      if (/^[[\](){}|]$/.test(own)) found.push(`${el.className}: ${own}`);
      const st = getComputedStyle(el);
      if (parseFloat(st.borderLeftWidth) > 1 || parseFloat(st.borderRightWidth) > 1) found.push(`${el.className} border`);
    }
    return found;
  });
  expect(marks).toEqual([]);
  const box = await now.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
  await now.click();
  await expect(now).toHaveAttribute("aria-expanded", "true");
  await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => undefined);
  await page.keyboard.press("]");
  await expect(now).toHaveAttribute("aria-expanded", "false");
  await expectNoAxeViolations(page);
});

test("a member: each person's line under their own name and initials, 'You' for hers; rename, pin and Add a Weemuu, no mode or Now", async ({ page }) => {
  const fake = await serve(page);
  fake.messages[T1] = [
    { id: "o1", author: "owner", person: { id: null, name: "Ada Owner", you: false }, text: "Meri, can you look at the 502?", at: at(10) },
    { id: "m1", author: "member", person: { id: "mm", name: "Meri Koski", you: true }, text: "On it, asking Olli.", at: at(9) },
  ];
  // Registered last, so it answers first: the nav's me.role says member.
  await page.route("**/api/shell", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...shellBody({ projects: { brands: [{ id: "b1", name: "Photon", projects: [P] }] }, team: [{ ...DUUNI, status: "asleep" }, { ...OLLI, status: "asleep" }] }), me: { role: "member" } }) }));
  await page.goto(`/chat.html?thread=${T1}`);
  const log = page.getByRole("log");
  await expect(log.locator(".chat-msg--person .chat-msg__guest")).toHaveText(/AO\s*Ada Owner/);
  await expect(log.locator(".chat-msg--owner .chat-msg__meta")).toHaveText(/^You/);
  await expect(page.locator(".chat-mode")).toHaveCount(0);
  await expect(page.locator(".chat-now__toggle")).toHaveCount(0);
  if (!isPhone(page)) {
    await expect(page.getByRole("button", { name: "Rename this conversation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pin" })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Add a Weemuu" })).toBeVisible();
  await expectNoAxeViolations(page);
});

test("the mode pill sets this conversation's mode", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${T3}`);
  await page.locator(".chat-mode").click();
  await page.locator(".chat-pop__mode", { hasText: "Accept edits" }).click();
  await expect.poll(() => fake.patches).toEqual([{ mode: "accept_edits" }]);
});

test("starts a conversation about a task with the lead, adds a Weemuu, and sends it", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?task=PHO-41&project=${P.id}&new=1`);
  await expect(page.locator(".chat-intro__title")).toContainText("New conversation about PHO-41");
  await expect(page.locator(".chat-intro .chats-row")).toHaveCount(1);
  await page.locator(".chat-head__add").click();
  await page.locator(".chat-pop__row", { hasText: "Olli" }).click();
  await expect(page.locator(".chat-member")).toHaveCount(2);
  await page.locator("#draft").fill("Can deploys fail loudly if an env var is missing?");
  await page.locator(".chat__send").click();
  await expect(page).toHaveURL(new RegExp(`thread=${NEW}`));
  expect(fake.posts[0]).toEqual({ path: "/api/chats", body: { members: [DUUNI.id, OLLI.id], projectId: P.id, task: "PHO-41", text: "Can deploys fail loudly if an env var is missing?" } });
});

test("⌘K finds a thread, and ⌘↵ starts a conversation about a task", async ({ page }) => {
  test.skip(isPhone(page), "keyboard");
  await serve(page);
  await page.goto(`/chat.html?thread=${T3}`);
  // ⌘K can land before the page's key handler is wired (a slow touch runner, or just after the
  // Enter below changed thread): press again until the switcher is open, never fill a closed one.
  const openSwitcher = () =>
    expect(async () => {
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.locator(".chat-switch__input")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
  await openSwitcher();
  await page.locator(".chat-switch__input").fill("502");
  await expect(page.locator(".chat-switch__row")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`thread=${T1}`));
  await expect(page.locator(".chat-switch__input")).toBeHidden();
  await openSwitcher();
  await page.locator(".chat-switch__input").fill("PHO-41");
  await page.locator(".chat-switch__row", { hasText: "PHO-41" }).last().click({ modifiers: ["ControlOrMeta"] });
  await expect(page.locator(".chat-intro__title")).toContainText("New conversation about PHO-41");
});

test("folds the pane with [ and ⌘\\ into the rail with recent faces, remembered after a reload", async ({ page }) => {
  test.skip(isPhone(page), "wide only");
  await serve(page);
  await page.goto(`/chat.html?thread=${T1}`);
  await expect(page.locator(".chat-pane")).toBeVisible();
  await page.keyboard.press("[");
  await expect(page.locator(".chat-pane")).toBeHidden();
  await expect(page.locator(".app-rail__face")).toHaveCount(4);
  await expect(page.locator(".app-rail__face[aria-current=page]")).toHaveCount(1);
  await expect(page.locator(".chat-head__recent .chat-head__face").first()).toBeVisible();
  await page.reload();
  await expect(page.locator(".chat-pane")).toBeHidden();
  await page.locator("#draft").focus();
  await page.keyboard.press("ControlOrMeta+\\");
  await expect(page.locator(".chat-pane")).toBeVisible();
  await expect(page.locator(".app-rail")).toBeHidden();
  await expect(page.locator(".chat-head__recent .chat-head__face")).toHaveCount(0);
});

test("on a phone the title opens the switcher sheet", async ({ page }) => {
  test.skip(!isPhone(page), "phone only");
  await serve(page);
  await page.goto(`/chat.html?thread=${T1}`);
  await page.locator(".chat-head__switch").click();
  const sheet = page.locator("dialog.chat-sheet");
  await expect(sheet.locator(".chats-group__label")).toHaveText(["Needs you", "Pinned", "Recent"]);
  await sheet.locator("[data-thread]", { hasText: "Analyzer" }).click();
  await expect(page).toHaveURL(new RegExp(`thread=${T3}`));
  await expect(sheet).toHaveCount(0);
});

test("a project's Conversations: about the project, then per task, with + New conversation", async ({ page }) => {
  await serve(page);
  await page.goto(`/conversations.html?id=${P.id}`);
  await expect(page.locator(".convs__title")).toContainText("Conversations");
  await expect(page.locator(".convs__group")).toHaveCount(3);
  await expect(page.locator(".convs__group").first()).toContainText("About the project");
  await expect(page.locator(".convs__new")).toHaveAttribute("href", `/chat.html?project=${P.id}&new=1`);
  await page.locator(".chat-chip", { hasText: "Needs you" }).click();
  await expect(page.locator(".convs .chats-row")).toHaveCount(1);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectNoSidewaysScroll(page);
});


test("a thread with no project: Add a project puts it under one, so its Weemuus read that project's files", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${T2}`);
  const add = page.getByRole("button", { name: "Add a project" });
  await add.click();
  await page.locator(".chat-pop").getByRole("button", { name: P.name }).click();
  await expect.poll(() => fake.patches).toEqual([{ projectId: P.id }]);
  // A thread with a project or a task has no such button.
  await page.goto(`/chat.html?thread=${T3}`);
  await expect(page.getByRole("button", { name: "Add a project" })).toHaveCount(0);
});
