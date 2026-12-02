import { describe, expect, it } from "vitest";
import { brandsFor, firstName, aRole, helloLine, isScanEntries, parseServer, repoList, roleLine, scanHead, scanLabel, scanLine, scanRow, scanSays, shareView, signedInLine, telegramDoneLine, telegramLines } from "./setup-flow-view.ts";
import type { PlanSummary } from "./setup-view.ts";

const PLANS: PlanSummary[] = [
  { id: "light", team: { runs: 180, hours: 18 }, agent: { runs: 90, hours: 9 }, estimatedUsd: 90 },
  { id: "normal", team: { runs: 520, hours: 52 }, agent: { runs: 260, hours: 26 }, estimatedUsd: 260 },
  { id: "heavy", team: { runs: 1000, hours: 130 }, agent: { runs: 650, hours: 65 }, estimatedUsd: 650 },
];

describe("You", () => {
  it("greets the owner by first name and pitches by what they do", () => {
    expect(firstName("Kari Nordmann")).toBe("Kari");
    expect(firstName("  ")).toBe("there");
    expect(roleLine("")).toBe("Tell me what you do, and I'll pitch my answers just right.");
  });

  it("says back what the owner does, in a Roald Dahl-ish voice, by the kind of work", () => {
    expect(roleLine("Waffel king")).toMatch(/^A waffel king! (How marvellous|What a thing to be|Splendid)/);
    expect(roleLine("Founder")).toMatch(/^A founder! .*(your yes|one question at a time)\.$/);
    expect(roleLine("Backend engineer")).toMatch(/^A backend engineer! .*(code|diff)/);
    expect(roleLine("UX designer")).toMatch(/^A UX designer! .*(pictures|see it)/);
    expect(roleLine("Data scientist")).toMatch(/^A data scientist! .*(numbers|guesses)/);
    expect(roleLine("Product manager")).toMatch(/^A product manager! .*(choices|trade-off)/);
    // A sentence isn't echoed, only answered.
    expect(roleLine("I run a bakery")).not.toMatch(/^A /);
    expect(roleLine("I run a bakery")).toMatch(/^[A-Z].*\.$/);
  });

  it("holds the line still while the owner types the rest", () => {
    const tail = (s: string) => s.slice(s.indexOf("! ") + 2);
    expect(tail(roleLine("Wa"))).toBe(tail(roleLine("Waffel king")));
    expect(tail(roleLine("Waffel"))).toBe(tail(roleLine("Waffel king")));
  });

  it("puts a or an in front, as it's said", () => {
    expect(aRole("waffel king")).toBe("A waffel king");
    expect(aRole("Engineer")).toBe("An engineer");
    expect(aRole("CTO")).toBe("A CTO");
    expect(aRole("SRE")).toBe("An SRE");
    expect(aRole("user researcher")).toBe("A user researcher");
    expect(aRole("hour-long podcaster")).toBe("An hour-long podcaster");
    expect(aRole("the boss")).toBe("The boss");
    expect(aRole("I bake bread")).toBeNull();
    expect(aRole("Something very long that goes on and on past forty")).toBeNull();
    expect(aRole("Chef. Mostly.")).toBeNull();
    expect(helloLine("Kari Nordmann", "")).toBe("Hi Kari. I'm Duuni, your Tech Lead. Tell me what you do, and I'll pitch my answers just right.");
  });
});

describe("Claude's share", () => {
  it("draws each share against the biggest, in the server's runs and hours", () => {
    expect(shareView(PLANS, "heavy")).toEqual({ label: "Heavy", blurb: "Most of your plan goes to the team. For busy weeks.", width: "100%", team: "1000 runs · 130 h a month" });
    expect(shareView(PLANS, "light").width).toBe("18%");
    expect(shareView(PLANS, "normal").blurb).toBe("A steady share for a small team. The usual choice.");
    // No numbers (the company couldn't be read): the bar halfway, no line.
    expect(shareView([], "normal")).toMatchObject({ width: "50%", team: "" });
  });
  it("says the sign-in, the plan and the share", () => {
    expect(signedInLine("max", "normal")).toBe("Signed in · Max plan · Normal share");
    expect(signedInLine(null, "light")).toBe("Signed in · Claude account · Light share");
  });
});

describe("GitHub", () => {
  it("lists the repos Weemuu may read, and what a project holds", () => {
    const repos = [
      { fullName: "example-org/photon-map", private: true, defaultBranch: "main", description: null, allowed: true, project: null },
      { fullName: "example-org/earnest.io", private: false, defaultBranch: "main", description: null, allowed: true, project: { id: "ledger", name: "earnest.io web" } },
      { fullName: "example-org/hidden", private: true, defaultBranch: "main", description: null, allowed: false },
    ];
    expect(repoList(repos, "example-org")).toEqual({
      head: "example-org · 2 repos Weemuu may read · free",
      rows: [
        { name: "example-org/photon-map", note: "can read" },
        { name: "example-org/earnest.io", note: "in earnest.io web" },
      ],
    });
    expect(repoList(null, null)).toEqual({ head: "Your repos, once you connect", rows: [] });
  });
});

