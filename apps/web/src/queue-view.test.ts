import { describe, expect, it } from "vitest";
import { actionsFor, kindWord, metaLine, rowLine, titleText, ageText, chatGroups, chatName, needsSummary, nextLine, nextPick, countText, decisionBody, decisionDone, decisionError, gone, kindLabel, loadError, type QueueItem, asker, teamNames, shortTitle, summaryLine, whyText, itemIdFrom, itemHref, questionFor, decidedText, nextItem, itemError, adviceFor, heroOf, toastTitle, isRoundsStuck, lastNoteOf, itemPill, nextAfter, ANOTHER_ROUND } from "./queue-view.ts";

const item = (over: Partial<QueueItem> = {}): QueueItem => ({
  id: "0b6f3d1e-5c1a-4b7e-9f0a-2d4c6e8a1b3c",
  kind: "proposal",
  agentId: null,
  taskId: null,
  title: "Build layer panel version B",
  why: "Customers asked for it twice.",
  status: "waiting",
  createdAt: "2026-11-17T20:00:00.000Z",
  ...over,
});

describe("kindLabel", () => {
  it.each([
    ["proposal", "Proposal"],
    ["result_to_review", "Result to review"],
    ["access", "Permission"],
    ["always_ask", "Asks first"],
    ["stuck", "Stuck"],
    ["budget_warning", "Budget warning"],
    ["hire", "New hire"],
    ["view", "Design choice"],
  ])("%s is %j", (kind, label) => expect(kindLabel(kind)).toBe(label));

  it("falls back to a plain word for a kind it doesn't know", () => expect(kindLabel("something_new")).toBe("Needs you"));
});

describe("actionsFor", () => {
  it.each([
    ["proposal", "Approve", true],
    ["result_to_review", "Accept as done", true],
    ["access", "Grant access", true],
    ["stuck", "Let it try once more", false],
    ["budget_warning", "Approve", true],
    ["something_new", "Approve", true],
  ])("%s: %j, send back %s", (kind, approve, sendBack) => expect(actionsFor(kind)).toEqual({ approve, sendBack }));
});

describe("countText", () => {
  it.each([
    [0, "Nothing needs you."],
    [1, "1 thing needs you."],
    [3, "3 things need you."],
  ])("%i is %j", (n, text) => expect(countText(n)).toBe(text));
});

describe("ageText", () => {
  const now = Date.parse("2026-11-17T22:00:00.000Z");
  it.each([
    ["2026-11-17T21:59:30.000Z", "Waiting since just now"],
    ["2026-11-17T21:59:00.000Z", "Waiting for 1 minute"],
    ["2026-11-17T21:15:00.000Z", "Waiting for 45 minutes"],
    ["2026-11-17T21:00:00.000Z", "Waiting for 1 hour"],
    ["2026-11-17T12:00:00.000Z", "Waiting for 10 hours"],
    ["2026-11-15T22:00:00.000Z", "Waiting for 2 days"],
    ["2026-11-18T22:00:00.000Z", "Waiting since just now"],
  ])("%s is %j", (iso, text) => expect(ageText(iso, now)).toBe(text));

  it("says nothing for a date it can't read", () => expect(ageText("nonsense", now)).toBe(""));
});

describe("decisionBody", () => {
  it("approves and drops without a note", () => {
    expect(decisionBody("approve", "")).toEqual({ ok: true, body: { decision: "approve" } });
    expect(decisionBody("drop", "   ")).toEqual({ ok: true, body: { decision: "drop" } });
  });

  it("sends the note along, trimmed", () => {
    expect(decisionBody("approve", "  fine  ")).toEqual({ ok: true, body: { decision: "approve", note: "fine" } });
  });

  it("won't send back without a reason", () => {
    expect(decisionBody("send_back", " \n ")).toEqual({ ok: false, message: "Write why you're sending it back, so they know what to change." });
    expect(decisionBody("send_back", " Use the old colours ")).toEqual({ ok: true, body: { decision: "send_back", note: "Use the old colours" } });
  });

  it("refuses a reason longer than the server takes", () => {
    const r = decisionBody("send_back", "x".repeat(4001));
    expect(r.ok).toBe(false);
  });
});

describe("decisionDone", () => {
  it.each([
    ["approved", "Approved: Build layer panel version B."],
    ["sent_back", "Sent back: Build layer panel version B."],
    ["dropped", "Dropped: Build layer panel version B."],
  ] as const)("%s", (status, text) => expect(decisionDone(item({ status }))).toBe(text));
});

