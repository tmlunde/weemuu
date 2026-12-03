import { describe, expect, it } from "vitest";
import { isConnection, type Connection } from "./connections-view.ts";
import {
  accessWords,
  allFlags,
  unknownWords,
  checkedWords,
  deployWords,
  dockerWords,
  loadWords,
  flagWords,
  isServer,
  localAgentsLine,
  localAgentsWarning,
  LOCAL_AGENTS_NO_USER,
  parseDeployDirs,
  readFlags,
  serverPill,
  serviceWords,
  type Server,
} from "./servers-view.ts";

const conn = (over: Partial<Connection> = {}): Connection => ({
  id: "s1",
  kind: "server",
  provider: "ssh",
  label: "tiles-02",
  config: { host: "203.0.113.40", user: "weemuu", port: 22 },
  roles: [],
  status: "ok",
  statusReason: null,
  readable: true,
  testedAt: null,
  lastUsedAt: null,
  createdAt: "2026-11-22T10:00:00.000Z",
  updatedAt: "2026-11-22T10:00:00.000Z",
  ...over,
});
const server = (over: Partial<Server> = {}): Server => ({
  connection: conn(),
  checkedAt: "2026-11-22T06:20:00.000Z",
  checking: false,
  error: null,
  memory: { usedPct: 78, used: 3113851290, total: 3972844749 },
  disk: { usedPct: 64, used: 51539607552, total: 80530636800 },
  load: { one: 0.62, five: 0.48, fifteen: 0.4 },
  services: [
    { name: "caddy", kind: "docker", group: "infra", state: "running", detail: null, restarts24h: null },
    { name: "api", kind: "docker", group: "app", state: "running", detail: null, restarts24h: null },
    { name: "cron", kind: "systemd", group: "system", state: "running", detail: null, restarts24h: null },
  ],
  deploys: [{ path: "/srv/scan", repo: "photon-scan", branch: "main", commit: "a1b2c3d4e5", behindMain: 0, at: null }],
  flags: {},
  schedule: { everyHours: null },
  ...over,
});

describe("a server's access", () => {
  it("says plainly what the key does, never \"read only\" where a change can happen", () => {
    expect(accessWords(conn({ config: { access: "read_only", flags: {} } }))).toEqual({ tone: "ok", text: "Connected; this key only runs Weemuu's checks" });
    expect(accessWords(conn({ config: { access: "read_only", flags: { rootLogin: true } as never } }))?.tone).toBe("warn");
    expect(accessWords(conn({ config: { access: "full" } }))).toEqual({ tone: "ok", text: "Connected; changes ask you once per task" });
    expect(accessWords(conn({ status: "untested" }))).toBeNull();
  });

  it("says each weakness, worst first, and what Weemuu can't see", () => {
    const f = readFlags({ keyAnyCommand: false, userSudo: true, rootLogin: null, passwordLogin: true, bogus: true });
    expect(f).toEqual({ keyAnyCommand: false, userSudo: true, rootLogin: null, passwordLogin: true });
    expect(flagWords(f)).toEqual([
      { tone: "warn", text: "This user has sudo." },
      { tone: "warn", text: "Password login is on." },
      { tone: "unknown", text: "Unknown whether root login is on." },
    ]);
  });
});

describe("what Weemuu can't see yet", () => {
  it("fills every flag, null until seen, the first source that knows winning", () => {
    expect(allFlags(null)).toEqual({ keyAnyCommand: null, userSudo: null, dockerGroup: null, rootLogin: null, passwordLogin: null, sharedUser: null });
    expect(allFlags({ keyAnyCommand: true }, { userSudo: false, keyAnyCommand: false })).toMatchObject({ keyAnyCommand: true, userSudo: false, rootLogin: null });
  });
  it("says it in one line for a card", () => {
    expect(unknownWords(allFlags({ keyAnyCommand: true, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: null, sharedUser: false }))).toBe("Unknown until checked: password login.");
    expect(unknownWords(allFlags({ keyAnyCommand: true }))).toBe("Unknown until checked: sudo, the docker group, root login, password login and whose user it is.");
    expect(unknownWords(allFlags({ keyAnyCommand: false, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: false, sharedUser: false }))).toBeNull();
  });
});

