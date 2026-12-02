import type { NameEntry } from "@workforce/shared/names-find";
import { describe, expect, it } from "vitest";
import { listGroups, listQuery, listSays, type Listed } from "./mention-list.ts";

const entries: Listed[] = [
  { id: "project:photon-scan", kind: "project", name: "Photon Scan", key: "PHO", terms: ["example-org/photon-scan"], canRead: true },
  { id: "project:photon-map", kind: "project", name: "Photon Map", key: "MAP", terms: [], canRead: true },
  { id: "project:photon-x", kind: "project", name: "Photon X", key: "PX", terms: [], canRead: false },
  { id: "project:photon-y", kind: "project", name: "Photon Yonder", key: "PY", terms: [], canRead: true },
  { id: "repo:example-org/photon-camera", kind: "repo", name: "photon-camera", terms: ["example-org/photon-camera"], picked: false },
  { id: "server:1", kind: "server", name: "eu-b-photon02", terms: [] },
  { id: "weemuu:p", kind: "weemuu", name: "Phonimuu", terms: [], role: "Tester", status: "paused" },
  { id: "design:d", kind: "design", name: "Photon icons", terms: [] },
] as (NameEntry & Listed)[];

describe("the @ list", () => {
  it("shows six groups in order, three per group, best first", () => {
    const g = listGroups(entries, "pho", [{ name: "PHO-12", title: "Scan upload retries" }]);
    expect(g.map((x) => x.label)).toEqual(["Projects", "Repos on GitHub", "Servers", "Weemuus", "Records", "Designs"]);
    expect(g[0]!.rows.map((r) => r.name)).toEqual(["Photon X", "Photon Map", "Photon Scan"]);
    expect(g[1]!.rows[0]).toEqual({ id: "repo:example-org/photon-camera", name: "photon-camera", what: "not connected · not shared" });
    expect(g[3]!.rows[0]!.what).toBe("Tester · paused");
    // Lean's quiet "asleep" isn't worth a word; "working" is.
    expect(listGroups([{ id: "weemuu:n", kind: "weemuu", name: "Nuvi", terms: [], role: "Designer", status: "asleep" }], "nu")[0]!.rows[0]!.what).toBe("Designer");
    expect(g[4]!.rows).toEqual([{ id: "record:PHO-12", name: "PHO-12", what: "Scan upload retries" }]);
  });
  it("opens on @ at the start or after a space or (, never inside an e-mail address or right after a picked name", () => {
    expect(listQuery("@pho", 4, [])).toEqual({ start: 0, query: "pho" });
    expect(listQuery("ask (@ko", 8, [])).toEqual({ start: 5, query: "ko" });
    expect(listQuery("ada@pho", 11, [])).toBeNull();
    expect(listQuery("@Kooti", 6, [6])).toBeNull();
    expect(listQuery("ask @Nobody?", 12, [])).toBeNull();
  });
  it("says how many and which is selected", () => {
    const g = listGroups(entries, "zzq");
    expect(listSays(listGroups(entries, "map"), { id: "project:photon-map", name: "Photon Map", what: "" })).toBe("1 name, Photon Map selected");
    expect(listSays([], null)).toBe("No names match");
    expect(g).toEqual([]);
  });
});