describe("Servers", () => {
  it("reads user@host (Weemuu's key for that user) or a host (Weemuu's own read-only user)", () => {
    expect(parseServer("deploy@eu-a-earnest03")).toEqual({ ok: true, host: "eu-a-earnest03", user: "deploy", label: "eu-a-earnest03" });
    expect(parseServer(" 203.0.113.40:2222 ")).toEqual({ ok: true, host: "203.0.113.40", port: 2222, user: null, label: "203.0.113.40" });
    expect(parseServer("Deploy@x").ok).toBe(false);
    expect(parseServer("deploy@bad host").ok).toBe(false);
    expect(parseServer("x:70000").ok).toBe(false);
    expect(parseServer("").ok).toBe(false);
  });
  it("says each server's scan in words, and the whole scan", () => {
    const entry = { id: "s1", label: "eu-a-earnest03", surveying: false, error: null, survey: { folders: [1, 2, 3], sites: [1] } };
    expect(scanLabel(1)).toBe("Scan 1 server");
    expect(scanLabel(5)).toBe("Scan 5 servers");
    expect(scanRow("eu-a-earnest03", "read", entry)).toEqual({ name: "eu-a-earnest03", pct: "100%", note: "3 folders, 1 site", done: true });
    expect(scanRow("x", "reading", null).note).toBe("reading…");
    expect(scanRow("x", "no_key", null).note).toBe("Can't sign in yet: add the key");
    expect(scanRow("x", "failed", { ...entry, error: "ssh timed out" }).note).toBe("ssh timed out");
    expect(scanRow("x", "waiting", null)).toMatchObject({ pct: "0%", note: "waiting" });
    expect(scanLine(["read", "reading"])).toBe("Scanning… keeps going while you finish");
    expect(scanLine(["read", "read"])).toBe("✓ Read 2 servers");
    expect(scanLine(["read", "no_key"])).toBe("Read 1 of 2. Add the key on the others, then scan again.");
    expect(scanHead(["waiting"])).toBe("READY TO SCAN · READ ONLY");
    expect(scanHead(["read", "testing"])).toBe("SCANNING · READ ONLY");
    expect(scanHead(["read"])).toBe("SCANNED · READ ONLY");
    // Duuni says when his first job is done.
    expect(scanSays(["waiting"], [null], false)).toBeNull();
    expect(scanSays(["read", "reading"], [entry, null], true)).toMatchObject({ mood: "read", text: expect.stringContaining("I'm reading your servers") });
    expect(scanSays(["read", "no_key"], [entry, null], true)).toMatchObject({ mood: "needs", text: "I read 1 of 2. I can't get into the others yet: add the key, then Scan again." });
    const n = { folders: entry.survey!.folders.length, sites: entry.survey!.sites.length };
    const done = scanSays(["read"], [entry], true);
    expect(done?.mood).toBe("happy");
    expect(done?.text).toContain(`Done! I read 1 server: ${n.folders} folder`);
    expect(done?.text).toContain("Now I'm sorting them into projects");
    expect(scanSays(["read"], [entry], false)?.text).toMatch(/You can go on\.$/);
    expect(isScanEntries([entry])).toBe(true);
    expect(isScanEntries([{ id: 1 }])).toBe(false);
  });
  it("names the main projects for the map: the ones there are, shared repo names, then the company", () => {
    const repos = ["example-org/photon-receiver", "example-org/photon-map", "example-org/earnest.io", "example-org/earnestio-tiles", "example-org/grid-tiles", "example-org/hub-api"];
    expect(brandsFor(repos, ["earnest.io"], "Unheard")).toEqual(["earnest.io", "Photon", "Unheard"]);
    expect(brandsFor([], [], null)).toEqual(["Main"]);
    expect(brandsFor(repos, [], "Photon")).toEqual(["Photon"]);
    expect(brandsFor(Array.from({ length: 30 }, (_, i) => `o/brand${i}-a`).concat(Array.from({ length: 30 }, (_, i) => `o/brand${i}-b`)), [], null)).toHaveLength(8);
  });
});

describe("Telegram", () => {
  it("walks BotFather, the token and the pairing link", () => {
    expect(telegramLines(null).map((l) => l.state)).toEqual(["now", "now", "todo"]);
    expect(telegramLines({ connected: true, bot: "weemuu_bot", paired: null, pairLink: null, pairExpires: null }).map((l) => l.state)).toEqual(["done", "done", "now"]);
    const paired = { connected: true, bot: "weemuu_bot", paired: { name: "Kari" }, pairLink: null, pairExpires: null };
    expect(telegramLines(paired).map((l) => l.state)).toEqual(["done", "done", "done"]);
    expect(telegramDoneLine(paired)).toBe("Connected · @weemuu_bot · paired with Kari");
  });
});
