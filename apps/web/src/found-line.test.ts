import { buildIndex, type NameEntry } from "@workforce/shared/names-find";
import { describe, expect, it } from "vitest";
import { foundItems, langOf, type ListedEntry } from "./found-line.ts";

// Live-shaped (28 Nov): a group photon-camera holding Kamera-app, the repo photon-camera with no project.
const entries: (NameEntry & ListedEntry)[] = [
  { id: "project:photon-scan", kind: "project", name: "Photon Scan", key: "PHO", terms: ["example-org/photon-scan", "Scan"], canRead: true },
  { id: "project:kamera-app", kind: "project", name: "Kamera-app", key: "KAM", terms: ["example-org/camera-app"], groupTerms: ["photon-camera"], canRead: true },
  { id: "repo:example-org/photon-camera", kind: "repo", name: "photon-camera", terms: ["example-org/photon-camera"], picked: true },
  { id: "project:vista", kind: "project", name: "Vista", key: "VAN", terms: [], canRead: false },
  { id: "project:bok", kind: "project", name: "Bok", key: "BOK", terms: ["example-org/bok-api"], canRead: true },
  { id: "project:bok-2", kind: "project", name: "Bok", key: "HV", terms: [], canRead: true },
  { id: "weemuu:formi", kind: "weemuu", name: "Formi", terms: [], role: "Industrial Designer" },
  { id: "repo:tmlunde/crew-sandbox", kind: "repo", name: "crew-sandbox", terms: ["tmlunde/crew-sandbox"] },
];
const ix = buildIndex(entries, ["PHO", "VAN", "KAM", "BOK", "HV"]);
const byId = new Map(entries.map((e) => [e.id, e as ListedEntry]));
const items = (t: string, o: { removed?: string[]; dismissed?: string[] } = {}) =>
  foundItems(t, ix, byId, [], new Set(o.removed ?? []), new Set(o.dismissed ?? [])).map((i) => [i.type, i.said, ...("id" in i ? [i.id] : []), ...("note" in i && i.note ? [i.note] : []), ...("choices" in i ? i.choices.map((c) => c.id) : [])]);

describe("the found line", () => {
  it("says photon-camera is not connected (the repo wins over the group)", () => {
    expect(items("make a design library for photon-camera with the same type as Photon Scan")).toEqual([
      ["name", "photon-camera", "repo:example-org/photon-camera", "not connected"],
      ["name", "Photon Scan", "project:photon-scan"],
    ]);
  });
  it("draws a grey maybe for a common word at a sentence's start, and nothing for formel", () => {
    expect(items("Vista er nede")).toEqual([["maybe", "Vista", "project:vista"]]);
    expect(items("Vi trenger en formel for dette")).toEqual([]);
  });
  it("asks which one between two of the same rank, and did you mean for a near miss", () => {
    expect(items("deploy @Bok now")).toEqual([["which", "@Bok", "project:bok", "project:bok-2"]]);
    expect(items("is crew-sandbx ready?")).toEqual([["which", "crew-sandbx", "repo:tmlunde/crew-sandbox"]]);
  });
  it("leaves an e-mail address alone and says no such name for an unknown @word", () => {
    expect(items("mail ada@photon.example")).toEqual([]);
    expect(items("ask @Nobody")).toEqual([["none", "@Nobody", "no such name"]]);
  });
  it("leaves out what the owner took out, and a dismissed question", () => {
    expect(items("Photon Scan and @formi", { removed: ["project:photon-scan"] })).toEqual([["name", "@formi", "weemuu:formi", "Industrial Designer"]]);
    expect(items("ask @Nobody", { dismissed: ["at:@nobody"] })).toEqual([]);
  });
  it("shows a picked range with its note, before anything found as typed", () => {
    const t = "@Vista and Photon Scan";
    const out = foundItems(t, ix, byId, [{ start: 0, end: 11, id: "project:vista", said: "@Vista" }], new Set());
    expect(out.map((i) => [i.type, i.said, "mapped" in i && i.mapped, "note" in i ? i.note : ""])).toEqual([
      ["name", "@Vista", true, "no read yes"],
      ["name", "Photon Scan", false, ""],
    ]);
  });
  it("says a project with the read yes but no clone has no clone yet, not no read yes", () => {
    const e = { id: "project:scan2", kind: "project" as const, name: "Skann", key: "SK", terms: [], canRead: false, readYes: true };
    const out = foundItems("is Skann up?", buildIndex([e], ["SK"]), new Map([[e.id, e]]), [], new Set());
    expect(out[0]).toMatchObject({ id: "project:scan2", note: "no clone yet" });
  });
  it("speaks the owner's language", () => {
    expect(langOf("Vista er nede, kan du se?")).toBe("no");
    expect(langOf("make a library for photon-camera")).toBe("en");
    expect(foundItems("lag et bibliotek for photon-camera", ix, byId, [], new Set())[0]).toMatchObject({ note: "ikke koblet til" });
  });
});
