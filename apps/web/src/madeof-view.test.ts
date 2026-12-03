import { describe, expect, it } from "vitest";
import { nextStep, type StepInput } from "./madeof-view.ts";

const base: StepInput = { name: "Oldbox", access: "ship", owner: true, parts: 0, checkedAt: "2026-12-02T19:06:28Z", site: null, note: undefined, servers: 0, who: "Duuni" };
const pages = { host: "github_pages" as const, name: "GitHub Pages", domain: "oldbox.no", branch: null, build: null, from: ["CNAME"], sure: false };

describe("Made of's one next step", () => {
  it("Off: let the team read it; a member gets the words, no button", () => {
    expect(nextStep({ ...base, access: "off" })).toMatchObject({ kind: "off", title: "Let the team read Oldbox", button: "Set it to Read" });
    expect(nextStep({ ...base, access: "off", owner: false }).kind === "off" && nextStep({ ...base, access: "off", owner: false })).toMatchObject({ button: null });
  });
  it("nothing read that Weemuu understands: Read it again (Read it, never read)", () => {
    expect(nextStep(base)).toMatchObject({ kind: "read", title: "Read Oldbox again", button: "Read the repo" });
    expect(nextStep({ ...base, checkedAt: null })).toMatchObject({ kind: "read", title: "Read Oldbox" });
  });
  it("read, but only a guess at where it runs: the owner says it, with the guess named", () => {
    const s = nextStep({ ...base, parts: 2, site: { hosting: pages, services: [] } });
    expect(s).toMatchObject({ kind: "tell", title: "Where does Oldbox run?" });
    expect(s.body).toContain("Weemuu guesses GitHub Pages at oldbox.no, from the repo's CNAME.");
  });
  it("known (the owner's note, a sure host or linked servers): ask for a change", () => {
    expect(nextStep({ ...base, parts: 2, note: { text: "GitHub Pages", at: null, explained: null, explaining: false } })).toMatchObject({ kind: "work", button: "Ask Duuni for a change" });
    expect(nextStep({ ...base, parts: 2, site: { hosting: { ...pages, sure: true }, services: [] } }).kind).toBe("work");
    expect(nextStep({ ...base, parts: 2, servers: 1 }).kind).toBe("work");
    // A member never gets the owner's field.
    expect(nextStep({ ...base, parts: 2, owner: false }).kind).toBe("work");
  });
});
