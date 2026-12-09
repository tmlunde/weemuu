// Part 2's Connections, Servers and Map my servers routes (lean spec §3), over the lean tables.
// One PATCH /api/connections/:id takes what the eight PUTs took (roles, secret, model, cap, repos)
// plus a server's grants per agent; merging and "no CI" are the project's access now (part 3).
// No answer ever carries a secret. The tests, repo lists, server setup and the GitHub App flow are
// connections/actions.ts and github-app.ts as they are, over lean/connections.ts.
import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import { ActionError, type ConnectionActions } from "../connections/actions.ts";
import { AppFlowError, type GitHubApp } from "../connections/github-app.ts";
import { GitHubError } from "../connections/github.ts";
import { ServerError } from "../connections/servers.ts";
import { ConnectionError, CONNECTION_KINDS } from "../connections/store.ts";
import { readAwsKey } from "../connections/amplify.ts";
import { COOKIE, handled, HttpError, NEXT, objectBody, readCookie, sendJson, type PlainRoute } from "../http-core.ts";
import { MapError } from "../mapping/edits.ts";
import { CheckError } from "../servermap/service.ts";
import type { LeanConnections } from "./connections.ts";
import type { LeanMap } from "./map.ts";
import { LocalAgentsError, NO_AGENT_USER, type LeanServers } from "./servers.ts";
import { originCheck } from "./setup-routes.ts";

const MAX_CONNECTION_BODY = 24 * 1024;
const MAX_PATCH_BODY = 48 * 1024;
const CONNECTION_PATH = /^\/api\/connections\/([0-9a-f-]{36})(?:\/(test|repos|server-setup))?$/;
const SERVER_PATH = /^\/api\/servers\/([0-9a-f-]{36})(?:\/(check))?$/;

