import { describe, expect, it } from "vitest";
import { canMove, moveProject, moveRepo, rename, renameBrand, reposIn } from "./map-servers-view.ts";
import { addBrand, apply, boardOf, hideRefusal, refusedText, setHidden, savedText, changeCount, changes, closedText, describe as say, draftOf, isMapWaiting, isOrganiseState, mapLine, mapLinkText, NO_BRAND, saveLabel, undoLast, whereText, type OrganiseState } from "./organise-view.ts";

const S: OrganiseState = {
  brands: [
    { id: "atlas", name: "Atlas", fixed: false },
    { id: "photon", name: "Photon", fixed: false },
    { id: "weemuu", name: "Weemuu", fixed: true },
  ],
  projects: [
    { id: "atlas", name: "Atlas forecast", brandId: "atlas", repos: ["example-org/atlas", "example-org/atlas-api"], readYes: false, access: "off", busy: null, fixed: false, hidden: false, mayHide: null },
    { id: "insight", name: "Photon Insight", brandId: "photon", repos: ["example-org/photon-insight", "example-org/photon-map"], readYes: false, access: "off", busy: null, fixed: false, hidden: false, mayHide: null },
    { id: "lens", name: "Photon lens", brandId: "photon", repos: ["example-org/photon-licemodel"], readYes: false, access: "off", busy: `Work is open there ("Add the lens layer"). Move its repos once it's done or dropped.`, fixed: false, hidden: false, mayHide: null },
    { id: "streaming", name: "Photon streaming", brandId: "photon", repos: ["example-org/photon-streamer"], readYes: true, access: "read", busy: null, fixed: false, hidden: false, mayHide: null },
    { id: "sandbox", name: "Crew sandbox", brandId: null, repos: [], readYes: false, access: "off", busy: null, fixed: false, hidden: false, mayHide: null },
    { id: "weemuu", name: "Weemuu", brandId: "weemuu", repos: [], readYes: false, access: "off", busy: null, fixed: true, hidden: false, mayHide: null },
  ],
  map: { open: 17, lead: "Duuni" },
};

describe("organise projects: shapes", () => {
  it("checks the state and the map line before use", () => {
    expect(isOrganiseState(S)).toBe(true);
    expect(isOrganiseState({ ...S, projects: [{ ...S.projects[0], repos: "x" }] })).toBe(false);
    expect(isOrganiseState({ ...S, map: null })).toBe(false);
    expect(isOrganiseState(null)).toBe(false);
    expect(isMapWaiting({ open: 0, lead: null })).toBe(true);
    expect(isMapWaiting({ open: "2" })).toBe(false);
  });
});

describe("organise projects: the board", () => {
  it("puts each project under its main project, the owner's first, Weemuu's own last, then the ones with none", () => {
    const b = boardOf(S);
    expect(b.brands).toEqual(["atlas", "photon", "weemuu", NO_BRAND]);
    expect(b.projects.find((p) => p.key === "sandbox")!.brand).toBe(NO_BRAND);
    expect(reposIn(b, "insight")).toEqual(["example-org/photon-insight", "example-org/photon-map"]);
    expect(b.labels).toMatchObject({ atlas: "Atlas", [NO_BRAND]: "No main project" });
    expect(b.projects.find((p) => p.key === "weemuu")!.fixed).toBe(true);
  });

  it("says what each project has, and why a project takes no repo now", () => {
    expect(S.projects.map(whereText)).toEqual(["2 repos · Off", "2 repos · Off", "1 repo · work going on", "1 repo · Read", "0 repos · Off", "Weemuu's own look"]);
    // A project's level doesn't close it here: the server refuses a move that would widen (409 would_widen).
    expect(closedText(S, "streaming")).toBeNull();
    expect(closedText(S, "lens")).toMatch(/^Work is open there/);
    expect(closedText(S, "insight")).toBeNull();
  });

  it("never moves a repo out of a project with work going on, or into Weemuu's own; the level is the server's to check", () => {
    const b = boardOf(S);
    expect(canMove(b, "example-org/photon-map", "atlas")).toBe(true);
    expect(canMove(b, "example-org/photon-map", "sandbox")).toBe(true);
    expect(canMove(b, "example-org/photon-licemodel", "insight")).toBe(false);
    expect(canMove(b, "example-org/photon-map", "lens")).toBe(false);
    expect(canMove(b, "example-org/photon-map", "streaming")).toBe(true);
    expect(canMove(b, "example-org/photon-map", "weemuu")).toBe(false);
    expect(canMove(b, "example-org/photon-streamer", "insight")).toBe(true);
  });

  it("puts a project under another main project, or none; never Weemuu's own", () => {
    const b = boardOf(S);
    expect(moveProject(b, "lens", "atlas").projects.find((p) => p.key === "lens")!.brand).toBe("atlas");
    expect(moveProject(b, "atlas", NO_BRAND).projects.find((p) => p.key === "atlas")!.brand).toBe(NO_BRAND);
    expect(moveProject(b, "weemuu", "photon")).toBe(b);
    expect(moveProject(b, "lens", "photon")).toBe(b);
    expect(moveProject(b, "lens", "nope")).toBe(b);
  });

  it("renames a main project by its id, back to its own name drops the change", () => {
    const b = renameBrand(boardOf(S), "atlas", "earnest.io");
    expect(b.brandNames).toEqual({ atlas: "earnest.io" });
    expect(renameBrand(b, "atlas", "Atlas").brandNames).toEqual({});
    expect(renameBrand(b, "photon", "earnest.io")).toBe(b);
  });
});

