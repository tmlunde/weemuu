import { describe, expect, it } from "vitest";
import { shipState } from "./ship-state.ts";
import type { HandInView, TaskView } from "./work.ts";

const h = (repo: string, o: Partial<HandInView> = {}): HandInView => ({ id: repo, at: "2026-12-09T09:00:00.000Z", branch: "b", commit: "a".repeat(40), repo, files: [], moreFiles: false, report: { changed: "", howToCheck: "" }, pushedBranch: null, pr: null, failed: null, mergedAt: null, ...o }) as HandInView;
const task = (o: Partial<TaskView>) => ({ state: "review", step: "ship", parent: null, trial: false, handIn: null, others: [], setup: null, ...o }) as Pick<TaskView, "state" | "step" | "parent" | "trial" | "handIn" | "others" | "setup">;
const pr = (n: number) => ({ pr: { number: n, url: `https://github.com/x/y/pull/${n}` } });

describe("shipState", () => {
  it("ready: all pushed with their pull requests, the owner's Ship yes", () => {
    expect(shipState(task({ handIn: h("t/earnestio-app", pr(4)), others: [h("t/earnestio-userbackend", pr(1))] }), { shipYes: false })).toEqual({ kind: "yes", words: "Ready: earnestio-userbackend #1 and earnestio-app #4 wait for your Ship yes" });
  });
  it("blocked: the first thing only the owner can put right, in its own words, with its fix", () => {
    const off = h("t/lumen-api", { failed: { code: "switch_off", reason: "t/lumen-api's project isn't at Work or Ship, so Weemuu doesn't push it.", at: "", tries: 1 } });
    expect(shipState(task({ handIn: h("t/earnestio-app", pr(4)), others: [off] }), { shipYes: false })).toEqual({ kind: "blocked", words: "t/lumen-api's project isn't at Work or Ship, so Weemuu doesn't push it.", fix: "raise_level", repo: "t/lumen-api" });
    expect(shipState(task({ handIn: h("t/earnestio-app") }), { shipYes: true })).toMatchObject({ kind: "blocked", fix: "push_again", words: "earnestio-app isn't pushed yet" });
    expect(shipState(task({ handIn: h("t/earnestio-app", { ...pr(4), failed: { code: "no_ci", reason: "No CI.", at: "", tries: 1 } }) }), { shipYes: true })).toMatchObject({ kind: "blocked", fix: "check_how" });
  });
  it("shipping after the yes while checks run; handing in the rest; live; shipped", () => {
    expect(shipState(task({ handIn: h("t/a", { ...pr(4), failed: { code: "ci_pending", reason: "CI runs on a#4.", at: "", tries: 1 } }) }), { shipYes: true })).toEqual({ kind: "shipping", words: "Shipping: CI runs on a#4." });
    expect(shipState(task({ state: "doing", handIn: h("t/a", pr(4)) }), { shipYes: false })).toMatchObject({ kind: "hand_in" });
    expect(shipState(task({ state: "doing", handIn: h("t/a", { ...pr(4), mergedAt: "x" }), setup: { site: { url: "https://app.earnest.io/" } } as TaskView["setup"] }), { shipYes: true })).toEqual({ kind: "live", words: "Merged; checking it live at https://app.earnest.io/" });
    expect(shipState(task({ state: "done", handIn: h("t/a", { ...pr(4), mergedAt: "x" }), others: [] }), { shipYes: false })).toEqual({ kind: "shipped", words: "Shipped: a #4 merged" });
  });
  it("none for a part, a trial, or a task not at Ship", () => {
    expect(shipState(task({ parent: { ref: "X-1" } as TaskView["parent"], handIn: h("t/a") }), { shipYes: false })).toBeNull();
    expect(shipState(task({ step: "build", state: "doing", handIn: h("t/a") }), { shipYes: false })).toBeNull();
    // At Work the owner looks (result_to_review); nothing pushed (close_task) has no Ship.
    expect(shipState({ ...task({ handIn: h("t/a", pr(4)) }), project: { access: "work" } }, { shipYes: false })).toBeNull();
    expect(shipState(task({ handIn: h("t/a", { commit: null }) }), { shipYes: false })).toBeNull();
  });
  it("merged on Amplify: its build first (waiting, running), a failed one the owner's card, then the live check", () => {
    const merged = { state: "doing" as const, handIn: h("t/earnestio-app", { ...pr(4), mergedAt: "x" }), setup: { site: { url: "https://app.earnest.io/" } } as TaskView["setup"] };
    const a = (status: NonNullable<TaskView["amplify"]>["status"], jobId: string | null = "12") => ({ ...merged, amplify: { status, jobId, appName: "earnestio-app", branch: "main", site: { url: "https://app.earnest.io/", host: "AWS Amplify" } } });
    expect(shipState(task(a("waiting", null)), { shipYes: true })).toEqual({ kind: "live", words: "Merged; waiting for Amplify to start the build of earnestio-app" });
    expect(shipState(task(a("running")), { shipYes: true })).toEqual({ kind: "live", words: "Deploying on Amplify (build 12 running)" });
    expect(shipState(task(a("failed")), { shipYes: true })).toEqual({ kind: "blocked", words: "Amplify couldn't build it (build 12)", fix: "amplify_build", repo: "t/earnestio-app" });
    expect(shipState(task(a("succeed")), { shipYes: true })).toEqual({ kind: "live", words: "Merged; checking it live at https://app.earnest.io/" });
  });
});
