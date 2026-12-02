import { describe, expect, it } from "vitest";
import {
  teamWords,
  addressText,
  backScreen,
  planHelp,
  checkView,
  claimProblem,
  claudeStage,
  claudeWords,
  companyBody,
  errorText,
  firstWeemuus,
  needsText,
  nextScreen,
  parseDomain,
  passwordHint,
  plainHttpToIp,
  plainIpWarning,
  preparable,
  planText,
  readFragment,
  recordLine,
  hubTodo,
  hubWords,
  screenFor,
  skipsAddress,
  stepDots,
  stepOf,
  whenText,
  type AddressCheck,
  type ClaudeInfo,
  type SetupState,
  type SignedInState,
} from "./setup-view.ts";

const none = { account: null, name: null, you: null, claude: null, github: null, servers: null, telegram: null };
const at = { doneAt: "2026-11-18T09:00:00Z" };
const signedIn = (over: Partial<SignedInState> = {}): SignedInState => ({
  claimed: true,
  signedIn: true,
  restart: "supervised",
  ownerName: "Kari",
  steps: { ...none, account: at },
  next: "name",
  setInEnv: { companyId: false, publicUrl: false, ownerPassword: false },
  publicUrl: null,
  companyId: null,
  claude: { installed: true, signedIn: false },
  ...over,
});

describe("the fragment", () => {
  it("reads the install's code and the handoff token, never as a step", () => {
    expect(readFragment("#code=muu-7q4k-2hxp")).toEqual({ code: "MUU-7Q4K-2HXP", handoff: null, step: null });
    expect(readFragment("#handoff=abc_DEF-1")).toEqual({ code: null, handoff: "abc_DEF-1", step: null });
    expect(readFragment("#claude")).toEqual({ code: null, handoff: null, step: "claude" });
    expect(readFragment("")).toEqual({ code: null, handoff: null, step: null });
  });
});

describe("which screen", () => {
  const fresh: SetupState = { claimed: false, signedIn: false, restart: "supervised" };
  it("before the claim: Create your Weemuu with a code, else the open-the-link page, whatever the hash says", () => {
    expect(screenFor(fresh, null, { hasCode: true })).toBe("account");
    expect(screenFor(fresh, "claude", { hasCode: false })).toBe("no_code");
  });
  it("claimed and signed out: sign in", () => {
    expect(screenFor({ claimed: true, signedIn: false, restart: "manual" }, "claude", { hasCode: false })).toBe("signin");
  });
  it("signed in: the screen the URL names, else the next step, else Setup's hub", () => {
    expect(screenFor(signedIn(), "claude", { hasCode: false })).toBe("claude");
    expect(screenFor(signedIn(), "hello", { hasCode: false })).toBe("hello");
    expect(screenFor(signedIn(), "land", { hasCode: false })).toBe("land");
    expect(screenFor(signedIn(), "company", { hasCode: false })).toBe("company");
    expect(screenFor(signedIn(), null, { hasCode: false, justClaimed: true })).toBe("name");
    expect(screenFor(signedIn(), "account", { hasCode: false })).toBe("name");
    expect(screenFor(signedIn(), "nonsense", { hasCode: false })).toBe("name");
    expect(screenFor(signedIn({ next: null }), null, { hasCode: false })).toBe("done");
  });
  it("lands an install part way through on its first open step (the server maps the old keys)", () => {
    const partWay = signedIn({ steps: { ...none, account: at, name: at, claude: at }, next: "you" });
    expect(screenFor(partWay, null, { hasCode: false })).toBe("you");
    expect(screenFor(signedIn({ steps: { ...none, account: at, name: at, you: at, claude: at }, next: "github" }), null, { hasCode: false })).toBe("github");
  });
});

