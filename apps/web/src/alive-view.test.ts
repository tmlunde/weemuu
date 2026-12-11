import { describe, expect, it } from "vitest";
import { ageWords, aliveOf, aliveTaskOf, askLine, diffOf, floorOf, liveOf, MAX_NUDGES, mateLine, mateOf, partAlive, QUIET_MS, snapOf, STALL_MS, trailState, WATCHDOG_MS, type AliveTask, type LiveActivity, type Snap } from "./alive-view.ts";

const NOW = Date.parse("2026-12-08T10:40:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const t = (o: Partial<AliveTask> = {}): AliveTask => ({
  id: "1",
  name: "EAR-1.2",
  title: "Weather tiles layer",
  agent: "Kiko",
  agentId: "kiko",
  goal: "",
  stage: "working",
  doneWhen: [],
  limits: [],
  stuck: null,
  note: null,
  sentBack: false,
  proof: null,
  updatedAt: ago(MIN),
  step: "build",
  running: false,
  turnDue: false,
  inLine: false,
  asks: 0,
  askKinds: [],
  paused: false,
  forOwner: false,
  nudges: 0,
  quietSince: ago(2 * MIN),
  live: null,
  ...o,
});
const live = (o: Partial<LiveActivity> = {}): LiveActivity => ({ phase: "tool", kind: "read", what: "Reading src/cache.ts", startedAt: ago(10 * MIN), stepAt: ago(60_000), lastAt: ago(10_000), open: false, test: null, ...o });
const run = (l: Partial<LiveActivity> | null = {}, o: Partial<AliveTask> = {}) => t({ running: true, live: l === null ? null : live(l), ...o });

