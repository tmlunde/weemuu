import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SAFETY_FILES, SAFETY_RULES, summarize, table, type JsonReport } from "./safety.ts";

/** The watchdog rule's files: each passes once in allPassing(). */
const WATCHDOG_FILES = SAFETY_RULES.find((r) => r.rule === "Watchdog")!.files.length;

const root = join(import.meta.dirname, "../..");

/** A report where every safety file ran one passing test. */
function allPassing(): JsonReport {
  return { testResults: SAFETY_FILES.map((f) => ({ name: join(root, f), status: "passed", assertionResults: [{ status: "passed", fullName: `${f} works` }] })) };
}

describe("safety-rule suite", () => {
  it("lists only files that exist", () => {
    for (const f of SAFETY_FILES) expect(existsSync(join(root, f)), f).toBe(true);
  });

  it("lists every test file in each rule's folder, so a new one can't be left out", () => {
    for (const r of SAFETY_RULES) {
      for (const dir of r.dirs) {
        const tests = readdirSync(join(root, dir)).filter((f) => f.endsWith(".test.ts"));
        for (const t of tests) expect(r.files, `${r.rule}: ${dir}/${t}`).toContain(`${dir}/${t}`);
      }
    }
  });

  it("covers the runner, the broker, the gate, the watchdog, Needs you and sign-in", () => {
    for (const f of ["runs/runner.db.test.ts", "broker/ssh.db.test.ts", "lean/work-flow.db.test.ts", "lean/watchdog.db.test.ts", "lean/item-routes.db.test.ts", "lean/who-may.test.ts", "lean/access.db.test.ts"]) expect(SAFETY_FILES).toContain(`apps/crew-server/src/${f}`);
  });

  it("passes when every test ran and passed", () => {
    const s = summarize(allPassing(), root);
    expect(s.ok).toBe(true);
    expect(s.problems).toEqual([]);
    expect(s.rules.find((r) => r.rule === "Watchdog")).toMatchObject({ passed: WATCHDOG_FILES, failed: 0, skipped: 0 });
  });

  it("fails when a database test skipped, for example because CREW_TEST_DATABASE_URL was missing", () => {
    const report = allPassing();
    const db = report.testResults.find((t) => t.name.endsWith("lean/watchdog.db.test.ts"))!;
    db.status = "skipped";
    db.assertionResults = [{ status: "skipped", fullName: "the lean watchdog stops a stuck run" }];
    const s = summarize(report, root);
    expect(s.ok).toBe(false);
    expect(s.problems).toEqual(["apps/crew-server/src/lean/watchdog.db.test.ts: skipped: the lean watchdog stops a stuck run"]);
    expect(table(s.rules)).toContain(`| ❌ Watchdog | ${WATCHDOG_FILES - 1} | 0 | 1 |`);
  });

  it("fails when a file didn't run, or failed to load", () => {
    const report = allPassing();
    report.testResults = report.testResults.filter((t) => !t.name.endsWith("broker/ssh.db.test.ts"));
    const gate = report.testResults.find((t) => t.name.endsWith("lean/work-flow.db.test.ts"))!;
    gate.status = "failed";
    gate.message = "Cannot find module";
    gate.assertionResults = [];
    const s = summarize(report, root);
    expect(s.ok).toBe(false);
    expect(s.problems).toEqual([
      "apps/crew-server/src/broker/ssh.db.test.ts: did not run",
      "apps/crew-server/src/lean/work-flow.db.test.ts: failed to load: Cannot find module",
    ]);
  });

  it("counts failures and todos as not passing", () => {
    const report = allPassing();
    report.testResults[0]!.assertionResults.push({ status: "failed", fullName: "x" }, { status: "todo", fullName: "y" });
    const s = summarize(report, root);
    expect(s.rules[0]).toMatchObject({ passed: SAFETY_RULES[0]!.files.length, failed: 1, skipped: 1 });
    expect(s.ok).toBe(false);
  });
});
