import { describe, expect, it } from "vitest";
import { allowFoot, answerButtons, answeredLine, boardOfItem, linkOf, partsOf, kindWord, looksLine, looksOf, handInCard, isItem, isWaiting, mayUndo, pickPictures, pushAgainOf, questionOptions, scopeName, type Item } from "./item-card-view.ts";

const base: Item = {
  id: "i1",
  kind: "access",
  state: "open",
  title: "Olli wants to make changes on server photon02 for this task",
  why: "",
  agent: { id: "a", name: "Olli", role: "ops", face: null },
  chatId: "c",
  chatTitle: "Pool size",
  taskRef: "PHS-41",
  project: null,
  payload: { server: "photon02", scope: "PHS-41", commands: ["systemctl restart catalog-api"] },
  answer: null,
  answeredAt: null,
  answeredBy: null,
  createdAt: "2026-12-01T08:00:00Z",
};

describe("the item card's words", () => {
  it("the Allow card: its buttons and its line, the owner's own words (1 Dec)", () => {
    expect(answerButtons(base)).toEqual([{ label: "Allow for this task", choice: "yes", yes: true }, { label: "No", choice: "no", yes: false }]);
    expect(allowFoot(base)).toBe("Asked once for PHS-41, then remembered until it's done. Reads on photon02 never ask.");
    expect(allowFoot({ ...base, taskRef: null, payload: { ...base.payload, scope: "chat:x" } })).toBe("Asked once for this conversation, then remembered until it ends. Reads on photon02 never ask.");
    expect(scopeName({ taskRef: null, payload: { scope: "PHS-9" } })).toBe("PHS-9");
  });

  it("what an answer did, in one line", () => {
    expect(answeredLine({ ...base, state: "yes" })).toBe("You let Olli change photon02 for PHS-41. Remembered until the task is done.");
    expect(answeredLine({ ...base, state: "no" })).toBe("You said no: Olli won't change photon02.");
    expect(answeredLine({ ...base, kind: "plan", state: "yes" })).toBe("You OK'd the plan.");
    expect(answeredLine({ ...base, kind: "question", state: "yes", answer: { choice: "B" } })).toBe("You answered: B");
    expect(answeredLine({ ...base, kind: "design_pick", state: "yes", answer: { choice: "b" }, payload: { options: [{ id: "b", title: "Spruce" }] } })).toBe("You picked Spruce.");
  });

  it("a Weemuu's ask for a program (request_tool): Install and give to it, or Not now; what the answer did", () => {
    const t: Item = { ...base, kind: "tool", title: "Olli asks for ImageMagick", payload: { kit: "imagemagick", label: "ImageMagick", installed: false } };
    expect(answerButtons(t)).toEqual([{ label: "Install and give to Olli", choice: "yes", yes: true }, { label: "Not now", choice: "no", yes: false }]);
    expect(answerButtons({ ...t, payload: { ...t.payload, installed: true } })[0]!.label).toBe("Give it to Olli");
    expect(answeredLine({ ...t, state: "yes" })).toBe("Olli has ImageMagick once it's installed, from the next run. Remove it on Tools.");
    expect(answeredLine({ ...t, state: "no" })).toBe("Not now: Olli goes on without ImageMagick.");
    expect(kindWord("tool")).toBe("Program");
  });

  it("the git tool's ask (acts.md 3): the yes says what it does; a push made can't be undone; what happened", () => {
    const g: Item = { ...base, kind: "git", title: "Duuni wants to make the branch test on example-org/earnest.io", payload: { git: { action: "push", branch: "test", force: false, isDefault: false } } };
    expect(answerButtons(g)).toEqual([{ label: "Allow", choice: "yes", yes: true }, { label: "No", choice: "no", yes: false }]);
    expect(answerButtons({ ...g, payload: { git: { action: "push", branch: "main", isDefault: true } } })[0]!.label).toBe("Push to main");
    expect(answerButtons({ ...g, payload: { git: { action: "push", branch: "main", isDefault: true, force: true } } })[0]!.label).toBe("Force-push main");
    expect(answerButtons({ ...g, payload: { git: { action: "pull_request", branch: "test" } } })[0]!.label).toBe("Open it");
    const done: Item = { ...g, state: "yes", payload: { ...g.payload, result: { ok: true, words: "Weemuu pushed 3f2a1c0 to test on example-org/earnest.io." } } };
    expect(answeredLine(done)).toBe("You allowed it. Weemuu pushed 3f2a1c0 to test on example-org/earnest.io.");
    expect(mayUndo(done)).toBe(false);
    expect(mayUndo({ ...g, state: "no" })).toBe(true);
    expect(answeredLine({ ...g, state: "no" })).toBe("You said no: Weemuu didn't do it.");
    expect(kindWord("git")).toBe("Push");
  });

  it("a question's options with the suggested one; a plan OK; the old kinds yes or no", () => {
    const q: Item = { ...base, kind: "question", payload: { options: ["A", "B"], recommended: 1 } };
    expect(questionOptions(q)).toEqual([{ label: "A", suggested: false }, { label: "B", suggested: true }]);
    expect(answerButtons(q).map((b) => b.label)).toEqual(["A", "B"]);
    expect(answerButtons({ ...base, kind: "plan" })[0]!.label).toBe("OK the plan");
    expect(answerButtons({ ...base, kind: "proposal" }).map((b) => b.choice)).toEqual(["yes", "no"]);
    expect(answerButtons({ ...base, kind: "comment" })).toEqual([]);
  });

  it("checks the shape; open and undone wait", () => {
    expect(isItem(base)).toBe(true);
    expect(isItem({ ...base, state: "waiting" })).toBe(false);
    expect(isWaiting({ state: "undone" })).toBe(true);
    expect(isWaiting({ state: "yes" })).toBe(false);
  });
});

