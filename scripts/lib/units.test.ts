import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./run.ts";
import { DEFAULTS, defaultUnits, units } from "./units.ts";

const opts = { home: "/home/deploy", appDir: "/home/deploy/crew/app", nodeBin: "/home/deploy/.local/share/crew/node/bin", ...DEFAULTS };
const line = (text: string, key: string) => text.split("\n").filter((l) => l.startsWith(`${key}=`));

describe("units", () => {
  it("keeps deploy/ the same as the default render (the Crew project's architecture view reads it)", () => {
    for (const u of defaultUnits()) expect(readFileSync(join(ROOT, "deploy", u.name), "utf8")).toBe(u.text);
  });

  it("takes settings from .env and puts no secret in the unit", () => {
    for (const u of units(opts)) {
      expect(line(u.text, "EnvironmentFile")).toEqual(["EnvironmentFile=%h/crew/app/.env"]);
      const env = line(u.text, "Environment").join(" ");
      expect(env).not.toMatch(/SECRET|TOKEN|PASSWORD|HASH|DATABASE_URL|postgres:/);
      // Only paths and ports: nothing a secret could hide in.
      expect(env.replace(/Environment=PATH=\S+/g, "").replace(/Environment=/g, "")).toMatch(/^[\sA-Z_=0-9.]*$/);
    }
  });

  it("binds to 127.0.0.1, caps memory, restarts on failure and starts with the user's manager", () => {
    const all = units(opts);
    expect(all.map((u) => u.name)).toEqual(["crew-server.service"]);
    const server = all[0]!;
    expect(server.text).toContain("Environment=CREW_HOST=127.0.0.1 CREW_PORT=3290");
    expect(server.text).toContain("WorkingDirectory=%h/crew/app\n");
    expect(server.text).toContain("ExecStart=%h/.local/share/crew/node/bin/node scripts/serve.ts");
    expect(server.text).toContain("Restart=on-failure");
    expect(server.text).toContain("WantedBy=default.target");
    expect(server.text).not.toContain("multi-user.target");
    expect(line(server.text, "MemoryMax")).toEqual(["MemoryMax=2G"]);
    expect(line(server.text, "OOMPolicy")).toEqual(["OOMPolicy=continue"]);
  });

  it("runs crew-server alone, and Postgres named only where systemd ignores it", () => {
    const [server] = units(opts);
    expect(server!.text).not.toMatch(/^(After|Wants|Requires)=/m);
    expect(line(server!.text, "X-Crew-Needs")).toEqual(["X-Crew-Needs=postgresql.service"]);
  });

  it("writes other folders and ports as given, and refuses bad ones", () => {
    const [s] = units({ ...opts, appDir: "/srv/crew", nodeBin: "/usr/bin", crewPort: 4290, crewMemory: "3G" });
    expect(s!.text).toContain("WorkingDirectory=/srv/crew\n");
    expect(s!.text).toContain("ExecStart=/usr/bin/node scripts/serve.ts");
    expect(s!.text).toContain("CREW_PORT=4290");
    expect(s!.text).toContain("MemoryMax=3G");
    expect(() => units({ ...opts, crewMemory: "lots" })).toThrow(/size/);
    expect(() => units({ ...opts, appDir: "/home/deploy/my crew" })).toThrow(/spaces/);
    expect(() => units({ ...opts, appDir: "crew" })).toThrow(/full path/);
    expect(() => units({ ...opts, crewPort: 80 })).toThrow(/port/);
  });
});
