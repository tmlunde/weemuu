import { describe, expect, it } from "vitest";
import { claudeOutWords, homeOf, nextPath, roleOf, signInHref, notClaimed, setupNotes, welcomeOf } from "./home-view.ts";

describe("homeOf (GET /api/home)", () => {
  const status = { doing: [], waiting: { count: 1, first: { itemId: "i1", title: "Which bucket?" } }, lastDone: null, month: null, waitingItems: [{ itemId: "i1", kind: "ask_owner", title: "Which bucket?", at: "2026-11-30T08:00:00Z" }] };
  const item = { id: "i1", kind: "ask_owner", agentId: "a1", taskId: null, title: "Which bucket?", why: "Two exist", status: "waiting", createdAt: "2026-11-30T08:00:00Z" };
  it("gives the needs, the team's names, the projects with their status, setup and readiness", () => {
    const h = homeOf(200, { needs: [item, { id: 2 }], team: [{ id: "a1", name: "Duuni", role: "Tech Lead", status: "waiting" }], projects: [{ id: "p1", name: "Scan", brandId: null, status }, { id: "p2", name: "Light", brandId: null, status: { bad: true } }], setup: { signedIn: true }, readiness: null })!;
    expect(h.needs).toEqual([item]);
    expect([...h.names]).toEqual([["a1", "Duuni"]]);
    expect(h.projects).toEqual([{ id: "p1", name: "Scan" }, { id: "p2", name: "Light" }]);
    expect(h.statuses).toEqual({ p1: status, p2: null });
    expect(h.setup).toEqual({ signedIn: true });
    expect(h.readiness).toBeNull();
  });
  it("is null for anything but a 200 with needs and projects", () => {
    expect(homeOf(401, { error: "signed_out" })).toBeNull();
    expect(homeOf(200, { needs: [] })).toBeNull();
    expect(homeOf(0, null)).toBeNull();
  });
});

describe("setupNotes", () => {
  it("says Claude is signed out, and what setup still needs", () => {
    // Never connected, and Claude is setup's next step: one note (the banner), not two.
    expect(setupNotes(200, { signedIn: true, next: "claude", steps: {}, claude: { installed: true, signedIn: false } })).toEqual({ claudeOut: true, ranOut: false, neverConnected: true, unfinished: null });
    // Signed in once, then out, with another step still to do.
    expect(setupNotes(200, { signedIn: true, next: "github", steps: { claude: { doneAt: "2026-11-20T08:00:00Z" } }, claude: { installed: true, signedIn: false } })).toEqual({
      claudeOut: true,
      ranOut: false,
      neverConnected: false,
      unfinished: { text: "Setup isn't finished. Next is connecting GitHub.", href: "/setup.html#github" },
    });
    expect(setupNotes(200, { signedIn: true, next: "claude", claude: { installed: true, signedIn: true } })).toEqual({
      claudeOut: false,
      ranOut: false,
      neverConnected: false,
      unfinished: { text: "Setup isn't finished. Next is connecting Claude.", href: "/setup.html#claude" },
    });
    expect(setupNotes(200, { signedIn: true, next: null, claude: { installed: true, signedIn: true } })).toEqual({ claudeOut: false, ranOut: false, neverConnected: false, unfinished: null });
  });
  it("says when Claude's sign-in ran out", () => {
    expect(setupNotes(200, { signedIn: true, next: null, claude: { installed: true, signedIn: false, ranOut: true } })).toMatchObject({ claudeOut: true, ranOut: true });
    expect(claudeOutWords(true).title).toBe("Claude's sign-in ran out");
    expect(claudeOutWords(false).title).toBe("Claude is signed out");
    expect(claudeOutWords(false, true)).toMatchObject({ title: "Claude isn't connected yet", button: "Connect Claude" });
  });
  it("says nothing when it can't tell", () => {
    const none = { claudeOut: false, ranOut: false, neverConnected: false, unfinished: null };
    expect(setupNotes(503, { error: "no_database" })).toEqual(none);
    expect(setupNotes(200, { claimed: true, signedIn: false })).toEqual(none);
  });
  it("knows a Weemuu nobody has claimed", () => {
    expect(notClaimed(403, { error: "not_claimed" })).toBe(true);
    expect(notClaimed(401, { error: "signed_out" })).toBe(false);
  });
});

describe("after signing in, back to where the owner was", () => {
  it("takes only a path on this site", () => {
    expect(nextPath("?next=%2Fconnections.html%23new-server")).toBe("/connections.html#new-server");
    expect(nextPath("?next=/project.html?id=x")).toBe("/project.html?id=x");
    expect(nextPath("?next=%2Fproject.html%3Fid%3Dx%26view%3Ddesigns")).toBe("/project.html?id=x&view=designs");
    for (const bad of ["?next=https://evil.example/", "?next=//evil.example/x", "?next=/\\evil.example", "?next=javascript:alert(1)", "?next=%2F%2Fevil.example", "?next=/a b", "", "?next=/.//evil.invalid/phish", "?next=/x/..//evil.com", "?next=%2F.%2F%2Fevil.com", "?next=/%2e%2e//evil.com", "?next=/%2e//evil.com", "?next=%2F%09%2Fevil.com", "?next=%2F%0A%2Fevil.com", "?next=%2F%5C%2Fevil.com"]) expect(nextPath(bad), bad).toBeNull();
    expect(signInHref({ pathname: "/connections.html", search: "", hash: "#new-server" })).toBe("/?next=%2Fconnections.html%23new-server");
  });
});

describe("the welcome card (part 8b)", () => {
  it("once, for a new member or admin, never for the owner", () => {
    expect(welcomeOf("?welcome=1", { role: "member", name: "Kari Nordmann" })).toEqual({ title: "Welcome to the team, Kari.", text: "You're on it as a Member. These are the Weemuus you work with." });
    expect(welcomeOf("?welcome=1", { role: "admin", name: "" })?.text).toContain("an Admin");
    expect(welcomeOf("?welcome=1", { role: "owner", name: "Ada" })).toBeNull();
    expect(welcomeOf("", { role: "member", name: "Kari" })).toBeNull();
    expect(roleOf({ role: "member" })).toBe("member");
    expect(roleOf(null)).toBe("owner");
  });

  it("keeps Weemuu's example flag on a project, and only a true one", () => {
    const status = { doing: [], waiting: { count: 0, first: null }, lastDone: null, month: null, waitingItems: [] };
    const h = homeOf(200, { needs: [], team: [], projects: [{ id: "w", name: "Weemuu", brandId: "b", example: true, status }, { id: "p", name: "Scan", brandId: null, example: "yes", status }] })!;
    expect(h.projects).toEqual([{ id: "w", name: "Weemuu", example: true }, { id: "p", name: "Scan" }]);
  });
});