describe("the Servers page", () => {
  it("checks the shape", () => {
    expect(isServer(server(), isConnection)).toBe(true);
    expect(isServer({ ...server(), services: [{ name: "x", kind: "pm2", group: "app", state: "running", detail: null, restarts24h: null }] }, isConnection)).toBe(false);
    expect(isServer({ ...server(), schedule: { everyHours: 2 } }, isConnection)).toBe(false);
    expect(isServer({ ...server(), memory: null, disk: null, load: null, checkedAt: null }, isConnection)).toBe(true);
    // Before the first probe, crew-server sends flags: null and no containers.
    expect(isServer({ ...server(), flags: null, containersReadable: false, checks: {}, checkedAt: null }, isConnection)).toBe(true);
    expect(dockerWords({ containersReadable: false, checks: {}, checkedAt: null })).toBeNull();
  });

  it("says when it was checked", () => {
    const now = new Date("2026-11-22T12:00:00");
    expect(checkedWords(null)).toBe("Not checked yet");
    expect(checkedWords(new Date("2026-11-22T06:20:00").toISOString(), now)).toBe("Checked 06:20");
    expect(checkedWords(new Date("2026-11-21T06:20:00").toISOString(), now)).toBe("Checked yesterday 06:20");
    expect(checkedWords(new Date("2026-11-12T06:20:00").toISOString(), now)).toBe("Checked 12 Nov");
  });

  it("puts the worst thing on the pill, never OK for what wasn't checked", () => {
    expect(serverPill(server())).toEqual({ tone: "ok", text: "OK" });
    expect(serverPill(server({ checkedAt: null }))).toEqual({ tone: "none", text: "Not checked" });
    expect(serverPill(server({ checking: true }))).toEqual({ tone: "testing", text: "Checking…" });
    expect(serverPill(server({ error: "Permission denied." }))).toEqual({ tone: "failed", text: "Check failed" });
    expect(serverPill(server({ services: [{ name: "event", kind: "docker", group: "app", state: "restarting", detail: null, restarts24h: null }] }))).toEqual({ tone: "warn", text: "event restarting" });
    expect(serverPill(server({ services: [{ name: "api", kind: "docker", group: "app", state: "stopped", detail: null, restarts24h: null }] }))).toEqual({ tone: "failed", text: "api stopped" });
    expect(serverPill(server({ deploys: [{ path: "/srv/a", repo: null, branch: "main", commit: "abc", behindMain: 3, at: null }] }))).toEqual({ tone: "warn", text: "1 deploy behind" });
  });

  it("says load as uptime does, and why containers are missing", () => {
    expect(loadWords({ one: 0.62, five: 0.481, fifteen: 0.4 })).toEqual({ now: "0.62", then: "5 min 0.48 · 15 min 0.40" });
    expect(loadWords(null)).toBeNull();
    expect(dockerWords({ containersReadable: false, checks: { docker: { ok: false, reason: "Docker isn't installed." } } })).toBe("Containers aren't shown: Docker isn't installed.");
    expect(dockerWords({ containersReadable: true })).toBeNull();
  });

  it("says services and deploys in a line", () => {
    expect(serviceWords({ state: "running", restarts24h: 2 })).toEqual({ text: "Restarted 2× today", tone: "warn" });
    expect(serviceWords({ state: "unknown", restarts24h: null }).text).toBe("Not checked");
    expect(deployWords({ path: "/srv/scan", repo: "photon-scan", branch: "main", commit: "a1b2c3d4e5", behindMain: 3, at: null })).toBe("photon-scan · main · a1b2c3d · 3 behind main");
    expect(deployWords({ path: "/srv/scan", repo: null, branch: null, commit: null, behindMain: null, at: null })).toBe("/srv/scan");
  });

  it("takes deploy folders one per line, absolute and without ..", () => {
    expect(parseDeployDirs("/srv/a\n\n /srv/b \n/srv/a")).toEqual({ ok: true, dirs: ["/srv/a", "/srv/b"] });
    expect(parseDeployDirs("srv/a").ok).toBe(false);
    expect(parseDeployDirs("/srv/../etc").ok).toBe(false);
    expect(parseDeployDirs(Array.from({ length: 11 }, (_, i) => `/srv/${i}`).join("\n")).ok).toBe(false);
  });
});

describe("bytesWords", () => {
  it("says bytes the way free and df do", async () => {
    const { bytesWords } = await import("./servers-view.ts");
    expect(bytesWords(3113851290)).toBe("2.9 GB");
    expect(bytesWords(80530636800)).toBe("75 GB");
    expect(bytesWords(512 * 1024 * 1024)).toBe("512 MB");
    expect(bytesWords(0)).toBe("0 B");
  });
});

