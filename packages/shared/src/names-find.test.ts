import { describe, expect, it } from "vitest";
import { atQuery, buildIndex, findNames, fold, holdsName, isCommonWord, rankNames, suggest, type NameEntry } from "./names-find.ts";

const entries: NameEntry[] = [
  { id: "project:photon-scan", kind: "project", name: "Photon Scan", key: "PHO", terms: ["example-org/photon-scan", "Scan"] },
  { id: "project:fargehjelp", kind: "project", name: "Fargehjelp Årlig", key: "FA", terms: ["example-org/colour-desk"] },
  { id: "project:kjaere", kind: "project", name: "Kjæreste", key: "KJ", terms: [] },
  { id: "repo:example-org/photon-camera", kind: "repo", name: "photon-camera", terms: ["example-org/photon-camera"] },
  { id: "weemuu:f", kind: "weemuu", name: "Formi", terms: [] },
  { id: "weemuu:d", kind: "weemuu", name: "Duuni", terms: [] },
  { id: "server:x", kind: "server", name: "fra-hel-lab03", terms: [] },
  { id: "design:i", kind: "design", name: "Photon icons", terms: [] },
];
const ix = buildIndex(entries, ["PHO", "WEE"]);
const names = (t: string) => findNames(t, ix).filter((f) => f.type === "name").map((f) => [f.said, ...("ids" in f ? f.ids : [])]);
const types = (t: string) => findNames(t, ix).map((f) => `${f.type}:${f.said}`);

describe("fold", () => {
  it("folds æ ø å and case, both ways", () => {
    expect(fold("Æble Øst Årlig")).toBe("aeble ost arlig");
    expect(names("hva med fargehjelp arlig?")).toEqual([["fargehjelp arlig", "project:fargehjelp"]]);
    expect(names("hva med Fargehjelp Årlig?")).toEqual([["Fargehjelp Årlig", "project:fargehjelp"]]);
    expect(names("Er kjaereste klar?")).toEqual([["kjaereste", "project:kjaere"]]);
  });
});