describe("organise projects: changes, undo and save", () => {
  it("sends only what differs, and counts it", () => {
    let b = boardOf(S);
    expect(changes(S, b)).toEqual({});
    expect(changeCount(changes(S, b))).toBe(0);
    b = moveRepo(b, "example-org/photon-map", "atlas");
    b = rename(b, "insight", "Photon data");
    b = renameBrand(b, "atlas", "earnest.io");
    b = moveProject(b, "sandbox", "photon");
    b = moveProject(b, "insight", NO_BRAND);
    const body = changes(S, b);
    expect(body).toEqual({
      moves: [{ repo: "example-org/photon-map", to: "atlas" }],
      names: { insight: "Photon data" },
      brandNames: { atlas: "earnest.io" },
      brands: { insight: null, sandbox: "photon" },
    });
    expect(changeCount(body)).toBe(5);
    // Moved back is no move.
    expect(changes(S, moveRepo(b, "example-org/photon-map", "insight")).moves).toBeUndefined();
    expect(saveLabel(5)).toBe("Save 5 changes");
    expect(saveLabel(1)).toBe("Save 1 change");
    expect(saveLabel(0)).toBe("Nothing to save");
    expect(saveLabel(2, true)).toBe("Saving…");
  });

  it("+ New main project: an empty group first, named until renamed; Save makes it and puts projects under it", () => {
    const d0 = draftOf(boardOf(S));
    const d1 = apply(d0, addBrand(d0.board));
    expect(d1.board.brands[0]).toBe("new-1");
    expect(d1.past.at(-1)!.text).toBe("Added the main project New main project.");
    // A second one gets the next free name.
    expect(addBrand(d1.board).labels!["new-2"]).toBe("New main project 2");
    let b = renameBrand(d1.board, "new-1", "Oldbox");
    b = moveProject(b, "sandbox", "new-1");
    const body = changes(S, b);
    expect(body).toEqual({ newBrands: { "new-1": "Oldbox" }, brands: { sandbox: "new-1" } });
    expect(changeCount(body)).toBe(2);
    expect(undoLast(d1).board.brands).not.toContain("new-1");
  });

  it("undoes the last change, whatever it was, with its words", () => {
    let d = draftOf(boardOf(S));
    d = apply(d, moveRepo(d.board, "example-org/photon-map", "atlas"));
    d = apply(d, rename(d.board, "atlas", "Atlas app"));
    d = apply(d, moveProject(d.board, "lens", "atlas"));
    d = apply(d, renameBrand(d.board, "photon", "Photon AS"));
    expect(d.past.map((p) => p.text)).toEqual(["Moved photon-map to Atlas forecast.", "Renamed Atlas forecast to Atlas app.", "Put Photon lens under Atlas.", "Renamed the main project Photon to Photon AS."]);
    // A change that changes nothing isn't one.
    expect(apply(d, d.board)).toBe(d);
    d = undoLast(d);
    expect(d.board.brandNames).toEqual({});
    d = undoLast(undoLast(d));
    expect(changes(S, d.board)).toEqual({ moves: [{ repo: "example-org/photon-map", to: "atlas" }] });
    d = undoLast(undoLast(d));
    expect(changes(S, d.board)).toEqual({});
    expect(d.past).toEqual([]);
    expect(say(d.board, d.board)).toBeNull();
  });

  it("names the waiting map at the top and in the sidebar", () => {
    expect(mapLine(S.map)).toEqual({ lead: "Duuni's map of your servers waits: 17 proposed projects. ", link: "Review Duuni's map" });
    expect(mapLine({ open: 0, lead: "Duuni" })).toBeNull();
    expect(mapLinkText(S.map)).toBe("Review Duuni's map (17)");
    expect(mapLinkText({ open: 1, lead: null })).toBe("Review the map (1)");
    expect(mapLinkText(null)).toBeNull();
  });
});

