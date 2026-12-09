// What the Connections page starts, beyond saving: Test, the repo
// list, and New project from GitHub (a read-only clone, then the project row with its repo
// folder, ready for onboarding). Each use of a secret goes through the store, which logs it.
import { rm } from "node:fs/promises";
import type pg from "pg";
import { Secret } from "../secret.ts";
import { cloneRepo, GitHubError, parseRepo, pullRepo, type GitHub, type Repo } from "./github.ts";
import { RECONNECT, type GitHubApp } from "./github-app.ts";
import { EARTHGL_REASONS, EarthglError, type Earthgl } from "./earthgl.ts";
import { AMPLIFY_REASONS, AmplifyError, DEFAULT_REGION, readAwsKey, REGION, type Amplify, type AmplifyApp } from "./amplify.ts";
import { GEMINI_DOMAIN, GEMINI_REASONS, GeminiError, type Gemini, type ImageModel } from "./gemini.ts";
import { authorizedKeysLine, generateKey, parseHost, parsePort, parseUser, SERVER_REASONS, ServerError, testServer, type Run } from "./servers.ts";
import { CHECK_USER, cleanupScript, forcedKeyLine, parseFrom, setupScript } from "../servermap/server-script.ts";
import { ConnectionError, type ConfigValue, type Connections, type ConnectionView, type RoleGrant } from "./store.ts";

/** API key providers whose Test Weemuu knows: saving one tests it at once. */
const KEY_TESTS = new Set(["gemini", "earthgl", "amplify"]);

/** What an AWS key's Test saw, in a line: "Sees 2 apps: earnestio-app (example-org/earnestio-app, main), …". */
export function seesWords(apps: readonly AmplifyApp[], region: string): string {
  if (!apps.length) return `Sees no Amplify apps in ${region}.`;
  const each = apps.map((a) => `${a.name} (${[a.repo, a.productionBranch].filter(Boolean).join(", ") || "no repo"})`);
  const line = `Sees ${apps.length} app${apps.length === 1 ? "" : "s"}: ${each.join(", ")}`;
  return line.length > 480 ? `${line.slice(0, 479)}…` : line;
}

/** Plain sentences for a failed Test; never GitHub's own text, which could echo input. */
const GITHUB_REASONS: Partial<Record<GitHubError["code"], string>> = {
  expired: "GitHub says this sign-in isn't valid any more. Sign in again.",
  rejected: "GitHub refused the call (rate limit or missing permission).",
  unreachable: "GitHub didn't answer. Try again in a minute.",
};