describe("loadError", () => {
  it("asks the owner to sign in on 401", () => expect(loadError(401, { error: "signed_out" })).toEqual({ text: "You're signed out.", signIn: true }));

  it("says plainly when the queue is off", () => {
    expect(loadError(503, { error: "queue_off" })).toEqual({
      text: "The queue is off until setup is finished. Finish it in Set up.",
      signIn: false,
    });
  });

  it("says when crew-server can't be reached", () => expect(loadError(0, null).text).toBe("Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again."));
  it("says when the server couldn't read", () => expect(loadError(502, {}).text).toBe("Weemuu couldn't read what needs you just now. Try again in a moment."));
  it("has a fallback", () => expect(loadError(500, null).text).toBe("Something went wrong. Try again."));
});

describe("decisionError", () => {
  it.each([
    [400, { error: "needs_reason" }, "Write why you're sending it back, so they know what to change."],
    [404, { error: "not_found" }, "This item isn't in the queue any more."],
    [409, { error: "already_decided" }, "This was already decided."],
    [502, {}, "Weemuu didn't take the answer, so the item is still waiting. Try again in a moment."],
    [401, { error: "signed_out" }, "You're signed out. Sign in and try again."],
    [403, { error: "origin_not_allowed" }, "Weemuu refused this page's request. Open Weemuu from its usual address and try again."],
    [500, null, "Something went wrong. Try again."],
    [0, null, "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again."],
  ])("%i %j", (status, body, text) => expect(decisionError(status, body)).toBe(text));

  it("uses the 503 queue_off text", () => expect(decisionError(503, { error: "queue_off" })).toMatch(/^The queue is off/));
});

describe("gone", () => {
  it("takes the item off the list when it is no longer waiting there", () => {
    expect(gone(404, { error: "not_found" })).toBe(true);
    expect(gone(409, { error: "already_decided" })).toBe(true);
  });

  it("keeps it when the decision can still be retried", () => {
    expect(gone(502, {})).toBe(false);
    expect(gone(400, { error: "needs_reason" })).toBe(false);
    expect(gone(0, null)).toBe(false);
  });
});

describe("who is asking", () => {
  const team = { members: [{ id: "a1", name: "Test Tech Lead", role: "Engineer", status: "waiting", doing: null, paused: false }, { id: "a2", name: "Ada" }], working: 0, waiting: 1 };

  it("reads names from the Team answer", () => {
    expect(teamNames(team)).toEqual(new Map([["a1", "Test Tech Lead"], ["a2", "Ada"]]));
  });

  it("is empty for anything that isn't a Team answer, and skips odd members", () => {
    expect(teamNames(null)).toEqual(new Map());
    expect(teamNames({ error: "team_off" })).toEqual(new Map());
    expect(teamNames({ members: [{ id: "a1" }, { name: "No id" }, "x", { id: 3, name: "Bad" }, { id: "a2", name: " " }] })).toEqual(new Map());
  });

  it("finds the asker by the item's agent, or nobody", () => {
    const names = teamNames(team);
    expect(asker({ agentId: "a1" }, names)).toEqual({ id: "a1", name: "Test Tech Lead" });
    expect(asker({ agentId: "gone" }, names)).toBeNull();
    expect(asker({ agentId: null }, names)).toBeNull();
  });
});

