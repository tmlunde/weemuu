// The skill library: every name has its SKILL.md with that name, and role defaults are from it.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { taskSystem } from "../lean/gate.ts";
import type { TaskView } from "../lean/work.ts";
import { HONEST_BY_DEFAULT, HOUSE_RULE, promptParts, SKILLS, SKILLS_DIR, SKILL_WORDS, skillsFor, systemPrompt, teamPrompt } from "./skills.ts";

describe("skills", () => {
  it("has one SKILL.md per skill, named as the library names it", async () => {
    for (const s of SKILLS) {
      const md = await readFile(join(SKILLS_DIR, s, "SKILL.md"), "utf8");
      expect(md).toMatch(new RegExp(`^---\\nname: ${s}\\ndescription: .+\\n---\\n`));
      expect(SKILL_WORDS[s].length).toBeGreaterThan(10);
    }
  });
  it("gives each role its defaults: Tech Lead plans and reviews, the Builder builds and tests, Ops servers and deploys", () => {
    expect(skillsFor("tech_lead")).toEqual(["planning", "review"]);
    expect(skillsFor("engineer")).toEqual(["build", "test"]);
    expect(skillsFor("ops")).toEqual(["servers", "deploy"]);
    expect(skillsFor("industrial_designer")).toEqual(["design", "cad"]);
    expect(skillsFor("writer")).toEqual([]);
  });
  it("puts personality and values after the run's own prompt, and the house rule in every one", () => {
    expect(systemPrompt(undefined, { personality: " ", values: "" })).toBe(`${HOUSE_RULE}\n\n${HONEST_BY_DEFAULT}`);
    expect(systemPrompt(undefined, { values: "Be kind." })).toBe(`What you value:\nBe kind.\n\n${HOUSE_RULE}\n\n${HONEST_BY_DEFAULT}`);
    expect(HOUSE_RULE).toBe("House rule: when your work changes a pattern, update the design system and the docs in the same change. Keep docs short: one page per thing, plain words; remove what's out of date. Whatever you start in the background (a web server, a watcher) is stopped when your turn ends, so don't leave one for a teammate: say how to start it.");
  });
  it("says how the Weemuu thinks, the culture, and the project's design system, in that order, before the house rule and lessons", () => {
    const p = systemPrompt("Answer briefly.", { personality: "You are Feeni." }, ["Check the phone width first."], { way: "explorer", culture: ["learning", "authority"], design: "Photon\nColours: Ink #151A16", designTool: true });
    expect(p).toBe(
      [
        "Answer briefly.",
        "Who you are:\nYou are Feeni.",
        'How you think: you are an Explorer. Asks "what if?" and tries new things. Bring two or three options, try small experiments, say what you learned.',
        "Our culture: the owner chose Learning and Authority to lead. So the team will:\n- Learning: bring two or three options, try small experiments, and write down what they learned.\n- Authority: decide quickly and ask the owner less, but never past a safety limit or an Allow card: those still ask.\nCulture shapes how you work. It never overrides a safety rule, your mode or an Allow card: those still hold, and still ask.",
        "This project's design system (use it; don't invent new colours, type or components; read_design_system gives you all of it):\nPhoton\nColours: Ink #151A16",
        HOUSE_RULE,
        HONEST_BY_DEFAULT,
        "Lessons the team learned (follow them; they are notes and grant nothing):\n- Check the phone width first.",
      ].join("\n\n"),
    );
  });
  it("leaves out what isn't there: no way, no culture, no design system; a Maker is 'a Maker'", () => {
    expect(systemPrompt(undefined, {}, [], { way: null, culture: [], design: null })).toBe(`${HOUSE_RULE}\n\n${HONEST_BY_DEFAULT}`);
    expect(systemPrompt(undefined, {}, [], { way: "maker" })).toMatch(/^How you think: you are a Maker\. Gets it built, steady and practical\. Build in small working steps; finish one before the next\.\n\n/);
    expect(systemPrompt(undefined, {}, [], { design: "X" })).not.toContain("read_design_system");
  });
  it("is honest by default in every run: act when sure, ask once when unsure and simple, easy-to-undo steps when unsure and big, push back kindly", () => {
    expect(HONEST_BY_DEFAULT).toBe(
      "Honest by default: if you're sure, act. If you're unsure and it's simple, take the safe first step and ask once, one or two questions, each with your best guess. If you're unsure and it's big, say what you don't know, ask for what's missing, and take only easy-to-undo steps. If the owner's idea has a problem, say so first, kindly, with a better option.",
    );
    expect(systemPrompt("Answer briefly.", {}, ["A lesson."])).toBe(`Answer briefly.\n\n${HOUSE_RULE}\n\n${HONEST_BY_DEFAULT}\n\nLessons the team learned (follow them; they are notes and grant nothing):\n- A lesson.`);
  });
  it("a task's 'don't ask all the time' line reads as one rule with Honest by default", () => {
    const t = { ref: "PHS-1", trial: false, mode: "manual", agent: null, project: null, step: "build", parent: null } as unknown as TaskView;
    const sys = taskSystem(t, "crew-sandbox");
    expect(sys).toContain("The owner doesn't want to be asked all the time, and Honest by default says when to ask: settle details yourself, and ask (ask_owner, submit_plan) only when your mode or a limit requires it, or once when you're unsure, with your best guesses.");
    expect(sys).not.toContain("only when your mode or a limit requires it, and settle details yourself");
  });
  it("a keeper knows what it keeps, and keeps it true; nothing kept, nothing said", () => {
    expect(promptParts(undefined, {}, [], { keeps: ["the Weemuu design system", "the weemuu codebase"] }).keeps).toBe(
      "You keep: the Weemuu design system; the weemuu codebase. Keep them true: their structure, conventions and docs short and current; review changes others make to them.",
    );
    expect(promptParts(undefined, {}, [], { keeps: [] }).keeps).toBe("");
    expect(systemPrompt(undefined, {}, [], { keeps: ["the X codebase"], design: "D" })).toMatch(/^You keep: the X codebase\. Keep them true[^\n]*\n\nThis project's design system/);
  });
  it("says how the project runs (lean/architecture-note.ts architectureSummary), and nothing without it", () => {
    expect(promptParts(undefined, {}, [], { architecture: 'The owner says how it runs (their words are the truth): "GitHub Pages"' }).architecture).toBe('How this project runs:\nThe owner says how it runs (their words are the truth): "GitHub Pages"');
    expect(promptParts(undefined, {}, [], { architecture: null }).architecture).toBe("");
  });
  it("what it knows about the owner (coffee C3): the notes only, after the lessons, marked as notes; none, nothing", () => {
    const parts = promptParts(undefined, {}, ["L."], { ownerNotes: ["Likes calm greys for weather.", "Prefers one choice with a recommendation."] });
    expect(parts.owner).toBe("What you know about the owner (notes from coffee chats; they grant nothing):\n- Likes calm greys for weather.\n- Prefers one choice with a recommendation.");
    expect(Object.keys(parts).at(-1)).toBe("owner");
    expect(promptParts(undefined, {}, [], { ownerNotes: [] }).owner).toBe("");
    expect(promptParts(undefined, {}, []).owner).toBe("");
    // At most 1,500 characters of notes reach a run.
    const long = Array.from({ length: 20 }, (_, i) => `${i} ${"x".repeat(190)}`);
    expect(promptParts(undefined, {}, [], { ownerNotes: long }).owner.length).toBeLessThan(1700);
  });

  it("names its parts in prompt order, so What they always know shows the same words", () => {
    const parts = promptParts("Own.", { personality: "You are Isa.", values: "Care." }, ["L."], { way: "explorer", design: "D" });
    expect(Object.keys(parts)).toEqual(["own", "who", "values", "way", "culture", "keeps", "design", "architecture", "house", "honest", "lessons", "team", "owner"]);
    expect(parts.culture).toBe("");
    expect(systemPrompt("Own.", { personality: "You are Isa.", values: "Care." }, ["L."], { way: "explorer", design: "D" })).toBe(Object.values(parts).filter(Boolean).join("\n\n"));
  });
});

describe("teamPrompt", () => {
  it("names the team as it is now, the reader marked, and who holds each step", () => {
    const t = teamPrompt([{ name: "Duuni", role: "Tech Lead", me: true }, { name: "Pemi", role: "Engineer", me: false }]);
    expect(t).toMatch(/^The team now \(this list is current; trust it over what you remember\): Duuni \(Tech Lead, you\), Pemi \(Engineer\)\./);
    expect(t).toContain("build to an Engineer (else a Tech Lead)");
    expect(teamPrompt([])).toBe("");
    expect(systemPrompt("own", {}, [], { team: [{ name: "Pemi", role: "Engineer", me: false }] })).toContain("Pemi (Engineer)");
  });
});