describe("the flow", () => {
  it("goes Name, Hello, You, Claude, GitHub, Servers, Telegram, then Duuni's chat", () => {
    const seen = ["name"];
    while (seen.at(-1) !== "land") seen.push(nextScreen(seen.at(-1) as never));
    expect(seen).toEqual(["name", "hello", "you", "claude", "github", "servers", "telegram", "land"]);
  });
  it("goes back one step, never to Hello or Name", () => {
    expect(backScreen("you")).toBeNull();
    expect(backScreen("claude")).toBe("you");
    expect(backScreen("telegram")).toBe("servers");
    expect(backScreen("land")).toBeNull();
  });
  it("counts five steps with dots, the current one long and the ones before it done", () => {
    expect(stepOf("you")).toBe("1 of 5");
    expect(stepOf("telegram")).toBe("5 of 5");
    expect(stepOf("name")).toBe("");
    expect(stepDots("github")).toEqual(["done", "done", "now", "todo", "todo"]);
  });
  it("tells a Mac at localhost apart from a server", () => {
    expect(skipsAddress({ platform: "darwin", reachedAs: "localhost" })).toBe(true);
    expect(skipsAddress({ platform: "linux", reachedAs: "localhost" })).toBe(false);
    expect(skipsAddress({ platform: "darwin", reachedAs: "domain" })).toBe(false);
  });
  it("shows this server's own address on Name, until a domain (name.weemuu.lol is phase 2)", () => {
    const a = { reachedAs: "ip" as const, host: "203.0.113.24:3290", https: false, platform: "linux", publicUrl: null, setInEnv: false };
    expect(addressText(a, null)).toEqual({ host: "203.0.113.24:3290", note: "Your Weemuu answers here for now.", canChange: true });
    expect(addressText({ ...a, reachedAs: "domain", host: "team.example.com", https: true }, null).note).toBe("Your Weemuu answers here, with https.");
    expect(addressText(a, "https://team.example.com")).toEqual({ host: "team.example.com", note: "Your Weemuu's address.", canChange: true });
    expect(addressText({ ...a, setInEnv: true }, "https://team.example.com").canChange).toBe(false);
    expect(addressText({ ...a, platform: "darwin", reachedAs: "localhost", host: "localhost:5173" }, null).note).toBe("On this Mac only, for now.");
  });
});

describe("the hub", () => {
  it("highlights what isn't done, and Claude when it's signed out now", () => {
    const st = signedIn({ steps: { ...none, account: at, name: at, you: at, github: at, servers: at, telegram: at }, next: "claude" });
    expect(hubTodo(st, { signedIn: false })).toEqual([{ id: "claude", status: "todo" }]);
    expect(hubWords(hubTodo(st, { signedIn: false }), "Kari")).toEqual({ title: "Welcome back, Kari", lead: "One part isn't done yet: Claude. Everything else is saved." });
    const all = signedIn({ steps: { account: at, name: at, you: at, claude: at, github: at, servers: at, telegram: at }, next: null });
    expect(hubTodo(all, { signedIn: false })).toEqual([{ id: "claude", status: "signed_out" }]);
    expect(hubTodo(all, { signedIn: true })).toEqual([]);
    expect(hubWords([], "Kari").title).toBe("You're set up");
    // Every step done, but hires on trial or failed: not "You're set up".
    expect(hubWords([], "Kari", 2)).toEqual({ title: "Setup is done", lead: "2 hires aren't working yet: see where each trial stands below. Change any part of the setup here too." });
    const two = signedIn({ steps: { ...none, account: at, name: at, you: at, claude: at }, next: "github" });
    expect(hubWords(hubTodo(two, { signedIn: true }), null).lead).toBe("3 parts aren't done yet: GitHub, Servers and Telegram. Everything else is saved.");
  });
  it("says when a step was done", () => {
    const now = new Date("2026-11-19T12:00:00");
    expect(whenText("2026-11-18T10:00:00", now)).toBe("Yesterday");
    expect(whenText("2026-11-19T10:42:00", now)).toMatch(/^Today at /);
    expect(whenText("nonsense", now)).toBe("");
  });
});

