// The Connections API client (crew-server's /api/connections, lean spec §3: one PATCH per
// connection for what it may change). Every answer is checked against its shape; anything else
// is an error with words for the page. Secrets only ever go out, in a POST or PATCH body; none
// comes back. It asks through the one request() (request.ts).
import {
  asTested,
  connectionError,
  isConnection,
  isConnectionsList,
  isNewServer,
  isServerSetup,
  type ServerSetup,
  isRepo,
  type Connection,
  type ConnectionsList,
  type Level,
  type NewServer,
  type Repo,
  type ServerGrant,
  type Tested,
} from "./connections-view.ts";
import { request } from "./request.ts";

/** request()'s shape, so tests can pass their own. */
export type Send = typeof request;

export type Result<T> = { ok: true; value: T } | { ok: false; status: number; code: string | null; message: string };

export interface NewApiKey {
  provider: string;
  label: string;
  secret: string;
  config?: Record<string, string | number | boolean | string[]>;
  roles?: string[];
}

export function connectionsApi(send: Send = request) {
  async function call<T>(path: string, check: (body: unknown) => T | null, init: { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown } = {}, want = [200, 201]): Promise<Result<T>> {
    const res = await send(path, init).catch(() => ({ status: 0, body: null }));
    if (res.status === 0) return { ok: false, status: 0, code: null, message: connectionError(0, null) };
    const body = res.body;
    const value = want.includes(res.status) ? check(body) : null;
    if (value !== null) return { ok: true, value };
    const code = typeof (body as { error?: unknown } | null)?.error === "string" ? (body as { error: string }).error : null;
    return { ok: false, status: res.status, code, message: connectionError(want.includes(res.status) ? 500 : res.status, body) };
  }
  const field = <K extends string, T>(key: K, ok: (v: unknown) => v is T) => (b: unknown): T | null => {
    const v = (b as Record<string, unknown> | null)?.[key];
    return ok(v) ? v : null;
  };
  const connection = field("connection", isConnection);
  const id = (s: string) => encodeURIComponent(s);
  /** One change to a connection: PATCH /api/connections/:id with the fields to change. */
  const patch = (cid: string, body: Record<string, unknown>) => call<Connection>(`/api/connections/${id(cid)}`, connection, { method: "PATCH", body });

  return {
    list: () => call<ConnectionsList>("/api/connections", (b) => (isConnectionsList(b) ? b : null)),
    get: (cid: string) => call<Connection>(`/api/connections/${id(cid)}`, connection),
    /** A pasted GitHub token: Weemuu checks it with GitHub before saving. */
    addGitHubToken: (secret: string, roles?: (string | { role: string; level: Level })[]) => call<Connection>("/api/connections", connection, { method: "POST", body: { kind: "github", secret, ...(roles ? { roles } : {}) } }),
    /** Gemini is tested on save: its models come back (empty for a bad key). */
    addApiKey: (k: NewApiKey) => {
      // config.domains is the server's to set; the page never sends it.
      const config = Object.fromEntries(Object.entries(k.config ?? {}).filter(([key]) => key !== "domains"));
      return call<Tested>("/api/connections", asTested, { method: "POST", body: { kind: "api_key", ...k, ...(k.config ? { config } : {}) } });
    },
    /** Weemuu makes the server's key; the answer has the line for ~/.ssh/authorized_keys. */
    /** A server's setup block, key line and cleanup block, always built by crew-server. */
    serverSetup: (cid: string) => call<ServerSetup>(`/api/connections/${id(cid)}/server-setup`, (b) => (isServerSetup(b) ? b : null)),
    /** "setup" (default): Weemuu's own read-only user, made by a script; "existing": a user the owner names. */
    addServer: (o: { host: string; port?: number; label?: string; mode: "setup" | "existing"; user?: string; from?: string }) =>
      call<NewServer>("/api/connections", (b) => (isNewServer(b) ? { ...b, setupScript: b.setupScript ?? null } : null), { method: "POST", body: { kind: "server", ...o } }),
    /** This server (the machine Weemuu runs on): added with one press, or the one there is; its first check starts. */
    addThisServer: () => call<Connection>("/api/servers/this", (b) => {
      const c = ((b as { server?: { connection?: unknown } } | null)?.server ?? null)?.connection;
      return isConnection(c) ? c : null;
    }, { method: "POST" }, [200, 201]),
    /** A model from the last Test only. */
    setModel: (cid: string, model: string) => patch(cid, { model }),
    /** null removes the cap: then no paid calls are made. */
    setCap: (cid: string, monthlyCapUsd: number | null) => patch(cid, { monthlyCapUsd }),
    remove: (cid: string) => call<true>(`/api/connections/${id(cid)}`, () => true, { method: "DELETE" }, [204]),
    /** Not for servers: a server is given per agent (setGrants). A plain role means read. */
    setRoles: (cid: string, roles: (string | { role: string; level: Level })[]) => patch(cid, { roles }),
    /** A server: each Weemuu's level there, read or write, through the SSH broker. Replaces the list. */
    setGrants: (cid: string, grants: ServerGrant[]) => patch(cid, { grants }),
    /** A new secret: the status goes back to untested. */
    replaceSecret: (cid: string, secret: string) => patch(cid, { secret }),
    /** AWS Amplify: the access key's two parts and its region; Weemuu tests it with AWS (listApps) before the answer. */
    addAmplify: (k: { accessKeyId: string; secretAccessKey: string; region: string }) => call<Tested>("/api/connections", asTested, { method: "POST", body: { kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: { accessKeyId: k.accessKeyId, secretAccessKey: k.secretAccessKey }, config: { region: k.region } } }),
    /** A new AWS key for the same connection: both parts again. */
    replaceAwsKey: (cid: string, k: { accessKeyId: string; secretAccessKey: string }) => patch(cid, { secret: { accessKeyId: k.accessKeyId, secretAccessKey: k.secretAccessKey } }),
    /** {connection}, with models for Gemini. */
    test: (cid: string) => call<Tested>(`/api/connections/${id(cid)}/test`, asTested, { method: "POST" }),
    repos: (cid: string) => call<Repo[]>(`/api/connections/${id(cid)}/repos`, (b) => {
      const r = (b as { repos?: unknown } | null)?.repos;
      return Array.isArray(r) && r.every(isRepo) ? r : null;
    }),
    /** GitHub: replaces the list of repos Weemuu may see. */
    setRepos: (cid: string, repos: string[]) => patch(cid, { repos }),
    /** GitHub App, step 1: where to post the manifest (github.com/settings/apps/new) and the manifest itself. */
    /** `back`: the app made from onboarding's GitHub step comes back to it, by the URL. */
    appStart: (back: "setup:github" | null = null) =>
      call<{ action: string; manifest: string }>("/api/connections/github/app/start", (b) => {
        const v = b as { action?: unknown; manifest?: unknown } | null;
        return typeof v?.action === "string" && /^https:\/\/github\.com\//.test(v.action) && typeof v.manifest === "string" ? { action: v.action, manifest: v.manifest } : null;
      }, { method: "POST", body: back ? { back } : {} }),
    /** Step 2: GitHub made the app; Weemuu keeps its key. Then the owner installs it at installUrl. */
    appFinish: (code: string, state: string) =>
      call<{ connection: Connection; installUrl: string }>("/api/connections/github/app/finish", (b) => {
        const v = b as { connection?: unknown; installUrl?: unknown } | null;
        return isConnection(v?.connection) && typeof v.installUrl === "string" && /^https:\/\/github\.com\//.test(v.installUrl) ? { connection: v.connection, installUrl: v.installUrl } : null;
      }, { method: "POST", body: { code, state } }),
    /** Step 3: installed on the repos the owner ticked on GitHub. */
    appInstall: (installationId: string, state: string | null) =>
      call<Connection>("/api/connections/github/app/install", connection, { method: "POST", body: { installationId: Number(installationId), ...(state ? { state } : {}) } }),
  };
}

export type ConnectionsApi = ReturnType<typeof connectionsApi>;