describe("Servers in review 2's words", () => {
  const base = { checkedAt: "2026-11-26T10:00:00.000Z", checking: false, error: null, services: [], deploys: [], disk: null, memory: null, flags: null, connection: { id: "c1", kind: "server", label: "x", config: { host: "h", flags: {} } } };
  it("says nothing for a healthy server, and how many things to fix otherwise", async () => {
    const { statusWords } = await import("./servers-view.ts");
    expect(statusWords(base as never)).toBeNull();
    expect(statusWords({ ...base, services: [{ name: "api", state: "stopped", group: "app" }, { name: "event", state: "restarting", group: "app" }] } as never)).toBe("2 to fix");
    expect(statusWords({ ...base, checkedAt: null } as never)).toBe("Not checked");
    expect(statusWords({ ...base, error: "ssh refused" } as never)).toBe("Check failed");
  });

  it("makes Map my servers the hero until the map is made", async () => {
    const { mapHero } = await import("./servers-view.ts");
    const lead = { name: "Duuni" };
    expect(mapHero(null)).toBeNull();
    expect(mapHero({ phase: "idle", lead, proposal: null })?.action).toBe("Map my servers");
    expect(mapHero({ phase: "surveying", lead, proposal: null })?.title).toBe("Duuni is reading your servers");
    expect(mapHero({ phase: "ready", lead, proposal: { projects: [{}, { move: {} }], created: null } })).toMatchObject({ title: "Duuni found 1 project on your servers", action: "Review the map" });
    expect(mapHero({ phase: "ready", lead, proposal: { projects: [{}], created: [] } })).toBeNull();
  });
});

describe("Worth fixing and Fix (step 14, change 3)", () => {
  const conn = { id: "c1", kind: "server", label: "eu-a-earnest01", config: { host: "203.0.113.174", flags: { userSudo: true } } } as never;
  const base = { connection: conn, checkedAt: "2026-11-26T10:00:00Z", disk: { usedPct: 81.4, used: 122 * 2 ** 30, total: 150 * 2 ** 30 }, memory: { usedPct: 40, used: 1, total: 2 }, flags: null, deploys: [{ path: "/srv/gfs", repo: null, branch: "main", commit: "abc", behindMain: 3, at: null }], services: [
    { name: "gfs-fetch", kind: "systemd", group: "app", state: "stopped", detail: "failed", restarts24h: null },
    { name: "tiles", kind: "systemd", group: "app", state: "running", detail: null, restarts24h: 4 },
    { name: "cron", kind: "systemd", group: "system", state: "stopped", detail: null, restarts24h: null },
  ] } as never;
  it("says what is worth fixing, worst first, and nothing before the first check", async () => {
    const { worthFixing } = await import("./servers-view.ts");
    expect(worthFixing(base).map((p) => p.text)).toEqual([
      "gfs-fetch is stopped (failed).",
      "The disk is 81% full (122 GB of 150 GB).",
      "tiles restarted 4× in the last day.",
      "/srv/gfs is 3 commits behind main.",
    ]);
    expect(worthFixing({ ...(base as object), checkedAt: null } as never)).toEqual([]);
  });
  it("counts exactly the Needs a look rows, in the list's status and on the pill", async () => {
    const { worthFixing, statusWords, serverPill, listStatus } = await import("./servers-view.ts");
    const full = { ...(base as object), checking: false, error: null } as never;
    expect(statusWords(full)).toBe(`${worthFixing(full).length} to fix`);
    expect(statusWords(full)).toBe("4 to fix");
    expect(listStatus(full)).toEqual({ tone: "warn", text: "4 need a look" });
    expect(serverPill(full)).toEqual({ tone: "failed", text: "4 to fix" });
    // A nearly full disk alone is never OK: one row, one to fix, and the pill says what.
    const quiet = { connection: { id: "c2", kind: "server", label: "x", config: { host: "h", flags: {} } }, checkedAt: "2026-11-26T10:00:00Z", checking: false, error: null, disk: { usedPct: 95, used: 95, total: 100 }, memory: null, flags: null, deploys: [], services: [] } as never;
    expect(worthFixing(quiet)).toHaveLength(1);
    expect(statusWords(quiet)).toBe("1 to fix");
    expect(serverPill(quiet)).toEqual({ tone: "warn", text: "Disk 95% full" });
    // What the key may do is never a thing to fix: it's said once, under What Weemuus may do here.
    const weak = { ...(quiet as object), disk: null, connection: { id: "c3", kind: "server", label: "y", config: { host: "h", flags: { rootLogin: true, userSudo: true } } } } as never;
    expect(worthFixing(weak)).toEqual([]);
    expect(listStatus(weak)).toEqual({ tone: "ok", text: "All running" });
  });
  it("asks the project chat it came from, else the server's one project", async () => {
    const { fixProject } = await import("./servers-view.ts");
    const a = { id: "scan", name: "Photon Scan", services: [], urls: [] };
    const b = { id: "map", name: "Photon Map", services: [], urls: [] };
    expect(fixProject([a, b], "/project-chat.html?id=map")).toBe(b);
    expect(fixProject([a, b], "/servers.html")).toBeNull();
    expect(fixProject([a], null)).toBe(a);
    expect(fixProject([], null)).toBeNull();
  });
  it("writes the server, the problem and the project, for a plan the owner says yes to", async () => {
    const { fixText } = await import("./servers-view.ts");
    expect(fixText({ label: "eu-a-earnest01", host: "203.0.113.174" }, { key: "disk", text: "The disk is 81% full.", short: "Disk 81% full", tone: "warn" }, { name: "earnest.io" })).toBe(
      "Fix on eu-a-earnest01 (203.0.113.174): The disk is 81% full. Project: earnest.io. Please look at why, and make a plan for my yes: what changes in the repo, and the exact commands for the server. Read what you need; a change there asks me once.",
    );
  });
  it("finds the work that names the server, and not a longer name", async () => {
    const { fixesFor } = await import("./servers-view.ts");
    const asks = [{ id: "1", title: "Plan: free disk on eu-a-earnest01" }, { id: "2", title: "Plan: eu-a-earnest012 tidy" }];
    const tasks = [{ id: "t", title: "Clean logs", goal: "On EU-A-EARNEST01, rotate logs.", stage: "working" }];
    const f = fixesFor("eu-a-earnest01", asks, tasks);
    expect(f.asks.map((a) => a.id)).toEqual(["1"]);
    expect(f.tasks.map((t) => t.id)).toEqual(["t"]);
  });
});

