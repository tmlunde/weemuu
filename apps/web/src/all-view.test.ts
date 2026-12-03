import { describe, expect, it } from "vitest";
import { allProjects, EXAMPLE_LINE, greeting, ownProjects, pickLine } from "./all-view.ts";
import type { QueueItem } from "./queue-view.ts";
import type { ProjectStatus } from "./status-line.ts";

const NOW = Date.parse("2026-11-25T09:30:00Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

const status = (s: Partial<ProjectStatus>): ProjectStatus => ({ doing: [], waiting: { count: 0, first: null }, lastDone: null, month: null, waitingItems: [], events: [], ...s });
const item = (id: string, kind: string, extra: Partial<QueueItem> = {}): QueueItem => ({ id, kind, agentId: "a1", taskId: "t1", title: `${kind} ${id}`, why: "Because.", status: "waiting", createdAt: ago(5), ...extra });

describe("greeting", () => {
  it.each([
    [6, "Good morning."],
    [11, "Good morning."],
    [12, "Good afternoon."],
    [17, "Good afternoon."],
    [18, "Good evening."],
    [2, "Good evening."],
  ])("at %i it says %s", (h, text) => expect(greeting(h)).toBe(text));
});

describe("All projects", () => {
  const projects = [
    { id: "earth", name: "earnest.io" },
    { id: "map", name: "Photon Map" },
    { id: "fish", name: "Print shop" },
    { id: "bok", name: "Bok" },
  ];
  const names = new Map([["a1", "Duuni"]]);

  it("sorts projects into moving and resting, saying who is on what", () => {
    const a = allProjects(
      projects,
      {
        earth: status({ doing: [{ taskId: "t", title: "Tide legend", agent: "Feeni", since: ago(12) }, { taskId: "u", title: "Tiles", agent: "Tellu", since: ago(3) }] }),
        map: status({ waiting: { count: 1, first: { itemId: "i1", title: "x" } } }),
        fish: status({ lastDone: { taskId: "d", title: "Lens model v2", at: ago(60 * 26) } }),
        bok: null,
      },
      [],
      names,
      NOW,
    );
    expect(a.moving.map((c) => [c.name, c.line, c.sub, c.href])).toEqual([["earnest.io", "Feeni is on: Tide legend", "For 12 min · 1 more task", "/conversations.html?id=earth"]]);
    expect(a.resting.map((c) => [c.name, c.line, c.sub])).toEqual([
      ["Photon Map", "Waits for you before it moves on.", ""],
      ["Print shop", "Last done: Lens model v2", "1 d ago"],
      ["Bok", "Weemuu couldn't read this project right now.", ""],
    ]);
  });

  it("puts every waiting item under Needs you, with its project, who asks, and a one-tap yes only where it needs no note", () => {
    const a = allProjects(
      projects,
      { earth: status({ waitingItems: [{ itemId: "r1", kind: "result_to_review", title: "t", at: ago(1) }] }), map: status({}), fish: status({}), bok: status({}) },
      [item("r1", "result_to_review"), item("p1", "proposal", { sourceId: "propose_task:t1" }), item("w1", "proposal", { sourceId: "watchdog:e" }), item("q1", "always_ask", { agentId: null })],
      names,
      NOW,
    );
    // The same yellow pill as Needs you: its word, and whether one press says yes through the one
    // answer route (part 6: the yes/no kinds) or opens the ask on Needs you.
    expect(a.needs.map((n) => [n.itemId, n.project, n.asker, n.pill.label, n.pill.quick, n.href])).toEqual([
      ["r1", "earnest.io", "Duuni", "Review", true, "/queue.html#all/r1"],
      ["p1", null, "Duuni", "Approve", true, "/queue.html#all/p1"],
      ["w1", null, "Duuni", "Approve", true, "/queue.html#all/w1"],
      ["q1", null, null, "Answer", false, "/queue.html#all/q1"],
    ]);
    expect(a.needs[0]!.question).toBe("Is this done?");
  });

  it("says it all in one line", () => {
    const one = allProjects(projects.slice(0, 1), { earth: status({ doing: [{ taskId: "t", title: "x", agent: null, since: ago(1) }] }) }, [item("r1", "stuck")], names, NOW);
    expect(one.summary).toBe("1 thing needs you. 1 project is moving.");
    const calm = allProjects(projects.slice(2), { fish: status({}), bok: status({}) }, [], names, NOW);
    expect(calm.summary).toBe("Nothing needs you. 2 projects are resting.");
    expect(allProjects([], {}, [], names, NOW).summary).toBe("Nothing needs you. There are no projects yet.");
  });

  it("Weemuu's example project rests last, says what it is, and isn't counted as one of the owner's", () => {
    const ex = { id: "wee", name: "Weemuu", example: true };
    const only = allProjects([ex], { wee: status({}) }, [], names, NOW);
    expect(only.summary).toBe("Nothing needs you. There are no projects yet.");
    expect(only.resting).toEqual([{ id: "wee", name: "Weemuu", href: expect.stringContaining("wee"), line: EXAMPLE_LINE, sub: "An example", agent: null, state: "An example" }]);
    const both = allProjects([ex, { id: "map", name: "Photon Map" }], { wee: status({}), map: status({}) }, [], names, NOW);
    expect(both.summary).toBe("Nothing needs you. 1 project is resting.");
    expect(both.resting.map((c) => c.id)).toEqual(["map", "wee"]);
    expect(ownProjects<{ id: string; name: string; example?: boolean }>([ex, { id: "map", name: "Photon Map" }]).map((p) => p.id)).toEqual(["map"]);
  });
  it("Your projects lists the moving first, then the resting, then the example, each in a few words", () => {
    const ex = { id: "wee", name: "Weemuu", example: true };
    const a = allProjects([{ id: "r", name: "Rest" }, { id: "m", name: "Move" }, ex], { r: status({}), m: status({ doing: [{ taskId: "t", title: "Tiles", agent: "Feeni", since: new Date(NOW).toISOString() }] }), wee: status({}) }, [], names, NOW);
    expect(a.rows.map((r) => [r.name, r.state])).toEqual([
      ["Move", "Feeni is on it"],
      ["Rest", "Resting"],
      ["Weemuu", "An example"],
    ]);
  });
});

describe("a question to pick from, on home", () => {
  it("says how many to pick from and which one the Weemuu suggests, not \"Is this OK?\"", () => {
    expect(pickLine({ kind: "question", options: ["A · Sky Strata", "B · Light Bloom", "B, plus A's cloud strata"], recommended: 2 }, "Nuvi")).toBe("Pick one of 3. Nuvi suggests: B, plus A's cloud strata.");
    expect(pickLine({ kind: "question", options: ["a", "b"], recommended: null }, "Nuvi")).toBe("Pick one of 2.");
    expect(pickLine({ kind: "question", options: [], recommended: null }, "Nuvi")).toBeNull();
    expect(pickLine({ kind: "access", options: ["a", "b"] }, "Nuvi")).toBeNull();
  });
});
