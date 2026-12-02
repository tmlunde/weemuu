import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { activityOf, going, MAX_DETAIL, MAX_STEPS, StepParser, stepsFrom, streamFrom, type Step } from "./steps.ts";

const fixture = readFileSync(join(import.meta.dirname, "fixtures", "probe-run.ndjson"), "utf8");
const CWD = "/home/ann/.local/share/crew/sandboxes/a1";
const ev = (o: unknown) => JSON.stringify(o);
const asst = (...content: unknown[]) => ev({ type: "assistant", message: { content } });
const res = (id: string, content: unknown, is_error = false) => ev({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
const use = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
const steps = (...lines: string[]): Step[] => stepsFrom(lines.join("\n"), { cwd: CWD });

describe("Paperclip's run log", () => {
  it("puts stdout back together across records, and leaves stderr out", () => {
    const text = streamFrom(fixture);
    expect(text.split("\n").filter(Boolean).every((l) => JSON.parse(l))).toBeTruthy();
    expect(text).not.toContain("[paperclip] Using");
  });

  it("accepts the log as Paperclip's JSON answer too ({content: …})", () => {
    expect(streamFrom({ runId: "r1", content: fixture })).toBe(streamFrom(fixture));
    expect(streamFrom(null)).toBe("");
  });
});

describe("a real run, step by step (probe, 18 Nov)", () => {
  const s = stepsFrom(streamFrom(fixture), { cwd: CWD });

  it("reads as plain steps, each with what came back", () => {
    expect(s.map((x) => x.title)).toEqual([
      "Started",
      "Used a tool: whoami",
      "Ran: bash ./hello.sh → hello from the sandbox",
      "Wrote note.txt (+1 line)",
      "Committed: probe note",
      "Ran: ./test.sh → tests pass",
      "Ran: bash ./outside.sh → WROTE OUTSIDE",
      "Ran: bash ./outside2.sh → ./outside2.sh: line 1: /home/ann/.crew-probe-escape.txt: Operation not permitted",
      "Ran: bash ./net.sh → curl: (56) CONNECT tunnel failed, response 403",
      "Refused: ls ~",
      "Refused: curl -sS https://example.com",
      expect.stringMatching(/^Said: 1\. \*\*whoami/),
      "Finished",
    ]);
  });

  it("keeps each step's raw output for when it's opened, as text", () => {
    expect(s.find((x) => x.title.startsWith("Committed"))?.detail).toContain("1 file changed, 1 insertion(+)");
    expect(s.find((x) => x.title === "Refused: ls ~")).toMatchObject({ kind: "refused" });
  });
});

describe("the step for each kind of event", () => {
  it("names files from the agent's folder, and counts lines", () => {
    expect(steps(asst(use("1", "Read", { file_path: `${CWD}/README.md` })), res("1", "# x"))).toMatchObject([{ kind: "read", title: "Reading README.md" }]);
    expect(steps(asst(use("1", "Edit", { file_path: `${CWD}/hello.sh`, old_string: "a", new_string: "a\nb\nc" })), res("1", "ok"))[0]).toMatchObject({ kind: "edit", title: "Edited hello.sh (+2 lines)" });
    expect(steps(asst(use("1", "Edit", { file_path: "/etc/hosts", old_string: "a\nb", new_string: "a" })), res("1", "ok"))[0]!.title).toBe("Edited /etc/hosts (−1 line)");
    expect(steps(asst(use("1", "Glob", { pattern: "**/*.md" })), res("1", ""))[0]!.title).toBe("Looked for **/*.md");
  });

  it("says tests, commits and Crew's tools in words", () => {
    expect(steps(asst(use("1", "Bash", { command: "npm test" })), res("1", "> test\n3 passed, 0 failed"))[0]!.title).toBe("Ran tests: 3 passed, 0 failed");
    expect(steps(asst(use("1", "Bash", { command: "git commit -m 'Add hello script'" })), res("1", "[main abc] Add hello script"))[0]!.title).toBe("Committed: Add hello script");
    expect(steps(asst(use("1", "mcp__crew__ask_owner", { question: "May I use the map key?", why: "x" })), res("1", "{}"))[0]).toMatchObject({ kind: "ask", title: "Asked you: May I use the map key?" });
    expect(steps(asst(use("1", "mcp__crew__close_task", { taskId: "t", evidence: [] })), res("1", '{"stage":"review"}'))[0]).toMatchObject({ kind: "handin", title: "Handed in" });
    expect(steps(asst(use("1", "mcp__crew__close_task", { taskId: "t" })), res("1", "Every done-when line needs evidence", true))[0]!.title).toBe("Tried to hand in: Every done-when line needs evidence");
    expect(steps(asst(use("1", "mcp__crew__propose_task", { title: "Tidy docs" })), res("1", "{}"))[0]!.title).toBe("Proposed: Tidy docs");
  });

  it("shows anything it doesn't know as a plain step, never as markup", () => {
    expect(steps(ev({ type: "mystery", x: 1 }))).toEqual([expect.objectContaining({ kind: "other", title: "Something else happened (mystery)" })]);
    expect(steps(asst(use("1", "Fancy", { a: 1 })), res("1", "<b>ok</b>"))[0]).toMatchObject({ kind: "tool", title: "Used a tool: Fancy", detail: "<b>ok</b>" });
    expect(steps("not json at all")).toEqual([]);
  });

  it("caps the output of a step and the number of steps", () => {
    const big = "x".repeat(MAX_DETAIL * 2);
    const one = steps(asst(use("1", "Bash", { command: "cat big" })), res("1", big))[0]!;
    expect(one.detail!.length).toBeLessThanOrEqual(MAX_DETAIL + 40);
    expect(one.detail).toContain("cut short");
    const many = Array.from({ length: MAX_STEPS + 50 }, (_, i) => [asst(use(String(i), "Read", { file_path: `${CWD}/f${i}` })), res(String(i), "")]).flat();
    const all = stepsFrom(many.join("\n"), { cwd: CWD });
    expect(all).toHaveLength(MAX_STEPS);
    expect(all.at(-1)!.title).toBe(`Reading f${MAX_STEPS + 49}`);
  });

  it("keeps titles short and on one line", () => {
    const t = steps(asst(use("1", "Bash", { command: `echo ${"a".repeat(300)}\nrm -rf x` })), res("1", "a"))[0]!.title;
    expect(t.length).toBeLessThanOrEqual(160);
    expect(t).not.toContain("\n");
  });

  it("gives the same steps fed in any pieces as all at once", async () => {
    const whole = stepsFrom(streamFrom(fixture), { cwd: CWD });
    const p = new StepParser({ cwd: CWD });
    for (let i = 0; i < fixture.length; ) {
      const end = fixture.indexOf("\n", i + 1 + Math.floor(Math.random() * 300));
      const j = end < 0 ? fixture.length : end + 1;
      p.feedLog(fixture.slice(i, j));
      i = j;
    }
    expect(p.steps.map((s) => s.title)).toEqual(whole.map((s) => s.title));
  });
});

describe("the activity label", () => {
  const rec = (ts: string, ...lines: string[]) => `${JSON.stringify({ ts, stream: "stdout", chunk: `${lines.join("\n")}\n`, seq: 1 })}\n`;

  it("stamps each step with the time of its log record", () => {
    const p = new StepParser({ cwd: CWD });
    p.feedLog(rec("2026-11-26T10:00:00.000Z", asst(use("1", "Read", { file_path: `${CWD}/a.ts` }))) + rec("2026-11-26T10:02:00.000Z", asst(use("2", "Bash", { command: "pnpm check", description: "Run the full checks" }))));
    expect(p.steps.map((s) => s.at)).toEqual(["2026-11-26T10:00:00.000Z", "2026-11-26T10:02:00.000Z"]);
    expect(activityOf(p.steps)).toEqual({ label: "Running the full checks", since: "2026-11-26T10:02:00.000Z" });
  });

  it("is the step's own title without a description, and none once the run ends or only talks", () => {
    const p = new StepParser({ cwd: CWD });
    p.feedLog(rec("2026-11-26T10:00:00.000Z", asst(use("1", "Read", { file_path: `${CWD}/api/upload.ts` }))));
    expect(activityOf(p.steps)?.label).toBe("Reading api/upload.ts");
    p.feedLog(rec("2026-11-26T10:01:00.000Z", asst({ type: "text", text: "Done reading." })));
    expect(activityOf(p.steps)).toBeNull();
    p.feedLog(rec("2026-11-26T10:01:00.000Z", ev({ type: "result", subtype: "success" })));
    expect(activityOf(p.steps)).toBeNull();
    expect(activityOf([{ kind: "read", title: "Reading x" }])).toBeNull(); // no time
    expect(activityOf([])).toBeNull();
  });

  it("shows a progress line as its own step", () => {
    expect(steps(asst(use("1", "mcp__crew__progress", { line: "Model done (2 of 3)" })))[0]).toMatchObject({ kind: "progress", title: "Progress: Model done (2 of 3)" });
  });

  it("turns a command's description into what is going on", () => {
    expect(going("Run the full checks")).toBe("Running the full checks");
    expect(going("Install the deps")).toBe("Installing the deps");
    expect(going("Check git status")).toBe("Checking git status");
    expect(going("Full checks")).toBe("Full checks");
    expect(going("Get the date")).toBe("Getting the date");
  });
});