describe("the richer cards (part 7)", () => {
  const hand = (kind: string, payload: Record<string, unknown>): Item => ({ ...base, kind, payload });
  it("a hand-in: the diff in short, the pull request, and an expired install as Reconnect GitHub", () => {
    const c = handInCard(hand("ship", { branch: "work", files: [{ path: "src/site.ts", added: 12, removed: 3 }, { path: "logo.png", added: null, removed: null }], moreFiles: false, pr: { number: 7, url: "https://github.com/o/r/pull/7" }, pushedBranch: "weemuu/duuni/phs-1", report: { howToCheck: "Open a site.", docs: "updated the chart pattern" } }))!;
    expect(c).toMatchObject({ summary: "2 files · +12 −3 · on work", pushed: "weemuu/duuni/phs-1", pr: { number: 7 }, failed: null, howToCheck: "Open a site.", docs: "updated the chart pattern", ship: true });
    expect(c.files.map((f) => f.change)).toEqual(["+12 −3", "binary"]);
    const failed = handInCard(hand("result_to_review", { failed: { code: "reconnect", reason: "Reconnect it." } }))!;
    expect(failed.failed).toEqual({ text: "Reconnect it.", fix: { label: "Reconnect GitHub", href: "/connections.html" } });
    expect(failed.docs).toBeNull();
    expect(handInCard(hand("ship", { pr: { number: 1, url: "https://evil.example/pull/1" } }))!.pr).toBeNull();
    // The keepers looked first (docs/plans/keepers.md): one line each; a bad shape shows none.
    expect(handInCard(hand("ship", { keepers: [{ name: "Duuni", state: "pass", line: "Fits the lean/ conventions." }, { name: "Nuvi", state: "couldnt", line: null }, { name: "Kooti", state: "send_back", line: "No test." }] }))!.keepers).toEqual(["Duuni looked: Fits the lean/ conventions.", "Nuvi couldn't look", "Kooti would send it back: No test."]);
    expect(handInCard(hand("ship", { keepers: [{ name: "Duuni", state: "maybe" }] }))!.keepers).toEqual([]);
    expect(handInCard(base)).toBeNull();
  });
  it("Ship it / Send back, Done / Send back, Make it a task / No, and what each answer did", () => {
    expect(answerButtons(hand("ship", {})).map((b) => b.label)).toEqual(["Ship it", "Send back"]);
    expect(answerButtons(hand("result_to_review", {})).map((b) => b.label)).toEqual(["Done", "Send back"]);
    expect(answerButtons(hand("proposal", {})).map((b) => b.label)).toEqual(["Make it a task", "No"]);
    expect(answeredLine({ ...hand("ship", {}), state: "yes" })).toBe("You said ship it: Weemuu merges it.");
    expect(answeredLine({ ...hand("result_to_review", {}), state: "no" })).toBe("You sent it back to Olli.");
  });
  it("a design pick's pictures come only from Weemuu's picture route", () => {
    const p = pickPictures({ ...base, kind: "design_pick", payload: { options: [{ id: "d1", title: "A", picture: "/api/design-items/d1/picture" }, { id: "d2", title: "B", picture: "https://x/y.png" }] } });
    expect([...p]).toEqual([["d1", "/api/design-items/d1/picture"]]);
  });

  it("a Ship card whose push failed offers no Ship it: Push again first, and Send back", () => {
    const ship = { ...base, kind: "ship", payload: { branch: "work", pr: null, failed: { code: "reconnect", reason: "Reconnect GitHub" } } };
    expect(pushAgainOf(ship)).toBe(true);
    expect(answerButtons(ship).map((b) => b.label)).toEqual(["Send back"]);
    const pushed = { ...ship, payload: { ...ship.payload, failed: null, pr: { number: 7, url: "https://github.com/o/r/pull/7" } } };
    expect(pushAgainOf(pushed)).toBe(false);
    expect(answerButtons(pushed).map((b) => b.label)).toEqual(["Ship it", "Send back"]);
    expect(pushAgainOf({ ...ship, kind: "result_to_review" })).toBe(false);
  });

  it("an answered card has Undo until its task is done or dropped", () => {
    expect(mayUndo({ ...base, state: "yes" })).toBe(true);
    expect(mayUndo({ ...base, state: "yes", closed: true })).toBe(false);
    expect(mayUndo(base)).toBe(false);
  });
});