describe("findNames", () => {
  it("takes Norwegian and English endings", () => {
    expect(names("Er Scan-prosjektet ferdig?")[0]?.[1]).toBe("project:photon-scan");
    expect(names("Photon Scan's tests")[0]).toEqual(["Photon Scan's", "project:photon-scan"]);
    expect(names("Duunis svar")[0]).toEqual(["Duunis", "weemuu:d"]);
    expect(names("photon-cameraen er tom")[0]?.[1]).toBe("repo:example-org/photon-camera");
  });
  it("finds the longest name of up to four words, not across punctuation", () => {
    expect(names("look at photon scan now")).toEqual([["photon scan", "project:photon-scan"]]);
    expect(names("photon, scan")).toEqual([]);
    expect(names("example-org/photon-camera and photon camera")).toEqual([
      ["example-org/photon-camera", "repo:example-org/photon-camera"],
      ["photon camera", "repo:example-org/photon-camera"],
    ]);
  });
  it("finds KEY-n only for keys in use", () => {
    expect(names("PHO-12, pho-3.2, PHO-21.d1 and WEE-16")).toEqual([
      ["PHO-12", "record:PHO-12"],
      ["pho-3.2", "record:PHO-3.2"],
      ["PHO-21.d1", "record:PHO-21.d1"],
      ["WEE-16", "record:WEE-16"],
    ]);
    expect(types("UTF-8 and ISO-9001 and ABC-12")).toEqual([]);
    expect(names("the PHO key")).toEqual([["PHO", "project:photon-scan"]]);
    expect(names("pho is a soup")).toEqual([]);
  });
  it("keeps the common-word rule: @, project, a capital mid-sentence; a maybe at a sentence's start", () => {
    expect(isCommonWord("Scan")).toBe(true);
    expect(isCommonWord("Photon Scan")).toBe(false);
    expect(types("scan the code")).toEqual([]);
    expect(types("we should scan it")).toEqual([]);
    expect(types("Scan is slow. Then Scan broke")).toEqual(["maybe:Scan", "name:Scan"]);
    expect(types("@scan is slow")).toEqual(["name:@scan"]);
    expect(types("the project scan is slow")).toEqual(["name:scan"]);
    expect(types("prosjekt scan er tregt")).toEqual(["name:scan"]);
    expect(types("Ja. Scan er tregt")).toEqual(["maybe:Scan"]);
  });
  it("needs @ or a capital for a design's title", () => {
    expect(types("the photon icons are new")).toEqual([]);
    expect(types("the Photon icons are new")).toEqual(["name:Photon icons"]);
  });
  it("suggests only for name-like words, within two edits", () => {
    expect(types("formel for lus")).toEqual([]);
    expect(types("the formel")).toEqual([]);
    expect(findNames("photon-camra needs a library", ix)).toEqual([{ type: "guess", start: 0, end: 12, said: "photon-camra", ids: ["repo:example-org/photon-camera"] }]);
    expect(types("ask formy")).toEqual([]);
    expect(types("ask Formy")).toEqual(["guess:Formy"]);
    expect(types("ask @Fxrmyq")).toEqual(["unknown:@Fxrmyq"]);
    expect(types("deploy to fra-hel-lab3")).toEqual(["guess:fra-hel-lab3"]);
    expect(suggest(ix, "Duni")).toEqual([]);
    expect(suggest(ix, "Duunii")).toEqual(["weemuu:d"]);
  });
  it("finds nothing in an e-mail address", () => {
    expect(types("mail ada@photon-camera.no or duuni@x.no")).toEqual([]);
  });
  it("names a GitHub link's repo, with its pull request or issue", () => {
    expect(findNames("see https://github.com/example-org/photon-camera/issues/7.", ix)).toEqual([
      { type: "name", start: 4, end: 57, said: "https://github.com/example-org/photon-camera/issues/7", repo: "example-org/photon-camera", ids: ["repo:example-org/photon-camera"], ref: { kind: "issue", number: 7 } },
    ]);
    expect(types("https://github.com/x/y and https://example.com/photon-camera")).toEqual(["unknown:https://github.com/x/y"]);
  });
  it("skips ranges the composer mapped", () => {
    expect(findNames("@Photon Scan and Duuni", ix, { skip: [{ start: 0, end: 12 }] }).map((f) => f.said)).toEqual(["Duuni"]);
  });
});

describe("atQuery", () => {
  it("opens at the start, after a space or (, never in an e-mail address", () => {
    expect(atQuery("@pho", 4)).toEqual({ start: 0, query: "pho" });
    expect(atQuery("hi (@pho", 8)).toEqual({ start: 4, query: "pho" });
    expect(atQuery("ada@pho", 11)).toBeNull();
    expect(atQuery("@pho scan", 9)).toBeNull();
  });
});

describe("rankNames", () => {
  it("puts word starts and keys before letters in order, three per group", () => {
    const g = rankNames(entries, "pho");
    expect(g.map((x) => x.kind)).toEqual(["project", "repo", "design"]);
    expect(g[0]!.entries.map((e) => e.name)).toEqual(["Photon Scan"]);
    expect(rankNames(entries, "cam")[0]!.entries[0]!.name).toBe("photon-camera");
    expect(rankNames(entries, "fa")[0]!.entries[0]!.name).toBe("Fargehjelp Årlig");
    expect(rankNames(entries, "fhl").flatMap((x) => x.entries.map((e) => e.name))).toEqual(["Fargehjelp Årlig", "fra-hel-lab03"]);
    expect(rankNames(entries, "zzz")).toEqual([]);
  });
});

describe("holdsName", () => {
  it("says whether a mapped range still holds the entry's name", () => {
    expect(holdsName("@Photon Scan", entries[0]!)).toBe(true);
    expect(holdsName("Scan-prosjektet", entries[0]!)).toBe(true);
    expect(holdsName("PHO", entries[0]!)).toBe(true);
    expect(holdsName("Photon Map", entries[0]!)).toBe(false);
    expect(holdsName("photon-camera", entries[3]!)).toBe(true);
    expect(holdsName("@Formi", entries[3]!)).toBe(false);
  });
});

