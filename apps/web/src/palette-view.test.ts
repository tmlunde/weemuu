import { describe, expect, it } from "vitest";
import { commandQuery, findAll, GLOBAL_COMMANDS, matchCommands, slashOrder, TELL_COMMAND, nameFinds } from "./palette-view.ts";

describe("the / palette", () => {
  it("is a command once the text starts with a slash, and only then", () => {
    expect(commandQuery("/")).toBe("");
    expect(commandQuery("/To")).toBe("to");
    expect(commandQuery("/rem")).toBe("rem");
    expect(commandQuery("/remember Answer in Norwegian.")).toBeNull();
    expect(commandQuery("hello /tools")).toBeNull();
    expect(commandQuery("/tools\nand more")).toBeNull();
  });

  it("puts names that start with the words first, then names and descriptions that hold them", () => {
    expect(matchCommands(GLOBAL_COMMANDS, "t").map((c) => c.name).slice(0, 2)).toEqual(["/team", "/tools"]);
    expect(matchCommands(GLOBAL_COMMANDS, "project")[0]!.name).toBe("/projects");
    expect(matchCommands(GLOBAL_COMMANDS, "github").map((c) => c.name)).toEqual(["/new project", "/connections"]);
    expect(matchCommands(GLOBAL_COMMANDS, "")).toHaveLength(GLOBAL_COMMANDS.length);
    expect(matchCommands(GLOBAL_COMMANDS, "nothing like it")).toEqual([]);
  });

  it("gives every command a slash, a sentence, and somewhere to go", () => {
    for (const c of GLOBAL_COMMANDS) {
      expect(c.name).toMatch(/^\/[a-z ]+$/);
      expect(c.what.length).toBeGreaterThan(8);
      expect(c.href ?? c.run).toBeTruthy();
    }
  });
});

describe("⌘K: find anything", () => {
  const projects = [{ id: "map", name: "Photon Map", brand: "Photon", href: "/project-chat.html?id=map" }];
  const o = { commands: GLOBAL_COMMANDS, projects, lead: "Duuni" };

  it("opens a name like PHO-12 as its record, first", () => {
    expect(findAll("pho-12", o)[0]).toMatchObject({ kind: "Record", label: "PHO-12", href: "/n.html?PHO-12" });
    expect(findAll("pho-12.2", o)[0]!.label).toBe("PHO-12.2");
  });

  it("finds pages and actions, then projects by name or main project", () => {
    const found = findAll("map", o);
    expect(found[0]).toMatchObject({ kind: "Go to", label: "/map servers" });
    expect(found.find((f) => f.kind === "Project")).toMatchObject({ label: "Photon Map", hint: "Photon" });
    expect(findAll("photon", o).some((f) => f.label === "Photon Map")).toBe(true);
  });

  it("lists actions as a composer does after a slash", () => {
    expect(findAll("/to", o).map((f) => f.label)[0]).toBe("/tools");
    expect(findAll("/to", o).every((f) => f.kind !== "Project")).toBe(true);
  });

  it("hands anything else to the Tech Lead, last, and nothing when there is none", () => {
    const f = findAll("why do uploads fail", o);
    expect(f.at(-1)).toMatchObject({ kind: "Ask", ask: "why do uploads fail" });
    expect(findAll("why", { ...o, lead: null }).some((x) => x.kind === "Ask")).toBe(false);
    expect(findAll("", o).some((x) => x.kind === "Ask")).toBe(false);
  });

  it("has Tell Duuni as an action", () => {
    let told = false;
    expect(TELL_COMMAND(null, () => undefined)).toMatchObject({ name: "/tell tech lead", what: "Tell the Tech Lead something, from any page (C)" });
    const c = TELL_COMMAND("Duuni", () => (told = true));
    expect(c.name).toBe("/tell duuni");
    c.run!();
    expect(told).toBe(true);
    expect(findAll("tell", { ...o, commands: [c, ...GLOBAL_COMMANDS] })[0]).toMatchObject({ kind: "Action", label: "/tell duuni" });
  });
});

describe("the slash menu's order", () => {
  it("puts /plan, /show, /waiting and /undo first, and the Setup group last", () => {
    const page = [
      { name: "/remember", what: "w" },
      { name: "/undo", what: "w" },
      { name: "/show", what: "w" },
      { name: "/plan", what: "w" },
    ];
    const names = slashOrder([...page, ...GLOBAL_COMMANDS]).map((c) => c.name);
    expect(names.slice(0, 4)).toEqual(["/plan", "/show", "/waiting", "/undo"]);
    expect(names.slice(-4)).toEqual(["/new project", "/hire", "/map servers", "/organise projects"]);
    expect(names).toContain("/remember");
    expect(new Set(names).size).toBe(names.length);
  });
  it("keeps the order it has where none of the first four are there", () => {
    expect(slashOrder([{ name: "/b", what: "" }, { name: "/a", what: "" }]).map((c) => c.name)).toEqual(["/b", "/a"]);
  });
});

describe("⌘K's names (mentions choice 23)", () => {
  const names = [
    { id: "project:p", kind: "project" as const, name: "Photon Scan", terms: [] },
    { id: "repo:example-org/photon-camera", kind: "repo" as const, name: "photon-camera", terms: [] },
    { id: "weemuu:kooti", kind: "weemuu" as const, name: "Kooti", terms: [], role: "Tester" },
  ];
  it("come after pages and actions, without projects (they are listed already)", () => {
    expect(nameFinds(names, "pho").map((f) => [f.kind, f.label, f.href])).toEqual([["Repo", "photon-camera", "/connections.html"]]);
    expect(nameFinds(names, "@koo")).toEqual([{ kind: "Weemuu", label: "Kooti", hint: "Tester", href: "/chat.html?agent=kooti" }]);
    const all = findAll("koo", { commands: [], projects: [], lead: "Duuni", names });
    expect(all.map((f) => f.kind)).toEqual(["Weemuu", "Ask"]);
  });
});