describe("the state table, row by row", () => {
  it("working · reading: running, its latest step reads or searches; the face reads and sways", () => {
    expect(aliveOf(run({ kind: "read" }), NOW)).toMatchObject({ state: "read", face: "read", motion: "read", dim: 0, line: "Reading src/cache.ts · 1 min", you: false, running: true });
  });

  it("working · writing code: an edit or a write, or its words streaming", () => {
    expect(aliveOf(run({ kind: "write", what: "Editing src/tiles.ts", stepAt: ago(40_000) }), NOW)).toMatchObject({ state: "write", face: "write", motion: "write", line: "Editing src/tiles.ts · 40 s" });
    expect(aliveOf(run({ phase: "writing", kind: "think", what: "Thinking", stepAt: ago(5_000) }), NOW)).toMatchObject({ state: "write", face: "write", line: "Writing · 5 s" });
  });

  it("working · running tests: reads, leans in; when they finished, how they went, never guessed", () => {
    expect(aliveOf(run({ kind: "tests", what: "Running the tests", open: true, stepAt: ago(20_000) }), NOW)).toMatchObject({ state: "test", face: "read", motion: "test", line: "Running the tests · 20 s" });
    expect(aliveOf(run({ kind: "tests", open: false, test: { outcome: "failed", at: ago(5_000) } }), NOW)).toMatchObject({ state: "test", line: "Tests failed" });
    expect(aliveOf(run({ kind: "tests", open: false, test: { outcome: "passed", at: ago(5_000) } }), NOW)).toMatchObject({ state: "test", line: "Tests passed" });
  });

  it("working · looking at screens", () => {
    expect(aliveOf(run({ kind: "look", what: "Looking at screens: /forecast, phone" }), NOW)).toMatchObject({ state: "look", face: "read", motion: "look", line: "Looking at screens: /forecast, phone · 1 min" });
  });

  it("working · thinking: no step yet, or words between steps; a plain command thinks too, its words say the command", () => {
    expect(aliveOf(run({ phase: "thinking", kind: "think", what: "Thinking", stepAt: ago(30_000) }), NOW)).toMatchObject({ state: "think", face: "think", motion: "think", line: "Thinking · 30 s" });
    expect(aliveOf(run({ kind: "run", what: "Running git status" }), NOW)).toMatchObject({ state: "run", face: "think", motion: "think", line: "Running git status · 1 min", word: "running a command" });
  });

  it("a run is open but nothing says what it does: the face thinks, it never pretends to type", () => {
    expect(aliveOf(run(null), NOW)).toMatchObject({ state: "think", face: "think", line: "Working", running: true });
  });

  it("thinking, quiet: nothing out for 3 min and no call waiting; at 3 min, not before", () => {
    expect(aliveOf(run({ kind: "write", lastAt: ago(QUIET_MS - 1000) }), NOW).state).toBe("write");
    expect(aliveOf(run({ kind: "write", lastAt: ago(QUIET_MS) }), NOW)).toMatchObject({ state: "quiet", face: "think", motion: "quiet", line: "Thinking · quiet 3 min" });
    expect(aliveOf(run({ kind: "read", lastAt: ago(6 * MIN) }), NOW).line).toBe("Thinking · quiet 6 min");
    // A command still running isn't quiet: it is that command, for as long as it runs.
    expect(aliveOf(run({ kind: "tests", open: true, stepAt: ago(5 * MIN), lastAt: ago(5 * MIN) }), NOW)).toMatchObject({ state: "test", line: "Running the tests · 5 min" });
  });

  it("the watchdog's 45 min: still quiet while the run is open; Stopped once the watchdog stopped it", () => {
    expect(aliveOf(run({ lastAt: ago(WATCHDOG_MS) }), NOW)).toMatchObject({ state: "quiet", line: "Thinking · quiet 45 min" });
    expect(aliveOf(t({ stuck: { reason: "Stopped: no progress for 45 min", note: null, code: "stuck" }, lastRun: { status: "stopped", endedAt: ago(MIN) } }), NOW)).toMatchObject({ state: "stopped", face: "surprised", motion: "", line: "Stopped: no progress for 45 min", broken: true, you: false });
  });

  it("between turns: doing, nothing running, asked or due, quiet up to 15 min, still", () => {
    expect(aliveOf(t({ quietSince: ago(2 * MIN) }), NOW)).toMatchObject({ state: "between", face: "idle", motion: "", line: "Between turns · 2 min", running: false });
    expect(aliveOf(t({ quietSince: ago(STALL_MS) }), NOW).state).toBe("between");
  });

  it("stood still: quiet past the gate's 15 min, with its nudges 1 and 2 of 2", () => {
    expect(aliveOf(t({ quietSince: ago(STALL_MS + 1000) }), NOW)).toMatchObject({ state: "stood", face: "idle", motion: "", line: "Stood still 15 min" });
    expect(aliveOf(t({ quietSince: ago(16 * MIN), nudges: 1 }), NOW).line).toBe("Stood still 16 min · nudged, 1 of 2");
    expect(aliveOf(t({ quietSince: ago(16 * MIN), nudges: MAX_NUDGES }), NOW).line).toBe("Stood still 16 min · nudged, 2 of 2");
    // The gate never stalls a task at Ship.
    expect(aliveOf(t({ quietSince: ago(30 * MIN), step: "ship" }), NOW).state).toBe("between");
  });

  it("after two nudges the gate asks the owner: then it waits for you", () => {
    expect(aliveOf(t({ quietSince: ago(20 * MIN), nudges: 2, asks: 1, askKinds: ["question"] }), NOW)).toMatchObject({ state: "you", face: "needs", line: "A question waits for you", you: true });
  });

  it("waits for you: an ask in its kind's words, a hand-in, a proposal; the yellow, no motion", () => {
    expect(aliveOf(t({ asks: 1, askKinds: ["plan"] }), NOW)).toMatchObject({ state: "you", face: "needs", motion: "", line: "Plan waits for your OK", you: true, running: false });
    expect(aliveOf(t({ asks: 2, askKinds: ["design_pick", "access"] }), NOW).line).toBe("Design waits for your pick · 2 asks");
    expect(aliveOf(t({ stage: "review", step: "ship" }), NOW).line).toBe("Hand-in waits for your Ship yes");
    expect(aliveOf(t({ stage: "review", step: "verify" }), NOW).line).toBe("Hand-in waits for your look");
    expect(aliveOf(t({ stage: "proposed" }), NOW).line).toBe("Waits for your yes");
  });

  it("waits for you beats paused, running and stopped: it is the owner's turn", () => {
    expect(aliveOf(t({ asks: 1, askKinds: ["access"], paused: true }), NOW).state).toBe("you");
    expect(aliveOf(run({ kind: "write" }, { asks: 1, askKinds: ["access"] }), NOW)).toMatchObject({ state: "you", motion: "", line: "Waits for your Allow" });
    expect(aliveOf(t({ asks: 1, askKinds: ["stopped"], stuck: { reason: "Stopped: its run failed", note: null, code: "failed" } }), NOW)).toMatchObject({ state: "you", line: "Stopped: it asks what to try", broken: false });
  });

  it("waits for another part: not started, its part not handed in; it starts after it", () => {
    expect(aliveOf(t({ stage: "approved", waitsFor: { name: "EAR-1.2", handedIn: false }, turnDue: true, inLine: true }), NOW)).toMatchObject({ state: "after", face: "idle", dim: 2, line: "Starts after EAR-1.2" });
    expect(aliveOf(t({ stage: "approved", waitsFor: { name: "EAR-1.2", handedIn: true }, turnDue: true, inLine: true }), NOW).state).toBe("inline");
  });

  it("in line: owed its turn, its Weemuu busy on another task, named", () => {
    const busy = t({ id: "9", name: "EAR-1.5", agentId: "kooti", agent: "Kooti", running: true });
    const mine = t({ name: "EAR-5", agentId: "kooti", agent: "Kooti", stage: "approved", turnDue: true, inLine: true });
    expect(aliveOf(mine, NOW, [busy, mine])).toMatchObject({ state: "inline", face: "idle", dim: 2, line: "In line: Kooti is on EAR-1.5", running: false });
    expect(aliveOf(mine, NOW, [mine]).line).toBe("In line for Kooti");
    // A doing task whose new holder's turn is owed waits in that holder's line too.
    expect(aliveOf(t({ name: "EAR-1.2", agentId: "kooti", agent: "Kooti", turnDue: true }), NOW, [busy]).line).toBe("In line: Kooti is on EAR-1.5");
  });

  it("in line vs not started: only a task owed its turn is in line", () => {
    expect(aliveOf(t({ stage: "approved", turnDue: false, inLine: false }), NOW)).toMatchObject({ state: "todo", face: "idle", dim: 1, line: "Not started" });
    expect(aliveOf(t({ stage: "approved", turnDue: true, inLine: true }), NOW).state).toBe("inline");
  });

  it("stopped: a restart, a failure, the watchdog's loop; still, broken ink, not yellow", () => {
    for (const [code, reason] of [["lost", "Stopped: the server restarted"], ["failed", "Stopped: its run failed"], ["looping", "Stopped: the same step 6 times"], ["time_limit", "Stopped: it ran past its time limit"]]) {
      expect(aliveOf(t({ stuck: { reason: reason!, note: null, code: code! } }), NOW)).toMatchObject({ state: "stopped", face: "surprised", motion: "", line: reason, broken: true, you: false });
    }
    // An older server's stuck stage says it the same way.
    expect(aliveOf(t({ stage: "stuck", stuck: { reason: "Sent back 2 times", note: null } }), NOW).state).toBe("stopped");
  });

  it("handed in / done: a done part, happy, dim, still", () => {
    expect(aliveOf(t({ stage: "done", shipsWith: "EAR-1", parent: "EAR-1" }), NOW)).toMatchObject({ state: "done", face: "happy", dim: 1, motion: "", line: "Built, ships with the task" });
    expect(partAlive({ name: "EAR-1.1", title: "Shell", step: "build", done: true, agent: "Kiko" })).toMatchObject({ state: "done", line: "Built, ships with the task" });
  });

  it("paused: asleep, dim, beats running, stopped, in line, not started and stood still", () => {
    expect(aliveOf(t({ paused: true }), NOW)).toMatchObject({ state: "paused", face: "asleep", dim: 1, motion: "", line: "Paused by you" });
    expect(aliveOf(run({ kind: "write" }, { paused: true }), NOW).state).toBe("paused");
    expect(aliveOf(t({ paused: true, stuck: { reason: "Stopped: the server restarted", note: null, code: "lost" } }), NOW).state).toBe("paused");
    expect(aliveOf(t({ paused: true, stage: "approved", turnDue: true, inLine: true }), NOW).state).toBe("paused");
    expect(aliveOf(t({ paused: true, quietSince: ago(40 * MIN) }), NOW).state).toBe("paused");
  });

  it("shipping: the brand Weemuu watches the checks, not the holder; beats waits for you and paused", () => {
    expect(aliveOf(t({ stage: "review", shipping: true, shippingWhy: "ci_pending", paused: true }), NOW)).toMatchObject({ state: "ship", face: "read", motion: "read", brand: true, you: false, line: "Shipping: checks running" });
    expect(aliveOf(t({ stage: "review", shipping: true, shippingWhy: "github_down" }), NOW).line).toBe("Shipping: waiting for GitHub");
  });

  it("a part for you: no Weemuu's face, the You chip, the yellow", () => {
    expect(aliveOf(t({ forOwner: true, agent: "You", agentId: null, title: "Point app.earnest.io at the server" }), NOW)).toMatchObject({ state: "forYou", face: null, you: true, line: "For you: Point app.earnest.io at the server" });
    expect(partAlive({ name: "EAR-1.4", title: "DNS", step: "build", done: false, agent: null, forOwner: true })).toMatchObject({ state: "forYou", you: true });
  });

  it("a whole task waiting for its parts: no face, how its parts are doing", () => {
    const whole = t({ name: "EAR-1", agent: null, agentId: null, parts: [{ name: "EAR-1.1", title: "a", step: "build", done: true, agent: "Kiko" }, { name: "EAR-1.2", title: "b", step: "build", done: false, agent: "Kiko" }, { name: "EAR-1.3", title: "c", step: "build", done: false, agent: "Nuvi" }] });
    const rows = [t({ name: "EAR-1.2", running: true }), t({ name: "EAR-1.3", running: false })];
    expect(aliveOf(whole, NOW, rows)).toMatchObject({ state: "parts", face: null, line: "3 parts · 1 working · 1 in" });
  });

  it("nothing still moves, and nothing not running moves", () => {
    const still = [t(), t({ stage: "approved" }), t({ asks: 1 }), t({ paused: true }), t({ stage: "done", parent: "EAR-1" }), t({ quietSince: ago(20 * MIN) }), t({ stuck: { reason: "x", note: null, code: "lost" } }), t({ stage: "approved", turnDue: true })];
    for (const x of still) expect(aliveOf(x, NOW)).toMatchObject({ motion: "", running: false });
  });
});