describe("a question about a board", () => {
  const ask = (board: unknown, options = ["A · Sky Strata", "B · Light Bloom", "B, plus A's cloud strata in Conditions"]): Item =>
    ({ ...base, kind: "question", agent: { id: "n", name: "Nuvi", role: "Designer", face: null }, payload: { options, recommended: 2 }, board }) as Item;
  const proto = { ref: "EAR-1-B1", label: "EAR-1 · design", kind: "prototype", version: 1, screens: ["A · NOW", "A · Week", "A · Why 9?", "B · NOW", "B · Week", "B · Why 8?"] };

  it("each look's first screen over its answer; a mix has no screen of its own", () => {
    expect(looksOf(ask(proto))).toEqual([
      { option: "A · Sky Strata", suggested: false, screen: 1, screenTitle: "A · NOW" },
      { option: "B · Light Bloom", suggested: false, screen: 4, screenTitle: "B · NOW" },
    ]);
    expect(looksLine(ask(proto), 2)).toBe("Nuvi made 2 designs. Pick one.");
  });

  it("no looks when the screens don't say which is which, or there is one look, or no board", () => {
    expect(looksOf(ask({ ...proto, screens: ["Home", "Menu"] }))).toBeNull();
    expect(looksOf(ask({ ...proto, screens: ["A · NOW", "A · Week"] }))).toBeNull();
    expect(looksOf(ask({ ...proto, kind: "library" }))).toBeNull();
    expect(looksOf(ask(null))).toBeNull();
    expect(boardOfItem(ask({ ref: 7 }))).toBeNull();
    expect(boardOfItem(ask(proto))).toEqual(proto);
  });
});

describe("a plan that splits the work from the picked design", () => {
  it("its parts, each with its story and test criteria; one without them is left out", () => {
    const plan = { ...base, kind: "plan", payload: { steps: ["Split"], parts: [{ title: "Today", story: "As a hiker …", design: "EAR-1-B1 screens 1–2", api: null, tests: ["Golden hour shows"], who: "Feeni" }, { title: "Broken" }] } } as Item;
    expect(partsOf(plan)).toEqual([{ title: "Today", story: "As a hiker …", design: "EAR-1-B1 screens 1–2", api: null, tests: ["Golden hour shows"], who: "Feeni" }]);
    expect(partsOf({ ...base, kind: "plan", payload: { steps: ["a"] } } as Item)).toEqual([]);
  });
});

describe("an ask that points to where it's set (request_repo)", () => {
  it("a page in Weemuu only", () => {
    const ask = (link: unknown) => ({ ...base, kind: "question", payload: { options: ["Yes"], link } }) as Item;
    expect(linkOf(ask({ label: "Open earnest.io API", href: "/project.html?id=p1" }))).toEqual({ label: "Open earnest.io API", href: "/project.html?id=p1" });
    expect(linkOf(ask({ label: "x", href: "https://evil.example/" }))).toBeNull();
    expect(linkOf(ask({ label: "x", href: "javascript:alert(1)" }))).toBeNull();
    expect(linkOf(ask(null))).toBeNull();
  });
});