describe("organise projects: after Save", () => {
  it("says which projects' architecture Weemuu reads again, and which not and why", () => {
    expect(isOrganiseState({ ...S, rereads: [{ projectId: "x", name: "X", started: true, why: null }] })).toBe(true);
    expect(isOrganiseState({ ...S, rereads: [{ projectId: "x" }] })).toBe(false);
    expect(savedText({})).toBe("Saved.");
    expect(
      savedText({
        rereads: [
          { projectId: "a", name: "Atlas forecast", started: false, why: "It has no cloned repo to read now." },
          { projectId: "i", name: "Photon Insight", started: true, why: null },
          { projectId: "o", name: "Photon ocean", started: true, why: null },
        ],
      }),
    ).toBe("Saved. Weemuu is reading the architecture of Photon Insight and Photon ocean again, from their repos as they are now (free, no agent). Not Atlas forecast: It has no cloned repo to read now.");
  });
});

describe("organise projects: a refused save", () => {
  it("says the server's words when a repo would go where the team may do more", () => {
    expect(refusedText(409, { error: "would_widen", message: "example-org/photon-map is at read in Photon Insight; Photon streaming is at work. Lower Photon streaming first, or raise Photon Insight." })).toMatch(/^example-org\/photon-map is at read/);
    expect(refusedText(409, { error: "would_widen" })).toMatch(/Lower that project's level first/);
    expect(refusedText(0, null)).toMatch(/can't reach/);
    expect(refusedText(400, { error: "bad_input" })).toBe("Weemuu couldn't save them. Try again.");
  });
});

describe("hiding", () => {
  it("hides on the board, saves only what differs, counts it and says it for Undo", () => {
    
    const b = boardOf(S);
    const hid = setHidden(b, "weemuu", true);
    expect(changes(S, hid)).toEqual({ hidden: { weemuu: true } });
    expect(changeCount(changes(S, hid))).toBe(1);
    expect(say(b, hid)).toBe("Hid Weemuu.");
    expect(say(hid, setHidden(hid, "weemuu", false))).toBe("Showed Weemuu again.");
    expect(changes(S, setHidden(hid, "weemuu", false))).toEqual({});
    // Saved hidden: on the board as hidden, and Show again is the change.
    const saved = { ...S, projects: S.projects.map((p) => (p.id === "sandbox" ? { ...p, hidden: true } : p)) };
    expect(boardOf(saved).hidden).toEqual({ sandbox: true });
    expect(changes(saved, setHidden(boardOf(saved), "sandbox", false))).toEqual({ hidden: { sandbox: false } });
    // The server's reason comes first; a project whose repos all moved out on the board may go.
    const read = { ...S, projects: S.projects.map((p) => (p.id === "streaming" ? { ...p, mayHide: "Photon streaming reads its repos. Turn it Off first, or move its repos out." } : p)) };
    expect(hideRefusal(read, boardOf(read), "streaming")).toMatch(/Turn it Off first/);
    const emptied = { ...boardOf(read), at: Object.fromEntries(Object.entries(boardOf(read).at).filter(([, k]) => k !== "streaming")) };
    expect(hideRefusal(read, emptied, "streaming")).toBeNull();
    expect(hideRefusal(read, boardOf(read), "weemuu")).toBeNull();
  });
});