describe("words", () => {
  it("ages", () => {
    expect(ageWords(0)).toBe("0 s");
    expect(ageWords(59_999)).toBe("59 s");
    expect(ageWords(60_000)).toBe("1 min");
    expect(ageWords(59 * MIN)).toBe("59 min");
    expect(ageWords(60 * MIN)).toBe("1 h");
    expect(ageWords(48 * 60 * MIN)).toBe("2 d");
  });

  it("an ask from an older server with no kinds is counted", () => {
    expect(askLine({ asks: 1, stage: "working", step: "build" })).toBe("An ask waits for you");
    expect(askLine({ asks: 3, stage: "working", step: "build" })).toBe("3 asks wait for you");
    // At Ship the server's words: what blocks it, or where it stands; never a yes no card asks for.
    expect(askLine({ asks: 1, askKinds: ["question"], stage: "review", step: "ship", ship: { kind: "blocked", words: "lumen-api's project isn't at Work or Ship." } })).toBe("Blocked: lumen-api's project isn't at Work or Ship.");
    expect(askLine({ asks: 0, stage: "review", step: "ship", ship: { kind: "yes", words: "Ready: earnestio-app #4 waits for your Ship yes" } })).toBe("Ready: earnestio-app #4 waits for your Ship yes");
  });
});

