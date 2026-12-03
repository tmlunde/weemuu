// Servers, as apps/web/e2e/servers.e2e.ts fakes them (copied: that file is a spec, so it can't be
// imported): four made-up servers on TEST-NET addresses (203.0.113.x), one with weaknesses.
import type { Route } from "./shoot.ts";
import { WORLD } from "./shoot.ts";
import { shellBody } from "../../web/e2e/shell-fixtures.ts";

const AT = new Date(Date.now() - 2 * 3600_000).toISOString();
const base = { kind: "server", provider: "ssh", roles: [], statusReason: null, readable: true, testedAt: AT, lastUsedAt: null, createdAt: AT, updatedAt: AT, secretHint: null };
const conn = (id: string, label: string, host: string, config: Record<string, unknown> = {}) => ({ ...base, id, label, status: "ok", config: { host, user: "weemuu", port: 22, access: "read_only", flags: {}, ...config } });
export const S1 = "aaaaaaaa-1111-4111-8111-111111111111";
export const S2 = "bbbbbbbb-2222-4222-8222-222222222222";
const S3 = "cccccccc-3333-4333-8333-333333333333";
const S4 = "dddddddd-4444-4444-8444-444444444444";
const LOCAL = "eeeeeeee-5555-4555-8555-555555555555";
/** This server (provider local): no address, key or flags; a Mac has no systemctl or /proc. */
type Agents = { mayUse: boolean; name: string | null; ready: boolean };
const AGENTS_READY: Agents = { mayUse: false, name: "weemuu-agent", ready: true };
export const localServer = (checked: boolean, agents: Agents = AGENTS_READY): Srv => ({
  connection: { ...base, provider: "local", id: LOCAL, label: "This server · web-1", status: "ok", config: {} },
  checkedAt: checked ? AT : null,
  checking: !checked,
  error: null,
  memory: null,
  disk: null,
  load: checked ? { one: 1.2, five: 1.1, fifteen: 0.9 } : null,
  services: [],
  deploys: [],
  flags: null,
  schedule: { everyHours: null },
  containersReadable: false,
  checks: checked ? { systemctl: { ok: false, reason: "Not there on this server." }, docker: { ok: false, reason: "Not there on this server." }, meminfo: { ok: false, reason: "Not there on this server." } } : {},
  projects: [],
  agents,
});

type Srv = Record<string, unknown> & { connection: Record<string, unknown> & { id: string }; checking: boolean; checkedAt: string | null };
export function servers(): Srv[] {
  return [
    {
      connection: conn(S1, "photon01", "203.0.113.11", { access: "full", flags: { keyAnyCommand: true, userSudo: true, sharedUser: true, rootLogin: false, passwordLogin: null } }),
      checkedAt: AT,
      checking: false,
      error: null,
      memory: { usedPct: 78, used: 3113851290, total: 3972844749 },
      disk: { usedPct: 64, used: 51539607552, total: 80530636800 },
      load: { one: 0.62, five: 0.48, fifteen: 0.4 },
      services: [
        { name: "caddy", kind: "docker", group: "infra", state: "running", detail: "Front door, HTTPS", restarts24h: null },
        { name: "api", kind: "docker", group: "app", state: "running", detail: null, restarts24h: null },
        { name: "event", kind: "docker", group: "app", state: "restarting", detail: "498 of 512 MB", restarts24h: null },
        { name: "postgres", kind: "docker", group: "infra", state: "running", detail: null, restarts24h: null },
        { name: "cron.service", kind: "systemd", group: "system", state: "running", detail: null, restarts24h: null },
      ],
      deploys: [{ path: "/srv/photon-receiver", repo: "photon-scan", branch: "main", commit: "9f8e7d6c5b", behindMain: 2, at: null }],
      flags: { keyAnyCommand: true, userSudo: true, sharedUser: true, rootLogin: false, passwordLogin: null },
      schedule: { everyHours: null },
    },
    {
      connection: conn(S2, "photon02", "203.0.113.12", { flags: { keyAnyCommand: false, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: false, sharedUser: false } }),
      checkedAt: AT,
      checking: false,
      error: null,
      memory: { usedPct: 48, used: 1932735283, total: 3972844749 },
      disk: { usedPct: 31, used: 24696061952, total: 80530636800 },
      load: { one: 0.24, five: 0.2, fifteen: 0.18 },
      services: [{ name: "catalog-api.service", kind: "systemd", group: "app", state: "running", detail: null, restarts24h: null }],
      deploys: [{ path: "/srv/catalog-api", repo: "photon-map", branch: "main", commit: "1a2b3c4d5e", behindMain: 0, at: null }],
      flags: { keyAnyCommand: false, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: false, sharedUser: false },
      schedule: { everyHours: 6 },
      containersReadable: false,
      checks: { docker: { ok: false, reason: "Docker isn't installed." } },
    },
    { connection: conn(S3, "earnest01", "203.0.113.13"), checkedAt: null, checking: false, error: null, memory: null, disk: null, load: null, services: [], deploys: [], flags: null, schedule: { everyHours: null } },
    {
      connection: { ...conn(S4, "tiles-02", "203.0.113.14"), status: "failed", statusReason: "Weemuu couldn't reach the server on that address and port." },
      checkedAt: null,
      checking: false,
      error: "Weemuu couldn't reach the server on that address and port.",
      memory: null,
      disk: null,
      load: null,
      services: [],
      deploys: [],
      flags: null,
      schedule: { everyHours: null },
    },
  ];
}


/** GET /api/servers and one server's PATCH or check; the menu from WORLD; anything else 404. */
export function answerServers(route: Route, list: Srv[] = servers()) {
  const p = new URL(route.request().url()).pathname;
  const json = (status: number, b: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
  if (p === "/api/servers") return json(200, { servers: list });
  if (p === "/api/shell") return json(200, shellBody(WORLD));
  return json(404, { error: "not_found" });
}