describe("claim", () => {
  it("asks for a name and a password of 12 characters or more", () => {
    expect(claimProblem(" ", "long-enough-pass")?.field).toBe("name");
    expect(claimProblem("Kari", "short")?.field).toBe("password");
    expect(claimProblem("Kari", "correct-horse-battery")).toBeNull();
    expect(passwordHint("abc")).toEqual({ ok: false, text: "9 more characters to go." });
    expect(passwordHint("correct-horse-battery")).toEqual({ ok: true, text: "Long enough. Good." });
  });
  it("warns about plain http to an IP, not on this machine or with https", () => {
    expect(plainHttpToIp({ protocol: "http:", hostname: "203.0.113.24" })).toBe(true);
    expect(plainHttpToIp({ protocol: "http:", hostname: "127.0.0.1" })).toBe(false);
    expect(plainHttpToIp({ protocol: "http:", hostname: "localhost" })).toBe(false);
    expect(plainHttpToIp({ protocol: "https:", hostname: "203.0.113.24" })).toBe(false);
    expect(plainHttpToIp({ protocol: "http:", hostname: "team.example.com" })).toBe(false);
  });
});

describe("address", () => {
  const check = (over: Partial<AddressCheck> = {}): AddressCheck => ({
    domain: "team.example.com",
    server: { ipv4: "203.0.113.24", ipv6: null, source: "echo" },
    dns: { a: ["203.0.113.24"], aaaa: [] },
    pointsHere: true,
    https: { ok: false, error: "no_answer" },
    enableHttpsLine: "sudo weemuu enable-https team.example.com",
    ...over,
  });
  it("takes a domain from a name or a link, and refuses an IP or junk", () => {
    expect(parseDomain(" https://Team.Example.com/setup ")).toBe("team.example.com");
    expect(parseDomain("team.example.com.")).toBe("team.example.com");
    expect(parseDomain("203.0.113.24")).toBeNull();
    expect(parseDomain("localhost")).toBeNull();
    expect(parseDomain("bad_name.com")).toBeNull();
  });
  it("writes the A record as a provider asks for it", () => {
    expect(recordLine("team.example.com", "203.0.113.24")).toBe("team  A  203.0.113.24");
    expect(recordLine("example.com", "203.0.113.24")).toBe("@  A  203.0.113.24");
  });
  it("says where the domain points, and why https isn't on", () => {
    expect(checkView(check()).dns).toEqual({ ok: true, text: "team.example.com points to this server." });
    expect(checkView(check({ pointsHere: false, dns: { a: ["198.51.100.7"], aaaa: [] } })).dns.text).toBe(
      "team.example.com points to 198.51.100.7. This server is 203.0.113.24. DNS changes can take up to an hour.",
    );
    expect(checkView(check()).https.text).toMatch(/Has the admin run the line/);
    expect(checkView(check({ https: { ok: false, error: "not_this_weemuu" } })).https.text).toMatch(/another server/);
    expect(checkView(check()).canUse).toBe(false);
    expect(checkView(check({ https: { ok: true, error: null } })).canUse).toBe(true);
  });
  it("warns over plain http to an IP only", () => {
    const a = { reachedAs: "ip" as const, host: "203.0.113.24:3290", https: false, platform: "linux", publicUrl: null, setInEnv: false };
    expect(plainIpWarning(a)).toBe(true);
    expect(plainIpWarning({ ...a, reachedAs: "tunnel" })).toBe(false);
  });
});

describe("Claude", () => {
  const c = (over: Partial<ClaudeInfo> = {}): ClaudeInfo => ({ installed: true, signedIn: false, plan: null, install: { state: "idle", error: null }, signIn: { mode: "relay" }, ...over });
  it("has three states, plus installing and a failed install", () => {
    expect(claudeStage(c({ installed: false }))).toBe("not_installed");
    expect(claudeStage(c({ installed: false, install: { state: "running", error: null } }))).toBe("installing");
    expect(claudeStage(c({ installed: false, install: { state: "failed", error: "install_failed" } }))).toBe("install_failed");
    expect(claudeStage(c())).toBe("signed_out");
    expect(claudeStage(c({ signedIn: true }))).toBe("signed_in");
  });
  it("puts a too-old Claude first, even when signed in, and follows the update", () => {
    const old = { version: "2.1.179", needs: "2.1.327" };
    expect(claudeStage(c({ signedIn: true, tooOld: old }))).toBe("too_old");
    expect(claudeStage(c({ tooOld: old, update: { state: "running", error: null } }))).toBe("updating");
    expect(claudeStage(c({ tooOld: old, update: { state: "failed", error: "update_failed" } }))).toBe("update_failed");
    expect(claudeStage(c({ signedIn: true, tooOld: null, update: { state: "idle", error: null } }))).toBe("signed_in");
  });
  it("waits out a restart after an install or update", () => {
    expect(claudeStage(c({ install: { state: "restarting", error: null } }))).toBe("restarting");
    expect(claudeStage(c({ update: { state: "restarting", error: null } }))).toBe("restarting");
  });
  it("words Claude the same on the hub as on its step", () => {
    expect(claudeWords({ installed: true, signedIn: true, tooOld: null })).toBe("Connect Claude: signed in");
    expect(claudeWords({ installed: true, signedIn: true, tooOld: { version: "1", needs: "2" } })).toBe("Connect Claude: needs an update");
    expect(claudeWords({ installed: true, signedIn: false })).toBe("Connect Claude: installed, not signed in yet");
  });
});

