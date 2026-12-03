import { describe, expect, it } from "vitest";
import { splitServers, sentHref, sentRanges, typedNames } from "./name-links.ts";

describe("server names in a line (step 14, change 3)", () => {
  const labels = new Map([["eu-a-earnest01", "c1"], ["eu-a-earnest0", "c2"]]);
  it("links whole server names, the longest first", () => {
    expect(splitServers("eu-a-earnest01 is at 81% disk, fix it", labels)).toEqual([{ server: "eu-a-earnest01", id: "c1" }, { text: " is at 81% disk, fix it" }]);
    expect(splitServers("On eu-a-earnest01.", labels)).toEqual([{ text: "On " }, { server: "eu-a-earnest01", id: "c1" }, { text: "." }]);
  });
  it("leaves names inside other words and hostnames alone", () => {
    expect(splitServers("eu-a-earnest012 and x.eu-a-earnest01 and eu-a-earnest01.example.no", labels)).toEqual([{ text: "eu-a-earnest012 and x.eu-a-earnest01 and eu-a-earnest01.example.no" }]);
    expect(splitServers("nothing", new Map())).toEqual([{ text: "nothing" }]);
  });
});

describe("a sent message's names", () => {
  const text = "ask @Kooti about Photon Scan";
  it("keeps the stored names that still sit where they were said, in order", () => {
    const names = [
      { said: "Photon Scan", start: 17, end: 28, kind: "project", id: "project:photon-scan", state: "ok" },
      { said: "@Kooti", start: 4, end: 10, kind: "weemuu", id: "weemuu:k", state: "ok" },
      { said: "x", start: 0, end: 3, kind: null, id: null, state: "did_you_mean" },
      { said: "@Nobody", start: 4, end: 11, kind: null, id: "weemuu:n", state: "no_such_name" },
      { said: "moved", start: 0, end: 5, kind: "project", id: "project:bok", state: "ok" },
      { said: "@Kooti", start: 4, end: 999, kind: "weemuu", id: "weemuu:k", state: "ok" },
    ];
    expect(sentRanges(text, names).map((n) => n.id)).toEqual(["weemuu:k", "project:photon-scan"]);
    expect(sentRanges(text, "nope")).toEqual([]);
    expect(sentRanges(text, undefined)).toEqual([]);
  });
  it("links each kind to its page", () => {
    expect(sentHref("project:photon-scan")).toBe("/conversations.html?id=photon-scan");
    expect(sentHref("weemuu:a 1")).toBe("/chat.html?agent=a%201");
    expect(sentHref("repo:example-org/x")).toBe("/connections.html");
    expect(sentHref("design:d")).toBeNull();
  });
});

describe("names typed with @ in a sent line (part 5's chat stores no ranges)", () => {
  const entries = [
    { id: "weemuu:n1", name: "Nuvi" },
    { id: "project:p1", name: "Photon Scan" },
    { id: "project:p2", name: "Photon" },
  ];
  const keys = new Set(["PHO"]);
  it("finds the longest name after each @, a ref with a key in use, and nothing inside a word", () => {
    const text = "Hi @nuvi, see @Photon Scan and @PHO-12; mail me@nuvi.no or @PHOX-1, @Nuvian";
    expect(typedNames(text, entries, keys).map((n) => [n.said, n.id])).toEqual([
      ["@nuvi", "weemuu:n1"],
      ["@Photon Scan", "project:p1"],
      ["@PHO-12", "record:PHO-12"],
    ]);
  });
  it("draws as ranges sentRanges keeps", () => {
    const text = "@Photon is up";
    expect(sentRanges(text, typedNames(text, entries, keys))).toEqual([{ said: "@Photon", start: 0, end: 7, kind: "project", id: "project:p2", state: "ok" }]);
    expect(typedNames("no names", entries, keys)).toEqual([]);
  });
});