export interface ActionsDeps {
  pool: pg.Pool;
  connections: Connections;
  github: GitHub;
  /** Google's Gemini API, for an API key's Test. Required, so a test can't reach the real one by accident. */
  gemini: Gemini;
  /** earth.gl's light and weather (coffee C5), for an earthgl key's Test; none: the key shows as Not tested. */
  earthgl?: Earthgl;
  /** AWS Amplify (connections/amplify.ts), for an AWS key's Test; none: the key shows as Not tested. */
  amplify?: Pick<Amplify, "listApps">;
  /** Runs ssh-keygen and ssh (servers.ts runCommand). Required, so a test can't log in anywhere by accident. */
  run: Run;
  /** Where clones go (CREW_REPOS_DIR, default <data folder>/repos). */
  reposDir: string;
  /** The owner's company; null before setup saved one. */
  companyId: () => string | null;
  /** Spaces' saveProject for the owner's company: checks the repo folder like any other. */
  saveProject: (raw: unknown) => Promise<{ id: string }>;
  /** After a server's Test works: its first checks, with the probe (servermap/service.ts). */
  afterServerTest?: (id: string) => Promise<void>;
  /** Connect GitHub with an app (github-app.ts); null: tokens only. */
  githubApp?: GitHubApp | null;
  git?: Parameters<typeof cloneRepo>[0]["git"];
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export type ActionErrorCode = "no_company" | "project_exists" | "not_github" | "no_test" | "no_models" | "repo_not_allowed";

export class ActionError extends Error {
  readonly code: ActionErrorCode;
  constructor(code: ActionErrorCode) {
    super(code);
    this.name = "ActionError";
    this.code = code;
  }
}

/** A project id from a repo name: lower case, letters, digits and hyphens, at most 40. */
export function projectIdFor(name: string): string {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return /^[a-z0-9]/.test(id) ? id : `repo-${id}`.slice(0, 40);
}

/**
 * The token a clone or pull of this repo uses, and the repo's details: an app's installation
 * token for that repo only (contents read), or the pasted token. The use is logged
 * by the store either way. The caller has checked the owner picked the repo.
 */
export async function repoAccess(
  o: { connections: Pick<Connections, "forOwner">; github: GitHub; githubApp?: GitHubApp | null | undefined },
  c: ConnectionView,
  fullName: string,
  purpose: string,
): Promise<{ token: Secret; repo: () => Promise<Repo> }> {
  if (c.provider === "github_app") {
    if (!o.githubApp) throw new ActionError("not_github");
    const app = o.githubApp;
    const token = await app.token(c, purpose, [fullName]);
    return { token, repo: () => app.repo(c, fullName) };
  }
  const { secret } = await o.connections.forOwner(c.id, purpose);
  return { token: secret, repo: () => o.github.repo(secret, fullName) };
}

/**
 * What the owner puts on a server, and takes off again: the forced line and root block (setup),
 * or a plain line (existing). Always built here from the stored mode, from and public key, so
 * the page shows exactly this and never makes a line itself.
 */
type ServerSetup = { authorizedKeysLine: string; setupScript: string | null; cleanupScript: string };
function serverSetup(connection: ConnectionView): ServerSetup {
  const pub = String(connection.config.publicKey ?? "");
  const from = typeof connection.config.from === "string" ? connection.config.from : null;
  const user = String(connection.config.user ?? "");
  // Servers added before the setup way were plain key lines for a user the owner named.
  if (connection.config.mode !== "setup") return { authorizedKeysLine: authorizedKeysLine(pub, from), setupScript: null, cleanupScript: cleanupScript({ mode: "existing", publicLine: pub, user, label: connection.label }) };
  return { authorizedKeysLine: forcedKeyLine(pub, from), setupScript: setupScript({ publicLine: pub, from, label: connection.label }), cleanupScript: cleanupScript({ mode: "setup", publicLine: pub, user, label: connection.label }) };
}

export function createConnectionActions(deps: ActionsDeps) {
  const { connections, github } = deps;
  const { gemini } = deps;
  const now = deps.now ?? Date.now;

  /** Each repo with the owner's project that holds it, if one does. */
  async function withProjects<R extends Repo>(list: R[]): Promise<(R & { project: { id: string; name: string } | null })[]> {
    const companyId = deps.companyId();
    const held = new Map<string, { id: string; name: string }>();
    if (companyId && list.length) {
      const r = await deps.pool.query<{ repo: string; id: string; name: string }>(
        `SELECT DISTINCT ON (lower(r.repo)) lower(r.repo) AS repo, p.id, p.name FROM project_repo r JOIN project p ON p.company_id = r.company_id AND p.id = r.project_id
          WHERE r.company_id = $1 AND lower(r.repo) = ANY($2::text[]) ORDER BY lower(r.repo), r.position`,
        [companyId, list.map((x) => x.fullName.toLowerCase())],
      );
      for (const x of r.rows) held.set(x.repo, { id: x.id, name: x.name });
    }
    return list.map((x) => ({ ...x, project: held.get(x.fullName.toLowerCase()) ?? null }));
  }

  async function githubOnly(id: string): Promise<ConnectionView> {
    const c = await connections.get(id);
    if (c.kind !== "github") throw new ActionError("not_github");
    return c;
  }

  /** Only the repos the owner picked, checked before the token is used at all. */
  function allowedRepo(c: ConnectionView, fullName: string): void {
    if (!c.repos.includes(fullName.toLowerCase())) throw new ActionError("repo_not_allowed");
  }

  async function saveFromToken(token: string, method: "token", roles: unknown = []): Promise<string> {
    const { login, flags } = await github.user(new Secret(token));
    const c = await connections.add({ kind: "github", provider: "github", label: `GitHub (${login})`, secret: token, config: { login, method, ...flags }, roles: roles as RoleGrant[] });
    await connections.setStatus(c.id, "ok");
    return c.id;
  }

  /** How many repos a pasted token can read that the owner didn't pick (an app's tokens cover the picks only). */
  async function flagUnpicked(c: ConnectionView, list: { allowed: boolean }[]): Promise<ConnectionView | null> {
    if (c.provider === "github_app") return null;
    const unpickedRepos = list.filter((r) => !r.allowed).length;
    return c.config.unpickedRepos === unpickedRepos ? c : connections.updateConfig(c.id, { unpickedRepos });
  }

  async function test(id: string): Promise<{ connection: ConnectionView; models?: ImageModel[] }> {
    const c = await connections.get(id);
    if (c.kind === "github" && c.provider === "github_app") {
      // An app is tested through its installation: a token, and the repos it can read.
      if (!deps.githubApp) throw new ActionError("no_test");
      if (typeof c.config.installationId !== "number") return { connection: await connections.setStatus(id, "untested", "Install the app on GitHub to finish connecting.") };
      try {
        await deps.githubApp.repos(c);
        return { connection: await connections.setStatus(id, "ok") };
      } catch (e) {
        if (!(e instanceof GitHubError)) throw e;
        return { connection: await connections.setStatus(id, e.code === "expired" ? "expired" : "failed", e.code === "expired" ? RECONNECT : (GITHUB_REASONS[e.code] ?? GITHUB_REASONS.unreachable!)) };
      }
    }
    if (c.kind === "github") {
      const { secret } = await connections.forOwner(id, "test");
      try {
        const { login, flags } = await github.user(secret);
        // The kind and scopes can change on GitHub (a token's scopes can be edited): read again.
        await connections.updateConfig(id, { login, ...flags, ...(flags.scopes ? {} : { scopes: null }) });
        return { connection: await connections.setStatus(id, "ok") };
      } catch (e) {
        if (!(e instanceof GitHubError)) throw e;
        return { connection: await connections.setStatus(id, e.code === "expired" ? "expired" : "failed", GITHUB_REASONS[e.code] ?? GITHUB_REASONS.unreachable!) };
      }
    }
    if (c.kind === "api_key" && c.provider === "gemini") {
      const { secret } = await connections.forOwner(id, "test");
      try {
        const models = await gemini.listImageModels(secret);
        const ids = models.map((m) => m.id);
        // A model picked before stays only while the key can still use it.
        const keep = typeof c.config.model === "string" && ids.includes(c.config.model);
        await connections.updateConfig(id, { models: ids, model: keep ? c.config.model : null, domains: [GEMINI_DOMAIN] });
        const connection = await connections.setStatus(id, models.length ? "ok" : "failed", models.length ? null : "This key can't use any model that makes images.");
        return { connection, models };
      } catch (e) {
        if (!(e instanceof GeminiError)) throw e;
        return { connection: await connections.setStatus(id, "failed", GEMINI_REASONS[e.code]), models: [] };
      }
    }
    // earth.gl's key (coffee C5): one briefing at 0°, 0° (no place of the owner's goes out in a Test).
    if (c.kind === "api_key" && c.provider === "earthgl" && deps.earthgl) {
      const { secret } = await connections.forOwner(id, "test");
      try {
        const b = await deps.earthgl.briefing(secret, 0, 0, 1);
        await connections.updateConfig(id, { domains: [] });
        return { connection: await connections.setStatus(id, b ? "ok" : "failed", b ? null : "earth.gl answered, but not with a light briefing.") };
      } catch (e) {
        if (!(e instanceof EarthglError)) throw e;
        return { connection: await connections.setStatus(id, "failed", EARTHGL_REASONS[e.code]) };
      }
    }
    // An AWS key (Amplify): the apps it sees in its region. Weemuu's own: no Weemuu reaches AWS with it.
    if (c.kind === "api_key" && c.provider === "amplify" && deps.amplify) {
      const { secret } = await connections.forOwner(id, "test");
      const region = typeof c.config.region === "string" ? c.config.region : DEFAULT_REGION;
      try {
        const apps = await deps.amplify.listApps({ key: secret, region });
        await connections.updateConfig(id, { sees: seesWords(apps, region), domains: [] });
        return { connection: await connections.setStatus(id, "ok") };
      } catch (e) {
        if (!(e instanceof AmplifyError)) throw e;
        return { connection: await connections.setStatus(id, "failed", AMPLIFY_REASONS[e.code]) };
      }
    }
    // This server (provider local) has no key or address to test: Check now is its test.
    if (c.kind === "server" && c.provider === "local") throw new ActionError("no_test");
    if (c.kind === "server") {
      const { secret } = await connections.forOwner(id, "test");
      const host = parseHost(c.config.host);
      const user = parseUser(c.config.user);
      const port = parsePort(c.config.port);
      if (!host || !user || !port) return { connection: await connections.setStatus(id, "failed", "This server's address isn't complete. Remove it and add it again.") };
      const pinned = typeof c.config.knownHosts === "string" && c.config.knownHosts ? c.config.knownHosts : null;
      try {
        const r = await testServer({ key: secret, address: { host, port, user }, knownHosts: pinned, run: deps.run });
        // The first Test that works pins the host key; later ones must see the same.
        if (!pinned && r.knownHosts) await connections.updateConfig(id, { knownHosts: r.knownHosts, hostKeyFingerprint: r.hostKeyFingerprint });
        await connections.setStatus(id, "ok");
        // The first checks, with the probe: the card shows read-only or each weakness at once.
        await deps.afterServerTest?.(id).catch(() => undefined);
        return { connection: await connections.get(id) };
      } catch (e) {
        if (!(e instanceof ServerError) || e.code === "keygen_failed") throw e;
        return { connection: await connections.setStatus(id, "failed", SERVER_REASONS[e.code]) };
      }
    }
    throw new ActionError("no_test");
  }

  return {

    /**
     * A real call with the secret; the answer sets the status the page shows. Gemini's Test
     * also lists the image models the key can use; the owner then picks one.
     */
    test,

    /**
     * A server: Weemuu makes its own ed25519 key. The easy and safe way ("setup", the default)
     * hands back one block for the owner to run as root: a dedicated weemuu user whose key can
     * only run the read-only checks (servermap/server-script.ts). The override ("existing")
     * hands back a plain key line for a user the owner names, which the card then flags.
     * Untested until the owner has run it and pressed Test.
     */
    async addServer(raw: unknown): Promise<{ connection: ConnectionView } & ServerSetup> {
      const b = (raw ?? {}) as { label?: unknown; host?: unknown; port?: unknown; user?: unknown; roles?: unknown; mode?: unknown; from?: unknown };
      // Servers are given per project and role (project-servers.ts), never here.
      connections.checkRoles(b.roles, "server");
      const mode = b.mode === undefined || b.mode === null ? "setup" : b.mode;
      if (mode !== "setup" && mode !== "existing") throw new ConnectionError("bad_input", "mode");
      const host = parseHost(b.host);
      if (!host) throw new ConnectionError("bad_input", "host");
      const user = mode === "setup" ? CHECK_USER : parseUser(b.user);
      if (!user || (mode === "setup" && b.user !== undefined && b.user !== null && b.user !== "" && b.user !== CHECK_USER)) throw new ConnectionError("bad_input", "user");
      const port = parsePort(b.port);
      if (!port) throw new ConnectionError("bad_input", "port");
      let from: string | null;
      try {
        from = parseFrom(b.from);
      } catch {
        throw new ConnectionError("bad_input", "from");
      }
      const label = typeof b.label === "string" && b.label.trim() ? b.label : host;
      const key = await generateKey(`weemuu-${host}`, { run: deps.run });
      const connection = await connections.add({
        kind: "server",
        provider: "ssh",
        label,
        secret: key.privateKey,
        config: {
          host,
          port,
          user,
          mode,
          ...(from ? { from } : {}),
          publicKey: key.publicLine,
          keyFingerprint: key.fingerprint,
          // A user the owner named gets a key that can run anything: known before any check.
          ...(mode === "existing" ? { access: "full", flags: { keyAnyCommand: true, userSudo: null, rootLogin: null, passwordLogin: null, sharedUser: null, dockerGroup: null } } : {}),
        },
      });
      return { connection, ...serverSetup(connection) };
    },

    /** The setup block or key line again, for a server added earlier. */
    async serverSetup(id: string): Promise<ServerSetup> {
      const c = await connections.get(id);
      if (c.kind !== "server" || c.provider === "local") throw new ActionError("no_test");
      return serverSetup(c);
    },

    /** The model the owner picked, from the list the last Test found. */
    async setModel(id: string, raw: unknown): Promise<ConnectionView> {
      const c = await connections.get(id);
      if (c.kind !== "api_key" || c.provider !== "gemini") throw new ActionError("no_models");
      const models = Array.isArray(c.config.models) ? c.config.models : [];
      if (typeof raw !== "string" || !models.includes(raw)) throw new ConnectionError("bad_input", "model");
      return connections.updateConfig(id, { model: raw });
    },

    /** An API key: saved, then tested at once (Gemini lists its models). */
    async addKey(input: { provider: unknown; label: unknown; secret: unknown; config?: unknown; roles?: unknown }): Promise<{ connection: ConnectionView; models?: ImageModel[] }> {
      const provider = typeof input.provider === "string" ? input.provider : "";
      const config = { ...((input.config ?? {}) as Record<string, ConfigValue>) };
      // What the page may not set itself: the models and the choice come from a Test.
      delete config.models;
      delete config.model;
      delete config.monthlyCapUsd;
      // Which domains a connection reaches is the server's to say (a Test sets them).
      delete config.domains;
      delete config.sees;
      // An AWS key: its two parts as one secret (the store checks them), the region and the key's
      // id (not secret: AWS shows it in the console) beside it; always "AWS Amplify", for no role.
      if (provider === "amplify") {
        const region = config.region === undefined ? DEFAULT_REGION : config.region;
        if (typeof region !== "string" || !REGION.test(region)) throw new ConnectionError("bad_input", "region");
        const key = readAwsKey(input.secret);
        if (!key) throw new ConnectionError("bad_input", "secret");
        const c = await connections.add({ kind: "api_key", provider, label: "AWS Amplify", secret: input.secret as string, config: { region, accessKeyId: key.accessKeyId }, roles: input.roles as RoleGrant[] | undefined });
        return test(c.id);
      }
      const c = await connections.add({ kind: "api_key", provider, label: input.label as string, secret: input.secret as string, config, roles: input.roles as RoleGrant[] | undefined });
      return KEY_TESTS.has(provider) ? test(c.id) : { connection: c };
    },

    /**
     * Every repo the token can read, for the picker, each saying whether the owner picked it and
     * which project it is in already (Connections offers "Make a project" for the rest).
     */
    async repos(id: string): Promise<(Repo & { allowed: boolean; project: { id: string; name: string } | null })[]> {
      const c = await githubOnly(id);
      if (c.provider === "github_app") {
        if (!deps.githubApp) throw new ActionError("not_github");
        return withProjects((await deps.githubApp.repos(c)).map((r) => ({ ...r, allowed: c.repos.includes(r.fullName.toLowerCase()) })));
      }
      const { secret } = await connections.forOwner(id, "list repos");
      try {
        const list = (await github.repos(secret)).map((r) => ({ ...r, allowed: c.repos.includes(r.fullName.toLowerCase()) }));
        await flagUnpicked(c, list);
        return await withProjects(list);
      } catch (e) {
        if (e instanceof GitHubError && e.code === "expired") await connections.setStatus(id, "expired", GITHUB_REASONS.expired!);
        throw e;
      }
    },

    /** The owner's pick of repos; anything not GitHub is refused like the other GitHub calls. */
    async setRepos(id: string, raw: unknown): Promise<ConnectionView> {
      await githubOnly(id);
      const saved = await connections.setRepos(id, raw);
      if (saved.provider === "github_app") return saved;
      // A token reads what it reads, whatever the picks: say how much more than the picks.
      try {
        const { secret } = await connections.forOwner(id, "list repos");
        return (await flagUnpicked(saved, (await github.repos(secret)).map((r) => ({ allowed: saved.repos.includes(r.fullName.toLowerCase()) })))) ?? saved;
      } catch (e) {
        if (e instanceof GitHubError) return saved;
        throw e;
      }
    },

    /**
     * New project from GitHub: a read-only clone into the repos folder, then the project row
     * with repo_dir set and the link to the repo. A project id already taken is refused,
     * so this never overwrites a project.
     */
    async fromGitHub(raw: unknown): Promise<{ projectId: string; repoDir: string; reused: boolean }> {
      const b = (raw ?? {}) as { connectionId?: unknown; repo?: unknown; id?: unknown; name?: unknown; brandId?: unknown };
      const companyId = deps.companyId();
      if (!companyId) throw new ActionError("no_company");
      if (typeof b.connectionId !== "string") throw new ConnectionError("bad_input", "connectionId");
      const parsed = parseRepo(b.repo);
      if (!parsed) throw new ConnectionError("bad_input", "repo");
      const conn = await githubOnly(b.connectionId);
      allowedRepo(conn, parsed.fullName);
      const projectId = typeof b.id === "string" && b.id ? b.id : projectIdFor(parsed.name);
      const taken = await deps.pool.query("SELECT 1 FROM project WHERE company_id = $1 AND id = $2", [companyId, projectId]);
      if (taken.rowCount) throw new ActionError("project_exists");

      const access = await repoAccess(deps, conn, parsed.fullName, `clone ${parsed.fullName}`);
      const repo = await access.repo();
      const clone = await cloneRepo({ token: access.token, repo, reposDir: deps.reposDir, ...(deps.git ? { git: deps.git } : {}) });
      let saved = false;
      try {
        await deps.saveProject({
          id: projectId,
          name: typeof b.name === "string" && b.name.trim() ? b.name : parsed.name,
          about: repo.description || null,
          brandId: typeof b.brandId === "string" && b.brandId ? b.brandId : null,
          repoDir: clone.dir,
        });
        saved = true;
        await deps.pool.query(
          `INSERT INTO project_repo (company_id, project_id, position, connection_id, repo, default_branch, dir, cloned_at) VALUES ($1, $2, 0, $3, $4, $5, $6, $7)`,
          [companyId, projectId, b.connectionId, repo.fullName, repo.defaultBranch, clone.dir, new Date(now())],
        );
      } catch (e) {
        // What this call made goes again, so a retry starts clean.
        if (saved) await deps.pool.query("DELETE FROM project WHERE company_id = $1 AND id = $2", [companyId, projectId]).catch(() => undefined);
        if (!clone.reused) await rm(clone.dir, { recursive: true, force: true });
        throw e;
      }
      return { projectId, repoDir: clone.dir, reused: clone.reused };
    },

    /**
     * Brings each of a GitHub project's clones up to date (fast-forward only). Every repo is
     * checked against the owner's picks before any token is used.
     */
    async pull(projectId: string): Promise<{ pulledAt: string }> {
      const companyId = deps.companyId();
      if (!companyId) throw new ActionError("no_company");
      const rows = (
        await deps.pool.query<{ position: number; connection_id: string | null; repo: string; dir: string | null }>(
          "SELECT position, connection_id, repo, dir FROM project_repo WHERE company_id = $1 AND project_id = $2 AND dir IS NOT NULL ORDER BY position",
          [companyId, projectId],
        )
      ).rows;
      if (!rows.length) throw new ConnectionError("not_found");
      const views = new Map<string, ConnectionView>();
      for (const r of rows) {
        if (!r.connection_id) throw new ActionError("not_github");
        const c = views.get(r.connection_id) ?? (await githubOnly(r.connection_id));
        views.set(c.id, c);
        allowedRepo(c, r.repo);
      }
      const at = new Date(now());
      for (const r of rows) {
        const { token } = await repoAccess(deps, views.get(r.connection_id!)!, r.repo, `pull ${r.repo}`);
        await pullRepo({ token, dir: r.dir!, ...(deps.git ? { git: deps.git } : {}) });
        await deps.pool.query("UPDATE project_repo SET pulled_at = $4 WHERE company_id = $1 AND project_id = $2 AND position = $3", [companyId, projectId, r.position, at]);
      }
      return { pulledAt: at.toISOString() };
    },

    /** A pasted token: checked with a real call first, then saved as a GitHub connection. */
    async addToken(raw: unknown, roles?: unknown): Promise<ConnectionView> {
      if (typeof raw !== "string" || !raw.trim()) throw new ConnectionError("bad_input", "secret");
      connections.checkRoles(roles, "github");
      return connections.get(await saveFromToken(raw.trim(), "token", roles ?? []));
    },
  };
}

export type ConnectionActions = ReturnType<typeof createConnectionActions>;