describe("first Weemuus", () => {
  const tpl = "You are {name}, the team's Designer.";
  const ready = { memory: { availableMb: 2000, totalMb: 4000 }, roles: [{ id: "designer", ready: true, missing: [], fix: null }, { id: "tech_lead", ready: true, missing: [], fix: null }] };
  const defaults = { designer: "Feeni", tech_lead: "Duuni" };
  it("offers Feeni first, with the role's defaults, and Duuni after", () => {
    const cards = firstWeemuus(ready, { next: { id: "designer", label: "Designer", name: "Feeni", personality: tpl }, hires: [] }, defaults);
    expect(cards.map((c) => [c.name, c.status])).toEqual([["Feeni", "ready"], ["Duuni", "after"]]);
    expect(cards[0]!.hire).toEqual({ role: "designer", name: "Feeni", personality: "You are Feeni, the team's Designer." });
  });
  it("lists what Prepare this server fixes, once", () => {
    const r = { ...ready, roles: ready.roles.map((x) => ({ ...x, ready: false, missing: [{ what: "sandbox", label: "the practice repo", prepare: true }, { what: "bwrap", label: "bubblewrap" }] })) };
    expect(preparable(r)).toEqual(["the practice repo"]);
    expect(preparable(ready)).toEqual([]);
  });
  it("shows a hire as hired, and what a role needs from the admin", () => {
    const needs = { ...ready, roles: [ready.roles[0]!, { id: "tech_lead", ready: false, missing: [{ what: "bwrap", label: "bubblewrap" }, { what: "socat", label: "socat" }], fix: "sudo apt install -y bubblewrap socat" }] };
    const cards = firstWeemuus(needs, { next: { id: "tech_lead", label: "Tech Lead", name: "Duuni", personality: tpl }, hires: [{ id: "h1", role: "designer", name: "Feeni", stage: "hired" }] }, defaults);
    expect(cards.map((c) => [c.name, c.status])).toEqual([["Feeni", "hired"], ["Duuni", "needs"]]);
    expect(cards[1]).toMatchObject({ missing: ["bubblewrap", "socat"], fix: "sudo apt install -y bubblewrap socat", hire: null });
    expect(needsText(cards[1]!.missing)).toBe("Needs two things first");
    expect(needsText(["the crew-sandbox clone"])).toBe("Needs the crew-sandbox clone first");
  });
});

