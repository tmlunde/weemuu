import { describe, expect, it } from "vitest";
import {
  boardFrom,
  brandsFrom,
  canMove,
  brandName,
  nameOf,
  rename,
  renameBrand,
  split,
  chosenCount,
  createBody,
  createLabel,
  dragHint,
  foundText,
  groups,
  isMapState,
  landingText,
  movedText,
  moveRepo,
  newLabel,
  newProject,
  reposIn,
  serverLine,
  toggle,
  trayText,
  TRAY,
  undo,
  type MapState,
  type Proposed,
} from "./map-servers-view.ts";

const p = (key: string, brand: string, sure: boolean, servers: Proposed["servers"] = []): Proposed => ({ key, brand, name: key, about: null, repos: [`example-org/${key}`], servers, sites: [], why: "", sure, evidence: [] });
const proposal: NonNullable<MapState["proposal"]> = {
  id: "x",
  at: "2026-11-25T10:00:00Z",
  brands: ["Photon", "earnest.io", "Quillo"],
  summary: "",
  projects: [p("ledger", "earnest.io", false), p("receiver", "Photon", true, [{ id: "s1", label: "eu-b-photon01", dirs: ["/home/photon/r"] }])],
  unplaced: { repos: ["example-org/oldbox"], running: [{ server: "eu-b-photon01", what: "photon-analyzer" }] },
  created: null,
};