describe("the floor", () => {
  const team = [
    { agentId: "kooti", name: "Kooti", role: "tester", roleWord: "Tester" },
    { agentId: "duuni", name: "Duuni", role: "tech_lead", roleWord: "Tech Lead" },
    { agentId: "kiko", name: "Kiko", role: "engineer", roleWord: "Engineer" },
    { agentId: "nuvi", name: "Nuvi", role: "engineer", roleWord: "Engineer" },
    { agentId: "tellu", name: "Tellu", role: "engineer", roleWord: "Engineer" },
    { agentId: "vakki", name: "Vakki", role: "ops", roleWord: "Ops", paused: true },
    { agentId: "ordo", name: "Ordo", role: "writer", roleWord: "Writer" },
  ];
  const tasks = [
    t({ id: "a", name: "EAR-2", agentId: "duuni", agent: "Duuni", asks: 1, askKinds: ["plan"] }),
    t({ id: "b", name: "EAR-1.2", agentId: "kiko", running: true, live: live({ kind: "write" }) }),
    t({ id: "c", name: "EAR-1.5", agentId: "kooti", agent: "Kooti", running: true, live: live({ lastAt: ago(6 * MIN) }) }),
    t({ id: "d", name: "EAR-5", agentId: "kooti", agent: "Kooti", stage: "approved", turnDue: true, inLine: true }),
    t({ id: "e", name: "EAR-8", agentId: "nuvi", agent: "Nuvi", stuck: { reason: "Stopped: no progress for 45 min", note: null, code: "stuck" } }),
    t({ id: "f", name: "EAR-1.6", agentId: "tellu", agent: "Tellu", quietSince: ago(16 * MIN), nudges: 1 }),
    t({ id: "g", name: "EAR-1.4", agentId: null, agent: "You", forOwner: true }),
    t({ id: "h", name: "EAR-4", agentId: "ordo", agent: "Ordo", stage: "approved" }),
  ];

  it("one face per Weemuu in a stable order (by role, then as hired), each what it does now across its tasks", () => {
    const f = floorOf(team, tasks, NOW);
    expect(f.mates.map((m) => m.name)).toEqual(["Duuni", "Kiko", "Nuvi", "Tellu", "Kooti", "Ordo", "Vakki"]);
    expect(f.mates.map((m) => [m.name, m.word, m.ref])).toEqual([
      ["Duuni", "waits for you", "EAR-2"],
      ["Kiko", "writing", "EAR-1.2"],
      ["Nuvi", "stopped", null],
      ["Tellu", "stood still", null],
      // Its run first: Kooti is on EAR-1.5, though EAR-5 waits in its line.
      ["Kooti", "thinking, quiet", "EAR-1.5"],
      ["Ordo", "not started", null],
      ["Vakki", "paused", null],
    ]);
    expect(f.mates.find((m) => m.name === "Duuni")).toMatchObject({ face: "needs", you: true });
    expect(f.mates.find((m) => m.name === "Ordo")).toMatchObject({ rest: true, dim: 1 });
    expect(f.mates.find((m) => m.name === "Nuvi")?.target).toBe("EAR-8");
  });

  it("one sentence, the owner's turn first", () => {
    const f = floorOf(team, tasks, NOW);
    expect(f.you).toBe("Duuni waits for you, and a part is yours.");
    expect(f.rest).toBe("Kiko and Kooti are at work; Nuvi stopped and Tellu stood still.");
    const calm = floorOf(team.slice(0, 3), [t({ agentId: "kiko", running: true }), t({ id: "x", name: "EAR-5", agentId: "kooti", agent: "Kooti", stage: "approved", turnDue: true, waitsFor: { name: "EAR-1.2", handedIn: false } })], NOW);
    expect(calm).toMatchObject({ you: "", rest: "Kiko is at work, Kooti in line." });
    expect(floorOf(team.slice(0, 1), [], NOW)).toMatchObject({ you: "", rest: "Nobody is at work." });
  });

  it("a Team row's line: the task it is on and what it does, else its state and task; nothing for free or paused", () => {
    const f = floorOf(team, tasks, NOW);
    const by = (n: string) => mateLine(f.mates.find((m) => m.name === n)!);
    expect([by("Kiko"), by("Duuni"), by("Nuvi"), by("Tellu"), by("Ordo"), by("Vakki")]).toEqual(["On EAR-1.2 · writing", "On EAR-2 · waits for you", "Stopped · EAR-8", "Stood still · EAR-1.6", "Not started · EAR-4", null]);
    expect(mateLine(mateOf(team[6]!, [], NOW))).toBeNull();
  });

  it("a Weemuu with nothing is free; paused with nothing is paused", () => {
    expect(mateOf(team[6]!, [], NOW)).toMatchObject({ state: "free", word: "free", face: "idle", rest: true, ref: null });
    expect(mateOf(team[5]!, [], NOW)).toMatchObject({ state: "paused", word: "paused", face: "asleep" });
  });
});