describe("C Company and goals", () => {
  it("describes a share in runs and hours, with the API estimate marked as not billed", () => {
    const t = planText({ id: "light", team: { runs: 40, hours: 4 }, agent: { runs: 20, hours: 2 }, estimatedUsd: 20 });
    expect(t).toEqual({
      label: "Light",
      blurb: "Leaves most of your plan for your own work.",
      limits: "Up to 40 runs and 4 hours of work a month for the team, 20 runs and 2 hours for each Weemuu.",
      estimate: "About $20 a month at API prices. Not billed: it's your subscription.",
    });
    expect(planText({ id: "heavy", team: { runs: 300, hours: 30 }, agent: { runs: 150, hours: 1 }, estimatedUsd: 150 }).limits).toContain("1 hour for each");
  });

  it("says when the rules act in the server's numbers, not hard-coded ones", () => {
    const p = { id: "light" as const, team: { runs: 40, hours: 4 }, agent: { runs: 20, hours: 2 }, estimatedUsd: 20 };
    expect(planHelp([{ ...p, warnAt: 0.75, pauseAt: 0.9 }])).toContain("at 75% you get a warning, at 90% of a team limit every Weemuu is paused (you can switch that off in Budgets), at 100% the team stops and asks.");
    // An older server without the numbers: only what is sure.
    expect(planHelp([p])).toMatch(/1st of every month; at 100% the team stops and asks\.$/);
  });

  it("builds the body, dropping blank goals", () => {
    expect(
      companyBody({
        name: " Photon ",
        description: "Maps",
        goals: [
          { id: "g1", title: " Launch " },
          { id: null, title: "  " },
          { id: null, title: "Check drift" },
        ],
        plan: "normal",
      }),
    ).toEqual({
      ok: true,
      body: { name: "Photon", description: "Maps", goals: [{ id: "g1", title: "Launch" }, { title: "Check drift" }], plan: "normal" },
    });
  });

  it("asks for a name and a share of the plan", () => {
    expect(companyBody({ name: " ", description: "", goals: [], plan: "light" })).toEqual({ ok: false, field: "name", message: "Give the company a name." });
    const pick = { ok: false, field: "plan", message: "Pick how much of your Claude plan the team may use." };
    expect(companyBody({ name: "P", description: "", goals: [], plan: null })).toEqual(pick);
    expect(companyBody({ name: "P", description: "", goals: [], plan: "unlimited" })).toEqual(pick);
    expect(companyBody({ name: "P", description: "", goals: [], plan: "custom" })).toMatchObject({ ok: true, body: { plan: "custom" } });
  });
});

describe("errors in plain words", () => {
  it("says what happened and what to do", () => {
    expect(errorText(401, { error: "code_invalid" })).toMatch(/used, or is over an hour old.*weemuu setup-link/);
    expect(errorText(429, { error: "too_many_attempts", retryAfter: 40 })).toBe("Too many tries in a row. Try again in 40 seconds.");
    expect(errorText(429, { error: "too_many_attempts", retryAfter: 600 })).toBe("Too many tries in a row. Try again in 10 minutes.");
    expect(errorText(403, { error: "origin_not_allowed" })).toMatch(/exactly as the install printed it/);
    expect(errorText(403, { error: "origin_not_allowed", openAt: "http://127.0.0.1:3490" })).toBe(
      "This page is open at a different address than Weemuu answers at. Open it at http://127.0.0.1:3490 instead: the same link, with http://127.0.0.1:3490 at the start.",
    );
    expect(errorText(403, { error: "origin_not_allowed", openAt: "javascript:alert(1)" })).toMatch(/exactly as the install printed it/);
    expect(errorText(503, { error: "no_database" })).toMatch(/can't reach its database/);
    expect(errorText(409, { error: "set_in_env" })).toMatch(/fixed by the server's settings/);
    expect(errorText(400, { error: "code_rejected" })).toMatch(/Each code works once/);
    expect(errorText(409, { error: "name_taken", message: "Someone is already called Feeni." })).toBe("Someone is already called Feeni.");
    expect(errorText(0, null)).toMatch(/can't be reached/);
    expect(errorText(500, null)).toBe("Something went wrong. Try again.");
  });
});

describe("teamWords", () => {
  it("shows the team's line only with an agent user: signed in, or not signed in with Sign in for the team", () => {
    expect(teamWords(null)).toBeNull();
    expect(teamWords(undefined)).toBeNull();
    expect(teamWords({ signedIn: true })).toEqual({ state: "signed in", action: null });
    expect(teamWords({ signedIn: false })).toEqual({ state: "not signed in", action: "Sign in for the team" });
    expect(teamWords({ signedIn: false, ranOut: true })).toEqual({ state: "not signed in", action: "Sign in for the team" });
    // Not installed: one button, Install for the team; an older server that leaves it out counts as installed.
    expect(teamWords({ signedIn: false, installed: false, installLine: "sudo -u weemuu-agent -H /bin/bash -c '…'" })).toEqual({ state: "Claude Code isn't installed for the team", action: "Install for the team", install: true });
    expect(teamWords({ signedIn: false, installed: true, version: "2.1.334" })).toEqual({ state: "not signed in", action: "Sign in for the team" });
  });
});
