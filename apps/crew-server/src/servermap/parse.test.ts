// The checks' parsers on real outputs captured once and cleaned (fixtures/README.md).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { groupOf, parseCommit, parseDf, parseDockerInspect, parseDockerPs, parseHead, parseLoadavg, parseGroups, parseMeminfo, parseSshdT, parseSystemctl, parseUserName } from "./parse.ts";

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("the server checks' parsers", () => {
  it("reads every service unit, and tells the server's apps from its base and its OS", () => {
    const units = parseSystemctl(fx("systemctl.txt"));
    expect(units).toHaveLength(176);
    expect(units.find((u) => u.unit === "app-api.service")).toEqual({ unit: "app-api.service", load: "loaded", active: "active", sub: "running", description: "app-api (observations API)", group: "app" });
    expect(units.filter((u) => u.group === "app" && u.sub === "running").map((u) => u.unit)).toEqual(["app-api.service", "review-api.service", "planner.service"]);
    expect(units.filter((u) => u.group === "infra" && u.sub === "running").map((u) => u.unit)).toEqual(["nginx.service", "postgresql@16-main.service"]);
    // The OS's own units never look like a project's part.
    expect(units.filter((u) => u.group === "app").map((u) => u.unit)).toEqual(["app-api.service", "review-api.service", "planner.service"]);
    expect(units.find((u) => u.unit.startsWith("systemd-fsck@"))?.group).toBe("system");
  });

  it("keeps names as data and caps what it takes", () => {
    expect(parseSystemctl("evil;rm.service loaded active running x\n$(id).service loaded active running y\n")).toEqual([]);
    expect(parseSystemctl("a.service loaded active running \u001b[31mred\n")[0]!.description).toBe("[31mred");
    expect(parseSystemctl(Array.from({ length: 600 }, (_, i) => `u${i}.service loaded active running x`).join("\n"))).toHaveLength(500);
    expect(groupOf("pm2-deploy.service")).toBe("infra");
  });

  it("reads Docker's containers with their compose project and service", () => {
    expect(parseDockerPs(fx("docker-ps.jsonl"))).toEqual([
      { name: "shop-api-1", image: "ghcr.io/example/api:1.4.2", state: "running", status: "Up 2 days", ports: "0.0.0.0:8080->8080/tcp", composeProject: "shop", composeService: "api" },
      { name: "shop-caddy-1", image: "caddy:2.8", state: "running", status: "Up 2 days", ports: "0.0.0.0:443->443/tcp", composeProject: "shop", composeService: "caddy" },
      { name: "old-worker", image: "ghcr.io/example/worker:0.9", state: "restarting", status: "Restarting (1) 5 seconds ago", ports: "", composeProject: null, composeService: null },
    ]);
    expect(parseDockerPs(fx("docker-missing.err"))).toEqual([]);
    expect(parseDockerPs('{"Names":"; rm -rf /","Image":"x"}\nnot json\n')).toEqual([]);
    expect(parseDockerInspect(fx("docker-inspect.txt"))).toEqual({ image: "ghcr.io/example/api:1.4.2", imageId: "sha256:4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945" });
    expect(parseDockerInspect("nope")).toBeNull();
  });

  it("reads memory, disks with data, and load", () => {
    expect(parseMeminfo(fx("meminfo.txt"))).toEqual({ totalBytes: 3905940 * 1024, availableBytes: 2239680 * 1024 });
    expect(parseDf(fx("df.txt"))).toEqual([
      { mount: "/", sizeBytes: 80307429376, usedBytes: 23261401088 },
      { mount: "/boot/efi", sizeBytes: 264281088, usedBytes: 148992 },
    ]);
    expect(parseLoadavg(fx("loadavg.txt"))).toEqual({ one: 0.65, five: 0.26, fifteen: 0.2 });
    expect([parseMeminfo("x"), parseLoadavg("x")]).toEqual([null, null]);
  });

  it("reads a deploy folder's commit from its HEAD and ref", () => {
    expect(parseHead("ref: refs/heads/main\n")).toEqual({ ref: "refs/heads/main" });
    expect(parseHead("4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d\n")).toEqual({ commit: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d" });
    for (const bad of [fx("git-head-missing.err"), "ref: refs/heads/../../etc/passwd", "ref: refs/tags/v1", ""]) expect(parseHead(bad), bad).toBeNull();
    expect(parseCommit("4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d\n")).toBe("4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d");
    expect(parseCommit("nope")).toBeNull();
  });

  it("reads the probe: who Weemuu is there, and what sshd allows, or unknown", () => {
    expect(parseSshdT("port 22\npasswordauthentication no\npermitrootlogin no\n")).toEqual({ passwordAuth: false, rootLogin: false });
    expect(parseSshdT("passwordauthentication yes\npermitrootlogin prohibit-password\n")).toEqual({ passwordAuth: true, rootLogin: true });
    expect(parseSshdT("")).toEqual({ passwordAuth: null, rootLogin: null });
    expect(parseUserName("weemuu\n")).toBe("weemuu");
    expect(parseUserName("x;y")).toBeNull();
    expect(parseGroups("weemuu docker sudo\n")).toEqual(["weemuu", "docker", "sudo"]);
    expect(parseGroups("a b$(id)")).toEqual(["a"]);
  });
});
