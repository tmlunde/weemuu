// The map: a repo's declared parts against what its servers run (fixtures for the servers).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildMap, declaredIn, type MapServer } from "./map.ts";
import { parseDockerPs, parseSystemctl } from "./parse.ts";
import type { Snapshot } from "./snapshot.ts";

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const file = (path: string, text: string) => ({ path, read: async () => text });
const snap = (o: Partial<Snapshot> = {}): Snapshot => ({
  at: "2026-11-22T15:00:00.000Z",
  ok: true,
  forced: true,
  flags: null,
  checks: {},
  units: parseSystemctl(fx("systemctl.txt")),
  containers: parseDockerPs(fx("docker-ps.jsonl")).map((c) => ({ ...c, imageId: null })),
  memory: null,
  disk: [],
  load: null,
  deploys: [],
  ...o,
});
const server = (o: Partial<MapServer> = {}): MapServer => ({ id: "s1", label: "ledger web", snapshot: snap(), deploys: [], othersDeclare: [], ...o });

describe("what a repo declares", () => {
  it("reads compose services, unit files, and the deploy folders they and the deploy scripts name", async () => {
    const files = [
      file("docker-compose.yml", "services:\n  api:\n    image: ghcr.io/example/api:1.4.2\n  caddy:\n    image: caddy:2.8\n  worker:\n    container_name: shop-worker\n"),
      file("deploy/app-api.service", "[Service]\nWorkingDirectory=/srv/app\nExecStart=/srv/app/run\n"),
      file("deploy/ship.sh", "rsync -a dist/ deploy@203.0.113.7:/srv/app/www\nrsync -a x other.example.org:/elsewhere\n"),
      file("README.md", "services:\n  nope: {}\n"),
      file("compose.override.yaml", "services: [broken"),
    ];
    const d = await declaredIn(files, { host: "203.0.113.7" });
    expect(d.parts.map((p) => [p.kind, p.name, p.containerName, p.declaredIn])).toEqual([
      ["compose", "api", null, "docker-compose.yml"],
      ["compose", "caddy", null, "docker-compose.yml"],
      ["compose", "worker", "shop-worker", "docker-compose.yml"],
      ["systemd", "app-api", null, "deploy/app-api.service"],
    ]);
    expect(d.deployDirs).toEqual(["/srv/app", "/srv/app/www"]);
  });
});

describe("the map", () => {
  const declared = [
    { kind: "compose" as const, name: "api", containerName: null, image: null, declaredIn: "docker-compose.yml" },
    { kind: "compose" as const, name: "worker", containerName: "shop-worker", image: null, declaredIn: "docker-compose.yml" },
    { kind: "systemd" as const, name: "app-api", containerName: null, image: null, declaredIn: "deploy/app-api.service" },
  ];

  it("puts each part on the server that runs it, and flags what's missing and what no repo knows", () => {
    const m = buildMap("shop", declared, [server({ deploys: [{ path: "/srv/app", commit: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d", behindMain: 0 }] })]);
    const by = Object.fromEntries(m.parts.map((p) => [p.name, p]));
    expect(by["api"]).toMatchObject({ fromRepo: true, server: { id: "s1", label: "ledger web" }, service: "shop-api-1", state: "running", issue: null, deploy: { path: "/srv/app", behindMain: 0 } });
    expect(by["app-api"]).toMatchObject({ fromRepo: true, service: "app-api", state: "running", issue: null });
    expect(by["worker"]).toMatchObject({ fromRepo: true, server: null, issue: "missing", state: "stopped" });
    // Running, but no repo of this project declares them; the OS's own units never show.
    expect(m.parts.filter((p) => p.issue === "not_in_repo").map((p) => [p.service, p.state])).toEqual([
      ["review-api", "running"],
      ["planner", "running"],
      ["shop-caddy-1", "running"],
      ["old-worker", "restarting"],
    ]);
    expect(m.parts.some((p) => p.service === "nginx" || p.service === "ssh")).toBe(false);
    expect(m.checkedAt).toBe("2026-11-22T15:00:00.000Z");
  });

  it("flags a deploy behind main, and leaves another project's parts on a shared server alone", () => {
    const m = buildMap("shop", declared, [
      server({ deploys: [{ path: "/srv/app", commit: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d", behindMain: 12 }], othersDeclare: [{ kind: "systemd", name: "review-api", containerName: null, image: null, declaredIn: "x.service" }] }),
    ]);
    expect(m.parts.find((p) => p.name === "api")).toMatchObject({ issue: "behind_main", deploy: { behindMain: 12 } });
    expect(m.parts.some((p) => p.service === "review-api")).toBe(false);
  });

  it("knows nothing yet without a checked server: no part is called missing", () => {
    const m = buildMap("shop", declared, [server({ snapshot: null }), server({ id: "s2", snapshot: snap({ ok: false }) })]);
    expect(m.parts.map((p) => [p.name, p.state, p.issue])).toEqual([
      ["api", "unknown", null],
      ["worker", "unknown", null],
      ["app-api", "unknown", null],
    ]);
    expect(m.checkedAt).toBeNull();
  });
});
