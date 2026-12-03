// Who's next? (lean/next-hire.ts): day one, the emptiest way, ties, roles not open, Finisher's
// roles in turn, only live Weemuus counted and named, at most two names, a covered way said
// plainly (never "nobody"), an all-Explorer team (calm), and the default names.
import { describe, expect, it } from "vitest";
import { defaultName, NAME_POOL, nextHire, type TeamMate } from "./next-hire.ts";

const ROLES = [
  { id: "designer", label: "Designer", name: "Feeni" },
  { id: "tech_lead", label: "Tech Lead", name: "Duuni" },
  { id: "writer", label: "Writer", name: "Ordo" },
  { id: "ops", label: "Ops", name: "Vakki" },
  { id: "industrial_designer", label: "Industrial designer", name: "Formi" },
  { id: "tester", label: "Tester", name: "Kooti" },
];
const feeni: TeamMate = { name: "Feeni", role: "designer", way: "explorer" };
const duuni: TeamMate = { name: "Duuni", role: "tech_lead", way: "finisher" };
const kooti: TeamMate = { name: "Kooti", role: "tester", way: "skeptic" };
const formi: TeamMate = { name: "Formi", role: "industrial_designer", way: "maker" };

describe("nextHire", () => {
  it("day one suggests the Tech Lead, a Finisher, with a line that follows the owner's way", () => {
    expect(nextHire({ team: [], you: null, open: ROLES })).toEqual({ role: "tech_lead", way: "finisher", name: "Duuni", why: "Plans the work in small steps and ships it." });
    expect(nextHire({ team: [], you: "explorer", open: ROLES })?.why).toBe("You bring the ideas. Duuni ships them.");
    expect(nextHire({ team: [], you: null, open: ROLES.filter((r) => r.id !== "tech_lead") })).toBeNull();
  });

  it("an empty way: who covers what, then what nobody does", () => {
    expect(nextHire({ team: [feeni, duuni], you: null, open: ROLES })).toEqual({
      role: "tester",
      way: "skeptic",
      name: "Kooti",
      why: "Feeni dreams it up and Duuni plans it. Nobody tries to break it before you see it.",
    });
  });

  it("names at most two, then the others", () => {
    const s = nextHire({ team: [feeni, formi, duuni], you: "explorer", open: ROLES })!;
    expect(s.role).toBe("tester");
    expect(s.why).toBe("You and Feeni dream it up, and the others help. Nobody tries to break it before you see it.");
  });

  it("the people the owner invited count like Weemuus, named after You", () => {
    // You and Ada explore, Duuni plans: Maker has no hireable role, so the Skeptic is emptiest.
    const s = nextHire({ team: [duuni], you: "explorer", people: [{ name: "Ada", way: "explorer" }, { name: "Ben", way: null }], open: ROLES })!;
    expect(s.role).toBe("tester");
    expect(s.why).toBe("You and Ada dream it up, and the others help. Nobody tries to break it before you see it.");
    // A member who checks fills the Skeptic way: the next is a second Finisher's role (Ops).
    const k = nextHire({ team: [duuni, feeni], you: null, people: [{ name: "Ada", way: "skeptic" }], open: ROLES })!;
    expect(k.role).toBe("ops");
    expect(k.why).toBe("Duuni plans alone; a second Finisher would share it.");
    // Without a way, a person isn't counted.
    expect(nextHire({ team: [feeni, duuni], you: null, people: [{ name: "Ben", way: null }], open: ROLES })).toEqual(nextHire({ team: [feeni, duuni], you: null, open: ROLES }));
  });

  it("a covered way is said plainly: alone, or shared; never missing", () => {
    // Explorer 1 (you), Finisher 1, Skeptic 1; Maker has no hireable role, so the Finisher tie goes first.
    const s = nextHire({ team: [duuni, kooti], you: "explorer", open: ROLES })!;
    expect(s.role).toBe("ops");
    expect(s.why).toBe("Duuni plans alone; a second Finisher would share it.");
    const two = nextHire({ team: [feeni, { ...duuni }, { name: "Olli", role: "ops", way: "finisher" }, kooti, { ...feeni, name: "Isa" }, formi], you: null, open: ROLES })!;
    expect(two.role).toBe("tester");
    expect(two.why).toBe("Kooti checks alone; a second Skeptic would share it.");
    expect(two.why).not.toMatch(/nobody/i);
  });

  it("the click-through team: only live Weemuus count and are named", () => {
    const team: TeamMate[] = [
      { ...duuni, live: true },
      { name: "Oda", role: "ops", way: "finisher", live: false },
      { name: "Kooti", role: "tester", way: "skeptic", live: true },
      { name: "Feeni", role: "designer", way: "explorer", live: true },
      { name: "Olli", role: "ops", way: "finisher", live: true },
      { name: "Vakki", role: "ops", way: "finisher", live: false },
    ];
    const s = nextHire({ team, you: null, open: ROLES })!;
    expect(s).toEqual({ role: "tester", way: "skeptic", name: "Lumo", why: "Kooti checks alone; a second Skeptic would share it." });
    expect(s.why).not.toMatch(/Oda|Vakki|others plan/);
  });

  it("two or more in the suggested way share the load", () => {
    const s = nextHire({ team: [feeni, { ...feeni, name: "Isa" }, duuni, { ...duuni, name: "Olli", role: "ops" }, kooti, { ...kooti, name: "Tikko" }, formi, { ...formi, name: "Rello" }], you: null, open: ROLES })!;
    expect(s.way).toBe("finisher");
    expect(s.why).toBe("Duuni and Olli plan; one more Finisher would share the load.");
  });

  it("breaks a tie Finisher, Skeptic, Maker, Explorer, and skips roles that aren't open", () => {
    expect(nextHire({ team: [kooti], you: null, open: ROLES })?.role).toBe("tech_lead");
    expect(nextHire({ team: [feeni, duuni], you: null, open: ROLES.filter((r) => r.id !== "tester") })?.role).toBe("ops");
  });

  it("fills a Finisher gap with the Tech Lead, then Ops, then the Writer", () => {
    const all = [feeni, kooti];
    expect(nextHire({ team: all, you: null, open: ROLES })?.role).toBe("tech_lead");
    expect(nextHire({ team: [...all, { ...duuni, way: null }], you: null, open: ROLES })?.role).toBe("ops");
    expect(nextHire({ team: [...all, { ...duuni, way: null }, { name: "Vakki", role: "ops", way: null }], you: null, open: ROLES })?.role).toBe("writer");
  });

  it("an all-Explorer team gets a calm suggestion, never a warning", () => {
    const team: TeamMate[] = [feeni, { name: "Isa", role: "designer", way: "explorer" }, { name: "Formi", role: "industrial_designer", way: "explorer" }];
    const s = nextHire({ team, you: "explorer", open: ROLES })!;
    expect(s).toEqual({ role: "tech_lead", way: "finisher", name: "Duuni", why: "Everyone here brings options. Duuni would plan it and see it through." });
    expect(s.why).not.toMatch(/nobody|warning|only|too many/i);
  });
});

describe("defaultName", () => {
  it("is the cast name while free, then the first free pool name, then the role and a number", () => {
    expect(defaultName({ label: "Designer", name: "Feeni" }, [])).toBe("Feeni");
    expect(defaultName({ label: "Designer", name: "Feeni" }, ["feeni"])).toBe("Lumo");
    expect(defaultName({ label: "Designer", name: "Feeni" }, ["Feeni", "lumo"])).toBe("Tikko");
    expect(defaultName({ label: "Designer", name: "Feeni" }, ["Feeni", ...NAME_POOL])).toBe("Designer 2");
  });

  it("the pool holds no cast name and no repeats", () => {
    const cast = ["feeni", "duuni", "tellu", "ordo", "vakki", "ropi", "formi", "kooti"];
    expect(NAME_POOL.some((n) => cast.includes(n.toLowerCase()))).toBe(false);
    expect(new Set(NAME_POOL).size).toBe(NAME_POOL.length);
  });
});