describe("what changed between two polls", () => {
  const snap = (o: Partial<Snap> = {}): Snap => ({ step: "build", agentId: "kiko", state: "write", you: false, testAt: null, ...o });
  const m = (o: Record<string, Snap>) => new Map(Object.entries(o));

  it("nothing on the first poll", () => {
    expect(diffOf(null, m({ "EAR-1": snap() }))).toEqual([]);
  });

  it("a new card arrives; a card changes column; a part passes to a new holder", () => {
    expect(diffOf(m({}), m({ "EAR-9": snap() }))).toEqual([{ ref: "EAR-9", kind: "arrive" }]);
    expect(diffOf(m({ "EAR-2": snap({ step: "plan", state: "you", you: true }) }), m({ "EAR-2": snap({ step: "build", state: "read" }) }))).toEqual([{ ref: "EAR-2", kind: "move" }, { ref: "EAR-2", kind: "wake" }]);
    expect(diffOf(m({ "EAR-1.2": snap() }), m({ "EAR-1.2": snap({ agentId: "kooti", state: "inline" }) }))).toEqual([{ ref: "EAR-1.2", kind: "pass" }]);
  });

  it("it becomes yours, it stops, it is handed in, it wakes", () => {
    expect(diffOf(m({ a: snap() }), m({ a: snap({ state: "you", you: true }) }))).toEqual([{ ref: "a", kind: "yours" }]);
    expect(diffOf(m({ a: snap({ state: "between" }) }), m({ a: snap({ state: "stopped" }) }))).toEqual([{ ref: "a", kind: "stopped" }]);
    expect(diffOf(m({ a: snap() }), m({ a: snap({ state: "done" }) }))).toEqual([{ ref: "a", kind: "done" }]);
    expect(diffOf(m({ a: snap({ state: "after" }) }), m({ a: snap({ state: "read" }) }))).toEqual([{ ref: "a", kind: "wake" }]);
    expect(diffOf(m({ a: snap({ state: "read" }) }), m({ a: snap({ state: "write" }) }))).toEqual([]);
  });

  it("a test run failed: once, by its time", () => {
    const failed = t({ running: true, live: live({ kind: "tests", test: { outcome: "failed", at: ago(1000) } }) });
    const s1 = snapOf(failed, aliveOf(failed, NOW), "build");
    expect(s1.testAt).toBe(ago(1000));
    expect(diffOf(m({ a: snap() }), m({ a: s1 }))).toEqual([{ ref: "a", kind: "testFailed" }]);
    expect(diffOf(m({ a: s1 }), m({ a: s1 }))).toEqual([]);
    const passed = t({ running: true, live: live({ kind: "tests", test: { outcome: "passed", at: ago(1000) } }) });
    expect(snapOf(passed, aliveOf(passed, NOW), "build").testAt).toBeNull();
  });
});