/** Connections', GitHub's and the checks' errors as answers; anything else is rethrown. */
function failure(res: ServerResponse, e: unknown): void {
  if (e instanceof ConnectionError) {
    if (e.code === "bad_input") return sendJson(res, 400, { error: e.code, field: e.field ?? null });
    if (e.code === "not_found") return sendJson(res, 404, { error: e.code });
    return sendJson(res, 409, { error: e.code });
  }
  if (e instanceof GitHubError) {
    const status = e.code === "bad_repo" ? 400 : e.code === "not_found" ? 404 : e.code === "unreachable" || e.code === "rejected" || e.code === "clone_failed" ? 502 : 409;
    return sendJson(res, status, { error: `github_${e.code}` });
  }
  if (e instanceof ActionError) return sendJson(res, e.code === "repo_not_allowed" ? 403 : 409, { error: e.code });
  if (e instanceof AppFlowError) return sendJson(res, e.code === "github_app_installation" ? 404 : 409, { error: e.code });
  if (e instanceof ServerError) return sendJson(res, 502, { error: `server_${e.code}` });
  if (e instanceof CheckError) return sendJson(res, e.code === "not_server" ? 404 : 409, { error: e.code });
  // A fixed sentence, never an error's own text.
  if (e instanceof LocalAgentsError) return sendJson(res, 409, { error: e.code, message: NO_AGENT_USER });
  if (e instanceof MapError) return sendJson(res, e.code === "not_found" ? 404 : e.code === "bad_input" ? 400 : 409, { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
  throw e;
}

export interface ConnectionRouteDeps {
  connections: LeanConnections;
  actions: Pick<ConnectionActions, "addToken" | "addServer" | "addKey" | "test" | "repos" | "setRepos" | "serverSetup" | "setModel">;
  githubApp: Pick<GitHubApp, "start" | "finish" | "install"> | null;
  servers: LeanServers;
  map: LeanMap | null;
  /** The role ids and labels a connection may be given (hire/hire.ts HIRE_ROLES). */
  roles: readonly { id: string; label: string }[];
  /** Every Weemuu not let go, for the server grants: id, name, role. */
  agents: () => Promise<{ id: string; name: string; role: string }[]>;
  /** Which project holds each repo (lower-case full name), for the repo picker. */
  repoProjects: () => Promise<Map<string, { id: string; name: string }>>;
  allowedOrigins: readonly string[];
}

export function connectionRoutes(d: ConnectionRouteDeps): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const store = d.connections;

  /** PATCH: each field sent, in a fixed order; the answer is the connection after all of them. */
  async function patch(id: string, b: Record<string, unknown>) {
    const known = ["roles", "grants", "secret", "model", "monthlyCapUsd", "repos"];
    const sent = Object.keys(b);
    if (!sent.length || sent.some((k) => !known.includes(k))) throw new ConnectionError("bad_input", sent.find((k) => !known.includes(k)) ?? "body");
    if (b.roles !== undefined) await store.setRoles(id, b.roles);
    if (b.grants !== undefined) {
      const ids = new Set((await d.agents()).map((a) => a.id));
      await store.setGrants(id, b.grants, async (agentId) => ids.has(agentId));
    }
    if (b.secret !== undefined) {
      const after = await store.replaceSecret(id, b.secret);
      // An AWS key's id is shown beside it (not secret); a new key brings its own.
      if (after.provider === "amplify") {
        const k = readAwsKey(b.secret);
        if (k) await store.updateConfig(id, { accessKeyId: k.accessKeyId, sees: null });
      }
    }
    if (b.model !== undefined) await d.actions.setModel(id, b.model);
    if (b.monthlyCapUsd !== undefined) await store.setCap(id, b.monthlyCapUsd);
    if (b.repos !== undefined) await d.actions.setRepos(id, b.repos);
    return { connection: await store.get(id) };
  }

  const connections: PlainRoute = (req, res, path) =>
    handled(async () => {
      if (path !== "/api/connections" && !path.startsWith("/api/connections/")) return NEXT;
      // GitHub's own returns (no cookie) stay app.ts's.
      if (path === "/api/connections/github/app/created" || path === "/api/connections/github/app/installed") return NEXT;
      const method = req.method ?? "GET";
      try {
        if (path === "/api/connections") {
          if (method === "GET") {
            return sendJson(res, 200, { connections: await store.list(), spentThisMonthUsd: await store.spentThisMonth(), roles: d.roles, kinds: CONNECTION_KINDS, agents: await d.agents() });
          }
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          const body = await objectBody(req, MAX_CONNECTION_BODY);
          if (body.kind === "github") return sendJson(res, 201, { connection: await d.actions.addToken(body.secret, body.roles) });
          if (body.kind === "server") return sendJson(res, 201, await d.actions.addServer(body));
          if (body.kind !== "api_key") throw new ConnectionError("bad_input", "kind");
          return sendJson(res, 201, await d.actions.addKey({ provider: body.provider, label: body.label, secret: body.secret, config: body.config, roles: body.roles }));
        }
        if (path.startsWith("/api/connections/github/app/")) {
          if (!d.githubApp) throw new HttpError(503, "connections_off");
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          const session = createHash("sha256").update(readCookie(req, COOKIE) ?? "").digest("hex");
          const step = path.slice("/api/connections/github/app/".length);
          if (step === "start") return sendJson(res, 200, d.githubApp.start(session, req.headers.origin ?? d.allowedOrigins[0], (await objectBody(req)).back ?? null));
          if (step === "finish") return sendJson(res, 201, await d.githubApp.finish(session, await objectBody(req)));
          if (step === "install") return sendJson(res, 200, await d.githubApp.install(session, await objectBody(req)));
          throw new HttpError(404, "not_found");
        }
        const m = CONNECTION_PATH.exec(path);
        if (!m) throw new HttpError(404, "not_found");
        const id = m[1]!;
        if (!m[2]) {
          if (method === "GET") return sendJson(res, 200, { connection: await store.get(id) });
          checkOrigin(req);
          if (method === "PATCH") return sendJson(res, 200, await patch(id, await objectBody(req, MAX_PATCH_BODY)));
          if (method !== "DELETE") throw new HttpError(405, "method_not_allowed");
          await store.remove(id);
          res.writeHead(204, { "cache-control": "no-store" });
          res.end();
          return;
        }
        if (m[2] === "test") {
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          return sendJson(res, 200, await d.actions.test(id));
        }
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        if (m[2] === "server-setup") return sendJson(res, 200, await d.actions.serverSetup(id));
        // The repo picker: each repo with the lean project that holds it, if one does.
        const held = await d.repoProjects();
        return sendJson(res, 200, { repos: (await d.actions.repos(id)).map((r) => ({ ...r, project: held.get(r.fullName.toLowerCase()) ?? r.project })) });
      } catch (e) {
        return failure(res, e);
      }
    });

  const servers: PlainRoute = (req, res, path) =>
    handled(async () => {
      if (path !== "/api/servers" && !path.startsWith("/api/servers/")) return NEXT;
      const method = req.method ?? "GET";
      try {
        if (path === "/api/servers") {
          if (method !== "GET") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, { servers: await d.servers.list() });
        }
        // This server (the machine Weemuu runs on): the owner's one press adds it, or answers the one there is.
        if (path === "/api/servers/this") {
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          const r = await d.servers.addThis();
          return sendJson(res, r.created ? 201 : 200, r);
        }
        const m = SERVER_PATH.exec(path);
        if (!m) throw new HttpError(404, "not_found");
        if (!m[2]) {
          if (method === "GET") return sendJson(res, 200, await d.servers.get(m[1]!));
          if (method !== "PATCH") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          return sendJson(res, 200, await d.servers.patch(m[1]!, await objectBody(req)));
        }
        if (method !== "POST") throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        await d.servers.check(m[1]!);
        return sendJson(res, 202, { checking: true });
      } catch (e) {
        return failure(res, e);
      }
    });

  const map: PlainRoute = (req, res, path) =>
    handled(async () => {
      if (path !== "/api/map-servers" && path !== "/api/map-servers/create") return NEXT;
      if (!d.map) throw new HttpError(503, "projects_off");
      const method = req.method ?? "GET";
      try {
        if (path === "/api/map-servers" && method === "GET") return sendJson(res, 200, await d.map.state());
        if (method !== "POST") throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        const body = await objectBody(req, MAX_PATCH_BODY);
        if (path === "/api/map-servers/create") return sendJson(res, 200, await d.map.create(body));
        await d.map.start(body);
        return sendJson(res, 202, await d.map.state());
      } catch (e) {
        return failure(res, e);
      }
    });

  return [connections, servers, map];
}