describe("Map my servers on the page", () => {
  it("reads the owner's main projects as they'd write them", () => {
    expect(brandsFrom("Photon, earnest.io, Greenleaf, Weemuu and Quillo")).toEqual(["Photon", "earnest.io", "Greenleaf", "Weemuu", "Quillo"]);
    expect(brandsFrom(" photon ,Photon,, ")).toEqual(["photon"]);
  });

  it("groups the projects in the owner's order and says what it's sure of", () => {
    expect(groups(proposal).map((g) => [g.brand, g.projects.map((x) => x.key)])).toEqual([["Photon", ["receiver"]], ["earnest.io", ["ledger"]]]);
    expect(foundText(boardFrom(proposal))).toBe(
      "1 running on your servers, under 1 main one, ticked. 1 more comes from repos that don't run on a server I read: below, unticked. 1 thing runs with no repo, and 1 repo I couldn't place.",
    );
    expect([createLabel(0), createLabel(1), createLabel(11), createLabel(11, 3), createLabel(0, 1)]).toEqual(["Keep at least one", "Create 1 project", "Create 11 projects", "Create 11 projects, place 3", "Place 1 project"]);
    const moved = { ...proposal, projects: [...proposal.projects, { ...proposal.projects[0]!, key: "m1", name: "Photon map", repos: ["example-org/photon-map"], move: { projectId: "map" } }] };
    expect(foundText(boardFrom(moved))).toMatch(/^2 running on your servers, under 2 main ones, ticked\. One is a project you have already: it's placed, not made\. 1 more comes/);
    const guessed = { ...proposal, projects: [...proposal.projects, p("tiles", "earnest.io", false, [{ id: "s1", label: "x", dirs: [] }])], unplaced: { repos: [], running: [] } };
    expect(foundText(boardFrom(guessed))).toBe("2 running on your servers, under 2 main ones, ticked. One is a guess, from names alone. 1 more comes from repos that don't run on a server I read: below, unticked.");
  });

  it("tells each server's state in a line", () => {
    const s = { id: "s1", label: "x", surveying: false, error: null, folders: 1, sites: 2 };
    expect(serverLine(s)).toEqual({ text: "1 folder · 2 web addresses", tone: "ok" });
    expect(serverLine({ ...s, surveying: true }).tone).toBe("busy");
    expect(serverLine({ ...s, error: "Press Test on this server first." })).toEqual({ text: "Press Test on this server first.", tone: "bad" });
    expect(isMapState({ phase: "idle", servers: [], proposal: null })).toBe(true);
    expect(isMapState({ phase: "idle" })).toBe(false);
  });
});

describe("the landing's board", () => {
  // Live-shaped: two main projects, a sure one, a guess, one there is already, and two left over.
  const live: NonNullable<MapState["proposal"]> = {
    ...proposal,
    brands: ["Photon", "earnest.io"],
    projects: [
      { ...p("receiver", "Photon", true, [{ id: "s1", label: "eu-b-photon01", dirs: ["/home/photon/r"] }]), sites: ["app.photon.example"], repos: ["example-org/photon-receiver"] },
      { ...p("insight", "Photon", false), repos: ["example-org/photon-insight"] },
      { ...p("map", "Photon", false), name: "Photon map", repos: ["example-org/photon-map"], move: { projectId: "map" } },
      { ...p("apis", "earnest.io", true, [{ id: "s2", label: "eu-a-earnest02", dirs: [] }]), repos: ["example-org/lumen-api", "example-org/solar-api"] },
    ],
    unplaced: { repos: ["example-org/oldbox", "example-org/photon-camera"], running: [{ server: "eu-b-photon01", what: "photon-analyzer" }] },
  };

  it("puts each repo in its project or the tray, and says where each runs and how sure", () => {
    const b = boardFrom(live);
    expect(b.brands).toEqual(["Photon", "earnest.io"]);
    expect(b.projects.map((x) => [x.key, x.sure, x.where])).toEqual([
      ["receiver", "sure", "eu-b-photon01 · app.photon.example"],
      ["insight", "guess", "not running on a server I can read"],
      ["map", "here", "already a project"],
      ["apis", "sure", "eu-a-earnest02"],
    ]);
    expect(reposIn(b, TRAY)).toEqual(["example-org/oldbox", "example-org/photon-camera"]);
    // What runs on a server (or is a project already) is ticked; a project from a repo alone waits for a tick.
    expect(split(b).running.map((x) => x.key)).toEqual(["receiver", "map", "apis"]);
    expect(split(b).githubOnly.map((x) => x.key)).toEqual(["insight"]);
    expect(chosenCount(b)).toBe(3);
    expect(landingText(b, "Kari")).toEqual({
      lead: "Welcome, Kari. While you set up, I read your code and your servers. Here's what runs, as projects: ",
      count: "3 under 2 main ones",
      rest: ". 1 more comes from repos that don't run on a server I read: they're below, unticked, for you to pick. Tap a name to rename it, drag a repo to move it.",
    });
    expect(trayText(b)).toBe("Repos that don't run anywhere I can read, and that I couldn't place. Drag one into a project, or leave it here.");
    // Nothing changed: Create sends the keys alone, as before.
    expect(createBody(b, "pr1")).toEqual({ proposalId: "pr1", keys: ["receiver", "map", "apis"] });
    expect(createBody(toggle(b, "insight"), "pr1").keys).toEqual(["receiver", "insight", "map", "apis"]);
  });

  it("moves a repo, makes a new project from one, leaves one out, and Undo takes the last back", () => {
    let b = boardFrom(live);
    b = moveRepo(b, "example-org/solar-api", "receiver");
    expect(movedText(b)).toEqual({ verb: "Moved", repo: "solar-api", tail: " to receiver." });
    b = newProject(b, "example-org/photon-camera", "Photon");
    expect(movedText(b)).toEqual({ verb: "Made a new project from", repo: "photon-camera", tail: ", under Photon. Tap its name to rename it." });
    expect(b.projects.at(-1)).toEqual({ key: "n1", brand: "Photon", name: "photon-camera", where: "no server yet · from your repo", sure: "new", fixed: false, runs: false });
    b = moveRepo(b, "example-org/photon-insight", TRAY);
    expect(movedText(b)!.tail).toBe(" to Couldn't place.");
    // insight runs nowhere, so it starts unticked.
    expect(chosenCount(b)).toBe(4);
    expect(createBody(b, "pr1")).toEqual({
      proposalId: "pr1",
      keys: ["receiver", "map", "apis"],
      repos: { receiver: ["example-org/photon-receiver", "example-org/solar-api"], apis: ["example-org/lumen-api"] },
      add: [{ brand: "Photon", name: "photon-camera", repos: ["example-org/photon-camera"] }],
    });
    // Undo takes the last move back only.
    b = undo(b);
    expect(b.at["example-org/photon-insight"]).toBe("insight");
    expect(movedText(b)).toBeNull();
    expect(undo(b)).toBe(b);
    // Undo of a new project takes the project away too.
    const made = undo(newProject(boardFrom(live), "example-org/oldbox", "earnest.io"));
    expect(made.projects.map((x) => x.key)).toEqual(["receiver", "insight", "map", "apis"]);
    expect(made.at["example-org/oldbox"]).toBe(TRAY);
  });

  it("renames projects and main projects before Create, and sends only what changed", () => {
    let b = boardFrom(live);
    b = rename(b, "receiver", "  Sound   receiver ");
    expect(nameOf(b, "receiver")).toBe("Sound receiver");
    b = renameBrand(b, "Photon", "Photon AS");
    expect(brandName(b, "Photon")).toBe("Photon AS");
    // Not to another main project's name, not empty, not too long, no markup, not a project there is already.
    expect(renameBrand(b, "Photon", "EARNEST.IO")).toBe(b);
    expect(rename(b, "apis", " ")).toBe(b);
    expect(rename(b, "apis", "x".repeat(61))).toBe(b);
    expect(rename(b, "apis", "<b>")).toBe(b);
    expect(rename(b, "map", "Other")).toBe(b);
    // A new project carries its name itself.
    b = newProject(b, "example-org/photon-camera", "Photon");
    b = rename(b, "n1", "Camera");
    expect(createBody(b, "pr1")).toEqual({
      proposalId: "pr1",
      keys: ["receiver", "map", "apis"],
      add: [{ brand: "Photon", name: "Camera", repos: ["example-org/photon-camera"] }],
      names: { receiver: "Sound receiver" },
      brandNames: { Photon: "Photon AS" },
    });
    // Typing the first name again drops the rename; a name on an unticked project isn't sent.
    expect(createBody(rename(b, "receiver", "receiver"), "pr1").names).toBeUndefined();
    expect(createBody(rename(b, "insight", "Insight"), "pr1").names).toEqual({ receiver: "Sound receiver" });
  });

  it("leaves a project there is already as it is: nothing moves into or out of it", () => {
    const b = boardFrom(live);
    expect(canMove(b, "example-org/photon-map", "receiver")).toBe(false);
    expect(canMove(b, "example-org/oldbox", "map")).toBe(false);
    expect(moveRepo(b, "example-org/photon-map", TRAY)).toBe(b);
    expect(newProject(b, "example-org/photon-map", "Photon")).toBe(b);
    expect(canMove(b, "example-org/oldbox", "receiver")).toBe(true);
    expect(canMove(b, "example-org/oldbox", TRAY)).toBe(false);
    expect(canMove(b, null, "receiver")).toBe(false);
    // A project takes five repos at most, as the server does.
    const full = { ...b, at: { ...b.at, "o/a": "receiver", "o/b": "receiver", "o/c": "receiver", "o/d": "receiver", "o/e": "receiver" } };
    expect(canMove(full, "example-org/oldbox", "receiver")).toBe(false);
    expect(newProject(b, "example-org/oldbox", "Nope")).toBe(b);
  });

  it("words the drag: the hint, and each main project's New project target", () => {
    expect(dragHint(null)).toBe("Drag a repo to another project · or tap it, then Move here");
    expect(dragHint("example-org/oldbox")).toBe("Moving oldbox: tap Move here on a project, or tap it again to cancel");
    expect(newLabel("Photon", { hot: true, picked: null, live: true })).toBe("Drop to make a new Photon project");
    expect(newLabel("Photon", { hot: false, picked: "example-org/oldbox", live: true })).toBe("New Photon project with oldbox");
    expect(newLabel("Photon", { hot: false, picked: null, live: true })).toBe("New Photon project");
    expect(newLabel("Photon", { hot: false, picked: null, live: false })).toBe("New project · drop a repo here");
  });
});