describe("the new fields, checked", () => {
  it("a live activity of the right shape, else none", () => {
    expect(liveOf(live())).toEqual(live());
    expect(liveOf({ ...live(), kind: "dance" })).toBeNull();
    expect(liveOf({ ...live(), test: { outcome: "maybe", at: "x" } })?.test).toBeNull();
    expect(liveOf(null)).toBeNull();
  });

  it("a field of the wrong shape is left out, never trusted", () => {
    const r = aliveTaskOf({ id: "1", paused: "yes", nudges: "2", askKinds: [1], live: { kind: "x" }, quietSince: 5, forOwner: true });
    expect(r).toEqual({ id: "1", live: null, forOwner: true });
  });
});

describe("the task page's face, from the live trail", () => {
  const step = (tool: string, arg: string, ok: boolean | null = null, id = "1") => ({ t: "step" as const, id, tool, arg, result: ok === null ? null : "x", ok });
  it("each step's kind, as the server reads it", () => {
    expect(trailState([step("Read", "src/cache.ts")])).toMatchObject({ state: "read", word: "reading", failed: false });
    expect(trailState([step("Grep", "indexedDB")])?.state).toBe("read");
    expect(trailState([step("Edit", "src/cache.ts")])).toMatchObject({ state: "write", word: "writing" });
    expect(trailState([step("Bash", "cd app && pnpm vitest cache")])).toMatchObject({ state: "test", word: "running tests" });
    expect(trailState([step("Bash", "look --phone /forecast")])).toMatchObject({ state: "look", word: "looking at screens" });
    expect(trailState([step("Bash", "git status")])).toMatchObject({ state: "run" });
    expect(trailState([step("Read", "a"), { t: "say", text: "The quota check runs first" }])).toMatchObject({ state: "think", word: "thinking" });
    expect(trailState([])).toBeNull();
  });

  it("a failed test run is a surprise; a passed one isn't", () => {
    expect(trailState([step("Bash", "pnpm test", false)])).toMatchObject({ state: "test", failed: true });
    expect(trailState([step("Bash", "pnpm test", true)])).toMatchObject({ state: "test", failed: false });
    expect(trailState([step("Bash", "git push", false)])).toMatchObject({ state: "run", failed: false });
  });

  it("a new key for each new item and each result", () => {
    const a = trailState([step("Bash", "pnpm test")])!.key;
    const b = trailState([step("Bash", "pnpm test", false)])!.key;
    expect(a).not.toBe(b);
  });
});
