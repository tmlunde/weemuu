import { describe, expect, it } from "vitest";
import type { Survey } from "../servermap/survey.ts";
import { brandIdOf, jsonOf, parseBrands, promptInput, readProposal, type MapInput } from "./propose.ts";

const survey: Survey = {
  at: "2026-11-25T10:00:00Z",
  ok: true,
  folders: [
    { dir: "/home/photon/photon-receiver", repo: "example-org/photon-receiver", remote: "github.com/example-org/photon-receiver", branch: "main", commit: null, runs: [{ kind: "docker", name: "receiver-api-1" }] },
    { dir: "/home/photon/analyzer", repo: null, remote: null, branch: null, commit: null, runs: [{ kind: "systemd", name: "photon-analyzer" }] },
  ],
  sites: [{ from: "caddy", names: ["app.photon.example"], root: null, proxy: ["api:3000"] }],
  gaps: [],
};
const input: MapInput = {
  brands: ["Photon", "earnest.io"],
  note: null,
  repos: [
    { fullName: "example-org/photon-receiver", description: "Photo kiosk receiver", private: true },
    { fullName: "example-org/photon-scan", description: null, private: true },
    { fullName: "example-org/ledger", description: "The ledger", private: false },
    { fullName: "example-org/oldbox", description: null, private: true },
  ],
  existing: [
    { id: "scan", name: "Photon Scan", brand: "Photon", repos: ["example-org/photon-scan"] },
    { id: "map", name: "Photon map", brand: null, repos: ["example-org/photon-map"] },
    { id: "lens", name: "Photon lensmodel", brand: null, repos: [] },
  ],
  servers: [{ id: "s1", label: "eu-b-photon01", survey }, { id: "s2", label: "eu-a-earnest02", survey: null }],
};

describe("Map my servers: the proposal", () => {
  it("takes the owner's main projects as typed, and makes brand ids from them", () => {
    expect(parseBrands([" Photon", "earnest.io", "photon", "", "Greenleaf"])).toEqual(["Photon", "earnest.io", "Greenleaf"]);
    expect(parseBrands([])).toBeNull();
    expect(parseBrands(["a<b>"])).toBeNull();
    expect(parseBrands("Photon")).toBeNull();
    expect(["Photon", "earnest.io", "Green leaf", "Quillo!"].map(brandIdOf)).toEqual(["photon", "earnestio", "green-leaf", "quillo"]);
  });

  it("gives the model the repos no project has, and the surveys, and nothing else", () => {
    const p = JSON.parse(promptInput(input));
    expect(p.repos.map((r: { repo: string }) => r.repo)).toEqual(["example-org/photon-receiver", "example-org/ledger", "example-org/oldbox"]);
    expect(p.servers).toEqual([
      {
        label: "eu-b-photon01",
        folders: [
          { dir: "/home/photon/photon-receiver", repo: "example-org/photon-receiver", branch: "main", runs: ["docker:receiver-api-1"] },
          { dir: "/home/photon/analyzer", repo: null, branch: null, runs: ["systemd:photon-analyzer"] },
        ],
        sites: [{ names: ["app.photon.example"], passesTo: ["api:3000"], root: null }],
      },
    ]);
  });

  it("keeps only what holds, adds the folders from the surveys, and writes the evidence itself", () => {
    const answer = "Here you go:\n```json\n" + JSON.stringify({
      summary: "Two projects.",
      projects: [
        { brand: "photon", name: "Receiver", repos: ["example-org/photon-receiver", "example-org/made-up"], folders: [{ server: "eu-b-photon01", dir: "/home/photon/analyzer" }, { server: "eu-b-photon01", dir: "/etc" }], sites: ["app.photon.example", "evil.example"], why: "It runs on photon01 behind app.photon.example.", sure: true },
        { brand: "earnest.io", name: "Ledger", repos: ["example-org/ledger"], why: "Its name.", sure: true },
        { brand: "Nope", name: "X", repos: ["example-org/oldbox"] },
        { brand: "Photon", name: "Again", repos: ["example-org/photon-receiver"] },
        { brand: "Photon", name: "Scan twice", repos: ["example-org/photon-scan"] },
      ],
      unplaced: { repos: ["example-org/oldbox"], running: [{ server: "eu-b-photon01", what: "photon-analyzer" }, { server: "elsewhere", what: "x" }] },
    }) + "\n```";
    const p = readProposal(jsonOf(answer), input)!;
    expect(p.projects.map((x) => [x.key, x.brand, x.name, x.repos, x.sure])).toEqual([
      ["p1", "Photon", "Receiver", ["example-org/photon-receiver"], true],
      // Sure only with something running or served to show for it.
      ["p2", "earnest.io", "Ledger", ["example-org/ledger"], false],
    ]);
    expect(p.projects[0]!.servers).toEqual([{ id: "s1", label: "eu-b-photon01", dirs: ["/home/photon/photon-receiver", "/home/photon/analyzer"] }]);
    expect(p.projects[0]!.sites).toEqual(["app.photon.example"]);
    expect(p.projects[0]!.evidence).toEqual([
      { k: "Repo", v: "example-org/photon-receiver" },
      { k: "Folders", v: "eu-b-photon01: /home/photon/photon-receiver, /home/photon/analyzer" },
      { k: "Runs", v: "receiver-api-1 on eu-b-photon01, photon-analyzer on eu-b-photon01" },
      { k: "Web", v: "app.photon.example" },
    ]);
    expect(p.unplaced).toEqual({ repos: ["example-org/oldbox"], running: [{ server: "eu-b-photon01", what: "photon-analyzer" }] });
    expect(readProposal(jsonOf("no json here"), input)).toBeNull();
  });

  it("places existing projects with no main project under one, once each, and only those", () => {
    const p = readProposal(
      {
        projects: [],
        place: [
          { project: "map", brand: "photon", why: "Photon's map." },
          { project: "Photon lensmodel", brand: "Photon" },
          { project: "map", brand: "earnest.io" },
          { project: "scan", brand: "earnest.io" },
          { project: "nope", brand: "Photon" },
          { project: "lens", brand: "Nope" },
        ],
      },
      input,
    )!;
    expect(p.projects.map((x) => [x.key, x.brand, x.name, x.move, x.why])).toEqual([
      ["m1", "Photon", "Photon map", { projectId: "map" }, "Photon's map."],
      ["m2", "Photon", "Photon lensmodel", { projectId: "lens" }, ""],
    ]);
    expect(p.projects[0]!.evidence[0]).toEqual({ k: "Now", v: "A project already, with no main project" });
    expect(JSON.parse(promptInput(input)).existingProjects).toContainEqual({ id: "map", name: "Photon map", brand: null, repos: ["example-org/photon-map"] });
  });
});