describe("one item's page", () => {
  it("shortens the title when it repeats the kind", () => {
    expect(shortTitle({ kind: "proposal", title: "Proposal: Rogue task 17" })).toBe("Rogue task 17");
    expect(shortTitle({ kind: "proposal", title: "Proposal:" })).toBe("Proposal:");
    expect(shortTitle({ kind: "access", title: "Proposal: x" })).toBe("Proposal: x");
  });

  it("sums an item up in its first line", () => {
    expect(summaryLine("\n  First line.  \nSecond.")).toBe("First line.");
    expect(summaryLine("   ")).toBe("");
  });

  it("leaves the contract out of the why when the task is shown under it", () => {
    const why = 'A tiny task.\n\nGoal: Add hello.sh\nDone when:\n- it prints "Hello"';
    expect(whyText(why, true)).toBe("A tiny task.");
    expect(whyText(why, false)).toBe(why);
    expect(whyText("Goal: only a goal", true)).toBe("Goal: only a goal");
  });

  it("takes only a uuid from the address", () => {
    expect(itemIdFrom("?id=11111111-1111-4111-8111-111111111111")).toBe("11111111-1111-4111-8111-111111111111");
    expect(itemIdFrom("?id=../api")).toBe("");
    expect(itemIdFrom("")).toBe("");
    expect(itemHref("11111111-1111-4111-8111-111111111111")).toBe("/n.html?item=11111111-1111-4111-8111-111111111111");
  });

  it("asks for a design library value the keeper didn't know: the answer as written, or leave it out", () => {
    const q = questionFor({ kind: "always_ask", sourceId: "library_ask:0f0e0d0c-0b0a-4908-8706-050403020100:0123456789ab" }, "Feeni");
    expect(q.question).toBe("What should it say?");
    expect(q.options.map((o) => [o.decision, o.label, o.note])).toEqual([
      ["approve", "Answer", "required"],
      ["drop", "Leave it out", "none"],
    ]);
    expect(q.options[1]!.hint).toContain("Feeni doesn't ask again");
  });

  it("asks a proposal as a question with three numbered answers", () => {
    const q = questionFor({ kind: "proposal", sourceId: "propose_task:t1" }, "Sol");
    expect(q.question).toBe("Should Sol do this?");
    expect(q.options.map((o) => [o.decision, o.label, o.note])).toEqual([
      ["approve", "Yes, approve it", "none"],
      ["send_back", "No, send it back with a note", "required"],
      ["drop", "Drop it", "optional"],
    ]);
    expect(q.options[0]!.hint).toBe("The task starts, within its limits.");
    expect(q.options[1]!.hint).toContain("Sol can propose it again");
  });

  it("doesn't promise a start for a proposal the watchdog raised, since nothing acts on it", () => {
    for (const sourceId of ["watchdog:abc", null]) {
      const q = questionFor({ kind: "proposal", sourceId }, "Sol");
      expect(q.question).toBe("Was it right for Sol to make this task?");
      for (const o of q.options) expect(o.hint).not.toMatch(/task starts|propose it again/);
      expect(q.options[0]!.hint).toContain("Nothing starts");
      // A note would reach nobody, except as a send-back's required reason.
      expect(q.options.map((o) => o.note)).toEqual(["none", "required", "none"]);
    }
  });

  it("asks Resume or Stop for a Weemuu the watchdog paused after 45 minutes without progress", () => {
    const item = { kind: "stuck", sourceId: "watchdog:stuck:r1:2026-11-26T10:00:00.000Z" };
    const q = questionFor(item, "Duuni");
    expect(q.question).toBe("Resume Duuni?");
    expect(q.options.map((o) => [o.decision, o.label])).toEqual([
      ["approve", "Resume"],
      ["drop", "Stop"],
    ]);
    expect(adviceFor(item, null).decision).toBeNull();
  });

  // Plan "@ mentions" 9g: the owner's override of the send-back limit.
  it("asks a task its send-backs stopped for another round, starting from the last note", () => {
    const why = "You sent the result back 2 times; the limit is 2, so it stopped.\n\nGive it another round: …\n\nYour last note: Can you get @Formi to add that?";
    const stuck = item({ kind: "stuck", taskId: "t1", sourceId: "task_stuck:t1:2:rounds", why });
    expect(isRoundsStuck(stuck)).toBe(true);
    expect(isRoundsStuck(item({ kind: "stuck", sourceId: "task_stuck:t1:0", why: "Weemuu started it, but the run never began." }))).toBe(false);
    // An item raised before 9g, by its words.
    const old = item({ kind: "stuck", sourceId: "task_stuck:t1:2", why: "Sent back 2 times. Last reason: Add the manual\n\nApprove to let the agent try once more. Drop to stop the task." });
    expect(isRoundsStuck(old)).toBe(true);
    expect(lastNoteOf(old)).toBe("Add the manual");
    expect(lastNoteOf(stuck)).toBe("Can you get @Formi to add that?");
    expect(lastNoteOf({ why: `${why}${"x".repeat(2000)}` })).toBeNull();
    const q = questionFor(stuck, "Feeni");
    expect(q.question).toBe("Give Feeni another round?");
    expect(q.options.map((o) => [o.decision, o.label, o.note])).toEqual([
      ["approve", ANOTHER_ROUND, "optional"],
      ["drop", "Drop it", "optional"],
    ]);
    expect(itemPill(stuck)).toBe("Give it another round");
    expect(adviceFor(stuck, null).decision).toBeNull();
    // After the send-back that stopped it, its Stuck item comes next, whatever the list's order.
    const sentBack = item({ id: "r", kind: "result_to_review", taskId: "t1" });
    const other = item({ id: "o", kind: "proposal", taskId: "t2" });
    expect(nextAfter([sentBack, other, { ...stuck, id: "s" }], sentBack)?.id).toBe("s");
    expect(nextAfter([sentBack, other], sentBack)?.id).toBe("o");
  });

  it("asks a stuck task only to try once more or drop, and the retry can carry a note", () => {
    const q = questionFor({ kind: "stuck" }, null);
    expect(q.question).toBe("Let the agent try once more?");
    expect(q.options.map((o) => [o.decision, o.note])).toEqual([
      ["approve", "optional"],
      ["drop", "optional"],
    ]);
  });

  it("words results and access for what a yes does, and never says a note reaches nobody's agent", () => {
    const result = questionFor({ kind: "result_to_review" }, "Ada");
    expect(result.question).toBe("Is this done?");
    expect(result.options[0]!.label).toBe("Yes, accept as done");
    expect(result.options[0]!.hint).toContain("if every done-when line is ticked and there is proof");
    const access = questionFor({ kind: "access" }, "Ada");
    expect(access.options[0]!.label).toBe("Yes, grant access");
    for (const o of access.options) expect(o.hint).not.toContain("gets your note");
    expect(access.options.map((o) => o.note)).toEqual(["none", "required", "none"]);
    const other = questionFor({ kind: "always_ask" }, null);
    expect(other.options.map((o) => o.decision)).toEqual(["approve", "send_back", "drop"]);
    expect(other.options.map((o) => o.note)).toEqual(["none", "required", "none"]);
  });

  it("asks for a yes or no on an agent's question about its task, and says the answer goes back to it", () => {
    const q = questionFor({ kind: "always_ask", sourceId: "ask_owner:1", taskId: "t1" }, "Ada");
    expect(q.question).toBe("Answer Ada's question?");
    expect(q.options.map((o) => [o.decision, o.label, o.note])).toEqual([
      ["approve", "Yes", "optional"],
      ["send_back", "No", "optional"],
      ["drop", "Drop it", "none"],
    ]);
    expect(q.options[0]!.hint).toContain("goes back to Ada with your answer");
    expect(q.options[2]!.hint).toContain("the task stops");
    // A question about no task only records the answer, as before.
    expect(questionFor({ kind: "always_ask", sourceId: "ask_owner:2", taskId: null }, "Ada").question).toBe("Is this OK?");
  });

  it("says what was decided on an item that isn't waiting", () => {
    expect(decidedText({ status: "waiting", decidedAt: null, note: null })).toBeNull();
    expect(decidedText({ status: "approved", decidedAt: null, note: null })).toBe("Approved.");
    expect(decidedText({ status: "sent_back", decidedAt: "2026-11-17T09:05:00.000Z", note: "More tests" }, "UTC")).toBe("Sent back on 17 Nov, 09:05. Your note: More tests");
  });

  it("finds the next waiting item after this one, or the first", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(nextItem(items, "b")?.id).toBe("c");
    expect(nextItem(items, "c")?.id).toBe("a");
    expect(nextItem([{ id: "b" }], "b")).toBeNull();
    expect(nextItem(items, "x")?.id).toBe("a");
  });

  it("explains an item that can't be loaded", () => {
    expect(itemError(404, { error: "not_found" }).text).toBe("This item isn't in the queue. The link may be wrong.");
    expect(itemError(401, null).signIn).toBe(true);
  });
});