describe("speed", () => {
  it("matches a 4,000-character message against 300 repos and 5,000 records in under 15 ms", () => {
    const many: NameEntry[] = [];
    for (let i = 0; i < 300; i++) many.push({ id: `repo:o/repo-${i}`, kind: "repo", name: `repo-${i}-service`, terms: [`o/repo-${i}-service`] });
    for (let i = 0; i < 40; i++) many.push({ id: `project:p${i}`, kind: "project", name: `Project Number ${i}`, key: `P${i}`, terms: [] });
    const big = buildIndex(many, ["WEE", ...Array.from({ length: 40 }, (_, i) => `P${i}`)]);
    const words = "please check repo-12-service and P3-4999 then Project Number 7 with some long text around it and repo-299-servce too";
    let text = "";
    while (text.length < 4000) text += `${words}. `;
    text = text.slice(0, 4000);
    findNames(text, big);
    const runs = 5;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) findNames(text, big);
    expect((performance.now() - t0) / runs).toBeLessThan(15);
  });
});

describe("one word, several things (28 Nov, live)", () => {
  const camera = (extra: NameEntry[]) => {
    const i = buildIndex(extra, []);
    return (t: string) => findNames(t, i).map((f) => [f.type, f.said, ...("ids" in f ? f.ids : [])]);
  };
  it("now: the group, a project in it with the same name and its repo: the project wins", () => {
    const find = camera([
      { id: "project:photon-camera", kind: "project", name: "Photon Camera", key: "PC", terms: ["example-org/photon-camera"], groupTerms: ["photon-camera"] },
      { id: "project:kamera-app", kind: "project", name: "Kamera-app", key: "KAM", terms: ["example-org/camera-app"], groupTerms: ["photon-camera"] },
      // The same repo as a picked repo, as if the list had kept it: a project wins over the repo it owns.
      { id: "repo:example-org/photon-camera", kind: "repo", name: "photon-camera", terms: ["example-org/photon-camera"] },
    ]);
    expect(find("make a design library for photon-camera")).toEqual([["name", "photon-camera", "project:photon-camera"]]);
    expect(find("@photon-camera")).toEqual([["name", "@photon-camera", "project:photon-camera"]]);
    expect(find("example-org/photon-camera")).toEqual([["name", "example-org/photon-camera", "project:photon-camera"]]);
  });
  it("before: the group and a connected repo with no project: the repo wins", () => {
    const find = camera([
      { id: "project:kamera-app", kind: "project", name: "Kamera-app", key: "KAM", terms: ["example-org/camera-app"], groupTerms: ["photon-camera"] },
      { id: "repo:example-org/photon-camera", kind: "repo", name: "photon-camera", terms: ["example-org/photon-camera"] },
    ]);
    expect(find("make a design library for photon-camera")).toEqual([["name", "photon-camera", "repo:example-org/photon-camera"]]);
  });
  it("a group alone stands for its projects; two things of one rank still ask", () => {
    const find = camera([
      { id: "project:a", kind: "project", name: "Kamera-app", terms: [], groupTerms: ["Photon Kamera"] },
      { id: "project:b", kind: "project", name: "Kamera-web", terms: [], groupTerms: ["Photon Kamera"] },
      { id: "repo:x/aperture", kind: "repo", name: "aperture", terms: ["x/aperture"] },
      { id: "project:aperture", kind: "project", name: "Aperture", terms: ["y/aperture-app"] },
    ]);
    expect(find("Photon Kamera")).toEqual([["name", "Photon Kamera", "project:a", "project:b"]]);
    expect(find("about Aperture")).toEqual([["name", "Aperture", "repo:x/aperture", "project:aperture"]]);
    expect(holdsName("Photon Kamera", { id: "project:a", kind: "project", name: "Kamera-app", terms: [], groupTerms: ["Photon Kamera"] })).toBe(true);
  });
});