describe("Let Weemuus use this server", () => {
  it("checks its shape: this server only, null or missing on any other", () => {
    const local = conn({ provider: "local", label: "This server · web-1", config: {} });
    expect(isServer(server({ connection: local, agents: { mayUse: false, name: null, ready: false } }), isConnection)).toBe(true);
    expect(isServer(server({ agents: null }), isConnection)).toBe(true);
    expect(isServer({ ...server(), agents: { mayUse: "yes", name: null, ready: false } }, isConnection)).toBe(false);
    expect(isServer({ ...server(), agents: { mayUse: true, name: 3, ready: true } }, isConnection)).toBe(false);
  });

  it("says plainly what it means before it turns on, naming the agent user", () => {
    const w = localAgentsWarning("weemuu-agent");
    expect(w).toContain("as their own user (weemuu-agent)");
    expect(w).toContain("They can't read Weemuu's keys.");
    expect(w).toContain("a mistake can take Weemuu down too");
    expect(w).toContain("Every change still asks you first");
    expect(localAgentsWarning(null)).toContain("(the agent user)");
    // Short sentences: none over 25 words.
    for (const s of w.split(/(?<=\.) /)) expect(s.split(" ").length, s).toBeLessThanOrEqual(25);
  });

  it("its line is true in both states, and says why it can't turn on without the agent user", () => {
    expect(localAgentsLine(null)).toBe("Only you start its checks. Your Weemuus can use it only if you let them.");
    expect(localAgentsLine({ mayUse: false, name: "weemuu-agent", ready: true })).toBe(localAgentsLine(null));
    expect(localAgentsLine({ mayUse: true, name: "weemuu-agent", ready: true })).toBe("Your Weemuus may use this server, as weemuu-agent. Reads run freely; a change asks you first.");
    expect(LOCAL_AGENTS_NO_USER).toMatch(/^Set up the agent user first \(scripts\/agent-user\.sh\)/);
  });
});

describe("stopped by design, and what Weemuus may do (docs/plans/servers.md §1–2)", () => {
  const at = "2026-12-02T10:00:00Z";
  const svc = (name: string, fine: string | null) => ({ name, kind: "systemd", group: "app", state: "stopped", detail: null, restarts24h: null, ...(fine ? { fine } : {}) });
  it("a service stopped by design is fine, with why, and never counts", async () => {
    const { worthFixing, fineOnes } = await import("./servers-view.ts");
    const s = { connection: { id: "c", kind: "server", label: "x", config: { host: "h", flags: {} } }, checkedAt: at, disk: null, memory: null, flags: null, deploys: [], services: [svc("ufw", "It ran once and finished, as it should."), svc("fleet-watchdog", null)] } as never;
    expect(worthFixing(s).map((p) => p.key)).toEqual(["stopped:fleet-watchdog"]);
    expect(fineOnes(s).map((x) => x.name)).toEqual(["ufw"]);
  });
  it("says the key's power once, honestly", async () => {
    const { mayDoWords } = await import("./servers-view.ts");
    const s = (access: string, flags: object) => ({ connection: { id: "c", kind: "server", label: "x", config: { host: "h", user: "deploy", access, flags } }, flags: null }) as never;
    expect(mayDoWords(s("full", { userSudo: true }), false)).toContain("They log in as deploy, which has sudo, so the limit is Weemuu's asking, not the server.");
    expect(mayDoWords(s("read_only", {}), false)).toContain("This key only runs Weemuu's checks, so the server refuses any change");
    expect(mayDoWords(s("full", {}), true)).toMatch(/^This is the server Weemuu runs on/);
  });
});