describe("the recommended answer", () => {
  const task = (ticked: boolean[], proof: string | null) => ({ doneWhen: ticked.map((t) => ({ text: "x", ticked: t })), proof });

  it("recommends dropping what Weemuu already stopped, since answering changes nothing", () => {
    for (const sourceId of ["watchdog:e1", "gate:block:r1", "budget:cancel:r1"]) {
      const a = adviceFor({ kind: "always_ask", sourceId }, null);
      expect(a.decision).toBe("drop");
      expect(a.text).toMatch(/nothing left to decide|heads-up/);
    }
    expect(adviceFor({ kind: "proposal", sourceId: "watchdog:e1" }, null).decision).toBe("drop");
    expect(adviceFor({ kind: "budget_warning", sourceId: null }, null).decision).toBe("drop");
  });

  it("recommends accepting a result only with every line ticked and proof", () => {
    expect(adviceFor({ kind: "result_to_review" }, task([true, true], "PR #3")).decision).toBe("approve");
    expect(adviceFor({ kind: "result_to_review" }, task([true, false], "PR #3")).decision).toBe("send_back");
    expect(adviceFor({ kind: "result_to_review" }, task([true], null)).decision).toBe("send_back");
    expect(adviceFor({ kind: "result_to_review" }, null).decision).toBeNull();
  });

  it("leaves real decisions to the owner, saying what to weigh", () => {
    for (const kind of ["proposal", "access", "stuck"]) {
      const a = adviceFor({ kind, sourceId: kind === "proposal" ? "propose_task:t1" : null }, null);
      expect(a.decision).toBeNull();
      expect(a.text).toMatch(/^Your call/);
    }
  });
});

describe("askHref: where an ask opens (step 14)", () => {
  it("is the record of its work when it names one, else the ask's own page", async () => {
    const { askHref, itemHref } = await import("./queue-view.ts");
    expect(askHref({ id: "i1", name: "PHO-12.2" })).toBe("/n.html?PHO-12.2");
    expect(askHref({ id: "i1" })).toBe("/queue.html#i1");
    expect(itemHref("i1")).toBe("/n.html?item=i1");
  });
});

describe("Needs you's place in the address (change 10)", () => {
  it("writes and reads the tab and the ask", async () => {
    const { needsHash, parseNeedsHash } = await import("./queue-view.ts");
    expect(needsHash("plans", "11111111-1111-4111-8111-111111111111")).toBe("#plans/11111111-1111-4111-8111-111111111111");
    expect(needsHash("all", null)).toBe("#all");
    expect(parseNeedsHash("#plans/abc-1")).toEqual({ tab: "plans", id: "abc-1" });
    expect(parseNeedsHash("#stuck")).toEqual({ tab: "stuck", id: null });
    expect(parseNeedsHash("#nope/1")).toBeNull();
    expect(parseNeedsHash("#plans/<x>")).toBeNull();
  });
});

describe("Needs you grouped by the chat each item came from (step 12)", () => {
  const scan = { kind: "project" as const, id: "scan", name: "Photon Scan" };
  const map = { kind: "project" as const, id: "map", name: "Photon Map" };
  const duuni = { kind: "agent" as const, id: "lead1", name: "Duuni" };
  const ask = (id: string, chat: QueueItem["chat"], o: Partial<QueueItem> = {}) => ({ id, kind: "plan", title: id, name: id.toUpperCase(), chat, ...o });
  // As the board's section 11: Photon Scan's three, Photon Map's one, Setup's one.
  const list = [ask("wee-5", { kind: "setup" }, { kind: "access" }), ask("pho-24", scan, { kind: "design_plan" }), ask("pho-22", scan), ask("pmap-4", map), ask("pho-26", scan), ask("own-1", duuni), ask("old", undefined)];

  it("names each group: a project's chat, a Weemuu's own chat, Setup", () => {
    expect([scan, duuni, { kind: "setup" as const }, undefined].map(chatName)).toEqual(["Photon Scan chat", "Duuni's chat", "Setup", "Setup"]);
  });

  it("groups in the order of their first item, keeps each group's order, and puts Setup last", () => {
    expect(chatGroups(list).map((g) => [g.name, g.items.map((i) => i.id)])).toEqual([
      ["Photon Scan chat", ["pho-24", "pho-22", "pho-26"]],
      ["Photon Map chat", ["pmap-4"]],
      ["Duuni's chat", ["own-1"]],
      ["Setup", ["wee-5", "old"]],
    ]);
    expect(chatGroups([])).toEqual([]);
  });

  it("after an answer, picks the next waiting one in the same group, else the next anywhere, else none", () => {
    const shown = chatGroups(list).flatMap((g) => g.items);
    expect(nextPick(shown, "pho-24")?.id).toBe("pho-22");
    // From the group's top: an earlier one still waiting comes first.
    expect(nextPick(shown, "pho-22")?.id).toBe("pho-24");
    expect(nextPick(shown, "pho-22", new Set(["pho-24"]))?.id).toBe("pho-26");
    // The group is done: the next anywhere.
    expect(nextPick(shown, "pho-26", new Set(["pho-24", "pho-22"]))?.id).toBe("pmap-4");
    expect(nextPick(shown, "wee-5")?.id).toBe("old");
    expect(nextPick([ask("a", scan)], "a")).toBeNull();
    expect(nextPick(shown, "gone")?.id).toBe("pho-24");
  });

  it("says which one is next, or that this is the last", () => {
    expect(nextLine({ kind: "result_to_review", title: "Typo", name: "PHO-22" })).toBe("After your answer, the next one is picked: Result to review · PHO-22.");
    expect(nextLine({ kind: "access", title: "Permission: Read photon-licemodel", name: undefined } as never)).toBe("After your answer, the next one is picked: Read photon-licemodel.");
    expect(nextLine(null)).toBe("This is the last one.");
    expect(needsSummary(5)).toBe("5 waiting · each answered on its own · no “approve all”");
  });
});

describe("stage words on Needs you (step 13; board section 11)", () => {
  const words = (stage: string, name: string, title: string, line: string) => ({ stage, name, title, line });
  const it_ = (kind: string, w?: ReturnType<typeof words>) => ({ kind, title: `${kind === "plan" ? "Ship PHO-22" : "Design and plan PHO-24"}: x`, name: w?.name ?? "PHO-1", createdAt: new Date(0).toISOString(), ...(w ? { words: w } : {}) });
  it("a task's item says its stage, the task and its title; the line under it says where it stands", () => {
    const ship = it_("plan", words("Ship", "PHO-22", "Typo on the upload page", "Typo on the upload page · Verify · short, 3 of 3"));
    expect([kindWord(ship), titleText(ship), rowLine(ship)]).toEqual(["Ship", "Typo on the upload page", "Typo on the upload page · Verify · short, 3 of 3"]);
    expect(nextLine(ship)).toBe("After your answer, the next one is picked: Ship · PHO-22.");
    expect(metaLine(ship, "Duuni", 0)).toBe("Ship · Duuni · waiting since just now");
    for (const [stage, name] of [["Design and plan", "PHO-24"], ["Brief", "PHO-26"], ["Change", "PHO-21"], ["Stuck", "PHO-21"]]) {
      expect(nextLine(it_("design_plan", words(stage!, name!, "T", "T · x")))).toBe(`After your answer, the next one is picked: ${stage} · ${name}.`);
    }
  });
  it("an item with no stage words keeps today's words", () => {
    const old = { kind: "proposal", title: "Proposal: Night mode for the map", name: "PMAP-4" };
    expect([kindWord(old), titleText(old), rowLine(old)]).toEqual(["Proposal", "Night mode for the map", "Night mode for the map"]);
    expect(nextLine(old)).toBe("After your answer, the next one is picked: Proposal · PMAP-4.");
  });
});

describe("the hero of a short Needs you (B3)", () => {
  it("is the picked ask, else the first; draw() and the A key share it", () => {
    const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(heroOf(all, "c")).toEqual({ id: "c" });
    expect(heroOf(all, "gone")).toEqual({ id: "a" });
    // Not now: the first ask not put off; a put-off ask only when picked again; none when all are.
    expect(heroOf(all, null, new Set(["a"]))).toEqual({ id: "b" });
    expect(heroOf(all, "a", new Set(["a"]))).toEqual({ id: "a" });
    expect(heroOf(all, null, new Set(all.map((i) => i.id)))).toBeNull();
    expect(heroOf(all, null)).toEqual({ id: "a" });
    expect(heroOf([], "a")).toBeNull();
  });
});

describe("a brief outside the chat (S7)", () => {
  it("says yes to the result, in stage words; other items keep their kind's word", async () => {
    const { itemPill, isBriefItem } = await import("./queue-view.ts");
    const brief = { kind: "plan", words: { stage: "Brief", name: "PHO-1", title: "Upload health", line: "Upload health · short, up to $2" } };
    expect(isBriefItem(brief)).toBe(true);
    expect(itemPill(brief)).toBe("Yes, that's the result");
    expect(itemPill({ kind: "plan" })).toBe("Approve");
    expect(itemPill({ kind: "design_plan", words: { stage: "Design and plan", name: "PHO-2", title: "t", line: "l" } })).toBe("Open the card");
  });
});

describe("toastTitle", () => {
  it("keeps a short title and clips a long one to one phone line", () => {
    expect(toastTitle("Ship the map")).toBe("Ship the map");
    const long = "The photon-camera design library in crew-sandbox gains Formi's camera concept design manual (shapes, forms)";
    expect(toastTitle(long)).toBe("The photon-camera design library in crew-sandbo…");
    expect(toastTitle(long).length).toBe(48);
  });
});
