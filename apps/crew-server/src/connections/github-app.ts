// Connect GitHub with a GitHub App made from a manifest (plan "Connect GitHub (app)"), so no
// one makes a token by hand. The owner's browser carries every step; GitHub never has to reach
// Weemuu:
//   start    the manifest form for github.com/settings/apps/new, with a single-use state
//   created  GitHub's redirect with a code; the page hands it to finish (the session cookie is
//            SameSite=Strict, so the redirect itself carries none)
//   finish   the code becomes the app: its id, slug and private key (sealed in the vault). The
//            client secret and webhook secret are dropped unread. Answers the install link.
//   install  the installation, checked with the app's own key (GitHub warns installation_id
//            can be forged); the repos the owner chose on GitHub become the picked repos
// Tokens are an installation's, minted with an RS256 JWT for the picked repos, kept in memory
// and renewed before their hour is up. Never stored, never logged. Reading asks for contents
// read; the hand-over (hire/handover-push.ts) and a task's push (process/push.ts) ask for WRITE
// for the one repo they push to. Merging (process/merge.ts, S8) reads the pull request and its CI
// (CI_READ: checks and statuses, read) and merges it at one commit, with the WRITE token.
import { createPrivateKey, createPublicKey, createHash, randomBytes, sign } from "node:crypto";
import { Secret } from "../secret.ts";
import { GitHubError, parseRepo, sizeOf, type Fetch, type Repo } from "./github.ts";
import { ConnectionError, type Connections, type ConnectionView } from "./store.ts";

const API = "https://api.github.com";
export const STATE_TTL_MS = 10 * 60_000;
/** A token is renewed once it has less than this left (GitHub's last an hour). */
const RENEW_MS = 5 * 60_000;
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const CODE = /^[A-Za-z0-9_-]{1,200}$/;
const STATE = /^[A-Za-z0-9_-]{20,100}$/;
export const RECONNECT = "GitHub says this app's install isn't valid any more. Reconnect.";

export class AppFlowError extends Error {
  readonly code: "github_app_state" | "github_app_installation";
  constructor(code: AppFlowError["code"]) {
    super(code);
    this.name = "AppFlowError";
    this.code = code;
  }
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** The app's JWT: RS256, issued a minute back for clock drift, 9 minutes left (GitHub's limit is 10). */
export function appJwt(appId: string | number, pem: Secret, nowMs: number): string {
  const iat = Math.floor(nowMs / 1000) - 60;
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat, exp: iat + 60 + 9 * 60, iss: String(appId) }));
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), createPrivateKey(pem.reveal()));
  return `${head}.${body}.${b64url(sig)}`;
}

/**
 * What a hand-over token may do, for one repo: push a branch and open a pull request, and (S8)
 * merge a task's pull request. GitHub has no permission that pushes only some branches or merges
 * only some pull requests, so the rest is Weemuu's own rule: weemuu/ branches only, never the
 * default branch, never force (handover-push.ts, process/push.ts); a merge only after the owner's
 * Ship yes, with the repo's switch on, at the commit Verify checked (process/merge.ts).
 */
export const WRITE = { contents: "write", pull_requests: "write" } as const;
/** Reading a commit's CI, for the merge: check runs and commit statuses. Installs made before ask the owner to accept these. */
export const CI_READ = { checks: "read", statuses: "read" } as const;
export type Permissions = Readonly<Record<string, "read" | "write">>;
const READ: Permissions = { contents: "read" };

/**
 * What the manifest says: contents and pull requests write (for the hand-over of work the owner
 * approved), checks and statuses read (CI, before a merge), metadata read, no webhooks, private,
 * for one Weemuu. Installs made before ask for less; GitHub asks the owner to accept the new
 * permissions on such an install (the Connections page says so).
 */
/** Where GitHub hands the owner back to, besides Connections: onboarding's GitHub step. */
export const APP_BACK = ["setup:github"] as const;
export type AppBack = (typeof APP_BACK)[number];
export const isAppBack = (v: unknown): v is AppBack => (APP_BACK as readonly unknown[]).includes(v);

export function appManifest(base: string, suffix: string, back: AppBack | null = null): Record<string, unknown> {
  // The app made from onboarding comes back to its step, by the URL itself (plan, step 5).
  const q = back ? `?back=${encodeURIComponent(back)}` : "";
  return {
    name: `Weemuu ${suffix}`,
    url: base,
    description: "Weemuu reads the repos you choose. For work you approve it pushes a weemuu/ branch and opens a pull request. It merges only after your yes, when you turn that on for a repo.",
    hook_attributes: { url: base, active: false },
    redirect_url: `${base}/api/connections/github/app/created${q}`,
    setup_url: `${base}/api/connections/github/app/installed${q}`,
    setup_on_update: true,
    public: false,
    default_permissions: { contents: "write", pull_requests: "write", checks: "read", statuses: "read", metadata: "read" },
    default_events: [],
  };
}

/** The address the owner's browser reached Weemuu at: an http(s) origin, nothing more. */
export function baseFrom(origin: unknown): string {
  if (typeof origin !== "string") throw new ConnectionError("bad_input", "origin");
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    throw new ConnectionError("bad_input", "origin");
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.origin !== origin) throw new ConnectionError("bad_input", "origin");
  return u.origin;
}

export interface AppDeps {
  connections: Pick<Connections, "add" | "get" | "list" | "forOwner" | "updateConfig" | "setStatus" | "setRepos">;
  fetch?: Fetch;
  timeoutMs?: number;
  now?: () => number;
  /** A short random suffix for the app's name (tests fix it). */
  suffix?: () => string;
}

type Pending = { session: string; stage: "manifest" | "install"; connectionId: string | null; expiresAt: number };

export function createGitHubApp(deps: AppDeps) {
  const doFetch: Fetch = deps.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = deps.timeoutMs ?? 15_000;
  const now = deps.now ?? Date.now;
  const { connections } = deps;
  const states = new Map<string, Pending>();
  /** Tokens by connection, then by what they are for (installation, repos, permissions). */
  const tokens = new Map<string, Map<string, { token: Secret; expiresAt: number }>>();

  /** A call to GitHub's API. Throws codes, never text from GitHub. */
  async function api(method: "GET" | "POST" | "PUT", path: string, bearer: string, body?: unknown): Promise<unknown> {
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await doFetch(API + path, {
        method,
        headers: {
          authorization: `Bearer ${bearer}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "weemuu",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new GitHubError("unreachable");
    }
    if (res.status === 401) throw new GitHubError("expired");
    if (res.status === 403 || res.status === 429) throw new GitHubError("rejected");
    if (res.status === 404) throw new GitHubError("not_found");
    if (res.status === 422) throw new GitHubError("invalid");
    // A merge: GitHub says the pull request can't be merged (405), or its head isn't the sha given (409).
    if (res.status === 405) throw new GitHubError("not_mergeable");
    if (res.status === 409) throw new GitHubError("conflict");
    if (res.status !== 200 && res.status !== 201) throw new GitHubError("unreachable");
    return res.json().catch(() => null);
  }

  function newState(p: Omit<Pending, "expiresAt">): string {
    for (const [k, v] of states) if (v.expiresAt <= now()) states.delete(k);
    const s = randomBytes(24).toString("base64url");
    states.set(s, { ...p, expiresAt: now() + STATE_TTL_MS });
    return s;
  }

  /** The state, once: this session's, at this stage, not expired. */
  function takeState(raw: unknown, session: string, stage: Pending["stage"]): Pending {
    const s = typeof raw === "string" && STATE.test(raw) ? states.get(raw) : undefined;
    if (!s || s.session !== session || s.stage !== stage || s.expiresAt <= now()) throw new AppFlowError("github_app_state");
    states.delete(raw as string);
    return s;
  }

  const isApp = (c: ConnectionView) => c.kind === "github" && c.provider === "github_app";

  async function jwtFor(c: ConnectionView, purpose: string): Promise<string> {
    const { secret } = await connections.forOwner(c.id, purpose);
    return appJwt(String(c.config.appId), secret, now());
  }

  /**
   * An installation token, from memory while it has time left. For `repos` only (null: every
   * repo of the install, to list them), with `permissions` only (contents read by default).
   */
  async function installationToken(c: ConnectionView, purpose: string, repos: string[] | null, permissions: Permissions = READ): Promise<Secret> {
    const installation = c.config.installationId;
    if (typeof installation !== "number") throw new GitHubError("expired");
    const perms = Object.entries(permissions).sort(([a], [b]) => (a < b ? -1 : 1));
    const key = `${installation}:${repos ? [...repos].sort().join(",") : "*"}:${perms.map(([k, v]) => `${k}=${v}`).join(",")}`;
    const mine = tokens.get(c.id) ?? new Map<string, { token: Secret; expiresAt: number }>();
    const cached = mine.get(key);
    if (cached && cached.expiresAt - now() > RENEW_MS) return cached.token;
    const jwt = await jwtFor(c, purpose);
    let b: unknown;
    try {
      b = await api("POST", `/app/installations/${installation}/access_tokens`, jwt, {
        ...(repos ? { repositories: repos.map((r) => r.split("/")[1]!) } : {}),
        permissions: Object.fromEntries(perms),
      });
    } catch (e) {
      if (e instanceof GitHubError && (e.code === "expired" || e.code === "not_found")) {
        tokens.delete(c.id);
        await connections.setStatus(c.id, "expired", RECONNECT);
        throw new GitHubError("expired");
      }
      // GitHub refuses a token that asks for more than the install was given (422): an install
      // made read only, until the owner accepts the app's new permissions on GitHub.
      if (e instanceof GitHubError && e.code === "invalid") throw new GitHubError("no_permission");
      throw e;
    }
    const t = (b as { token?: unknown; expires_at?: unknown } | null) ?? {};
    if (typeof t.token !== "string" || !t.token) throw new GitHubError("unreachable");
    const expiresAt = typeof t.expires_at === "string" && Number.isFinite(Date.parse(t.expires_at)) ? Date.parse(t.expires_at) : now() + 60 * 60_000;
    const token = new Secret(t.token);
    for (const [k, v] of mine) if (v.expiresAt - now() <= RENEW_MS) mine.delete(k);
    mine.set(key, { token, expiresAt });
    tokens.set(c.id, mine);
    return token;
  }

  /** A token that may push to and open pull requests on this one repo. */
  async function writeToken(c: ConnectionView, fullName: string): Promise<Secret> {
    const p = parseRepo(fullName);
    if (!p) throw new GitHubError("bad_repo");
    return installationToken(c, `hand over work to ${p.fullName}`, [p.fullName], WRITE);
  }

  const asPull = (raw: unknown, fullName: string): { url: string; number: number } | null => {
    const r = raw as { html_url?: unknown; number?: unknown } | null;
    if (typeof r?.html_url !== "string" || typeof r.number !== "number" || !Number.isSafeInteger(r.number) || r.number < 1) return null;
    // Only GitHub's own address for this repo's pull request is shown to the owner.
    if (r.html_url.toLowerCase() !== `https://github.com/${fullName}/pull/${r.number}`.toLowerCase()) return null;
    return { url: r.html_url, number: r.number };
  };

  /** The repos an installation can read (up to 300). */
  async function installationRepos(token: Secret): Promise<Repo[]> {
    const out: Repo[] = [];
    for (let page = 1; page <= 3; page++) {
      const b = (await api("GET", `/installation/repositories?per_page=100&page=${page}`, token.reveal())) as { repositories?: unknown } | null;
      const list = Array.isArray(b?.repositories) ? b.repositories : [];
      for (const r of list as { full_name?: unknown; private?: unknown; default_branch?: unknown; description?: unknown; size?: unknown }[]) {
        const p = parseRepo(r?.full_name);
        if (!p || typeof r.default_branch !== "string") continue;
        out.push({ fullName: p.fullName, private: r.private === true, defaultBranch: r.default_branch, description: typeof r.description === "string" ? r.description.slice(0, 300) : "", ...sizeOf(r.size) });
      }
      if (list.length < 100) break;
    }
    return out;
  }

  return {
    isApp,

    /** The manifest form the page posts to GitHub. */
    start(session: string, origin: unknown, back: unknown = null): { action: string; manifest: string } {
      const base = baseFrom(origin);
      if (back !== null && back !== undefined && !isAppBack(back)) throw new ConnectionError("bad_input", "back");
      const state = newState({ session, stage: "manifest", connectionId: null });
      const suffix = deps.suffix ? deps.suffix() : randomBytes(3).toString("hex");
      return { action: `https://github.com/settings/apps/new?state=${state}`, manifest: JSON.stringify(appManifest(base, suffix, isAppBack(back) ? back : null)) };
    },

    /** The app GitHub made from the manifest: kept as a GitHub connection, its key sealed. */
    async finish(session: string, raw: unknown): Promise<{ connection: ConnectionView; installUrl: string }> {
      const b = (raw ?? {}) as { code?: unknown; state?: unknown };
      takeState(b.state, session, "manifest");
      if (typeof b.code !== "string" || !CODE.test(b.code)) throw new ConnectionError("bad_input", "code");
      let made: Record<string, unknown>;
      try {
        // The conversion needs no token: the code itself is the proof, and it works once.
        const res = await doFetch(`${API}/app-manifests/${encodeURIComponent(b.code)}/conversions`, {
          method: "POST",
          headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "weemuu" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status === 404 || res.status === 422) throw new GitHubError("expired");
        if (res.status !== 201 && res.status !== 200) throw new GitHubError("unreachable");
        made = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      } catch (e) {
        if (e instanceof GitHubError) throw e;
        throw new GitHubError("unreachable");
      }
      // Only these are kept; client_secret and webhook_secret are never read into a variable.
      const { id, slug, pem, client_id: clientId, owner } = made as { id?: unknown; slug?: unknown; pem?: unknown; client_id?: unknown; owner?: { login?: unknown } };
      if (typeof id !== "number" || typeof slug !== "string" || !SLUG.test(slug) || typeof pem !== "string" || !pem.includes("PRIVATE KEY")) throw new GitHubError("unreachable");
      let keyFingerprint: string;
      try {
        const pub = createPublicKey(createPrivateKey(pem)).export({ type: "spki", format: "der" });
        keyFingerprint = `SHA256:${createHash("sha256").update(pub).digest("base64").replace(/=+$/, "")}`;
      } catch {
        throw new GitHubError("unreachable");
      }
      const account = typeof owner?.login === "string" && /^[A-Za-z0-9-]{1,39}$/.test(owner.login) ? owner.login : null;
      const connection = await connections.add({
        kind: "github",
        provider: "github_app",
        label: `GitHub app (${slug})`.slice(0, 80),
        secret: pem,
        config: { method: "app", appId: id, slug, ...(typeof clientId === "string" && clientId.length <= 100 ? { clientId } : {}), ...(account ? { account } : {}), keyFingerprint },
      });
      const state = newState({ session, stage: "install", connectionId: connection.id });
      return { connection, installUrl: `https://github.com/apps/${slug}/installations/new?state=${state}` };
    },

    /**
     * The installation the owner made on GitHub, checked with the app's own key. Its repos
     * become the picked repos; roles stay as they are (none by default, read only).
     */
    async install(session: string, raw: unknown): Promise<{ connection: ConnectionView }> {
      const b = (raw ?? {}) as { installationId?: unknown; state?: unknown; connectionId?: unknown };
      const installationId = typeof b.installationId === "string" && /^\d{1,15}$/.test(b.installationId) ? Number(b.installationId) : typeof b.installationId === "number" && Number.isSafeInteger(b.installationId) && b.installationId > 0 ? b.installationId : null;
      if (!installationId) throw new ConnectionError("bad_input", "installationId");
      let wanted: string | null = null;
      // GitHub may or may not pass the state on; when it does, it must be right.
      if (b.state !== undefined && b.state !== null && b.state !== "") wanted = takeState(b.state, session, "install").connectionId;
      if (typeof b.connectionId === "string") {
        if (wanted && wanted !== b.connectionId) throw new AppFlowError("github_app_state");
        wanted = b.connectionId;
      }
      const apps = wanted ? [await connections.get(wanted)] : (await connections.list()).filter(isApp);
      for (const c of apps) {
        if (!isApp(c)) throw new ConnectionError("bad_input", "connectionId");
        let inst: { account?: { login?: unknown }; permissions?: { contents?: unknown; pull_requests?: unknown; checks?: unknown; statuses?: unknown } } | null;
        try {
          inst = (await api("GET", `/app/installations/${installationId}`, await jwtFor(c, "check its installation"))) as typeof inst;
        } catch (e) {
          if (e instanceof GitHubError && e.code === "not_found") continue;
          throw e;
        }
        const account = typeof inst?.account?.login === "string" && /^[A-Za-z0-9-]{1,39}$/.test(inst.account.login) ? inst.account.login : null;
        // Whether the install may hand over approved work (push a branch, open a pull request):
        // installs made before Weemuu asked for write may only read, until the owner accepts more.
        const perms = inst?.permissions;
        const canWrite = perms && typeof perms === "object" ? perms.contents === "write" && perms.pull_requests === "write" : null;
        // Whether it may read CI (S8): installs made before ask the owner to accept checks and statuses.
        const canReadCi = perms && typeof perms === "object" ? !!perms.checks && !!perms.statuses : null;
        let view = await connections.updateConfig(c.id, { installationId, ...(account ? { account } : {}), ...(canWrite === null ? {} : { canWrite }), ...(canReadCi === null ? {} : { canReadCi }), manageUrl: `https://github.com/settings/installations/${installationId}` });
        tokens.delete(c.id);
        const repos = await installationRepos(await installationToken(view, "list installed repos", null));
        view = await connections.setRepos(c.id, repos.map((r) => r.fullName));
        return { connection: await connections.setStatus(view.id, "ok") };
      }
      throw new AppFlowError("github_app_installation");
    },

    /** A token for this app connection, for these repos (null: all it can read, to list them). */
    token: (c: ConnectionView, purpose: string, repos: string[] | null, permissions?: Permissions) => installationToken(c, purpose, repos, permissions),

    writeToken,

    /**
     * Opens a pull request from `head` (a branch of the same repo) into `base`, with the write
     * token. If one is already open for that branch (an earlier try that lost GitHub's answer),
     * that one is answered instead. It never merges; mergePullRequest does, for process/merge.ts only.
     */
    async openPullRequest(c: ConnectionView, pr: { repo: string; head: string; base: string; title: string; body: string; draft?: boolean }): Promise<{ url: string; number: number; existed: boolean }> {
      const p = parseRepo(pr.repo);
      if (!p) throw new GitHubError("bad_repo");
      const token = await writeToken(c, p.fullName);
      const at = `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}/pulls`;
      // GitHub answers 403 when the install may not open pull requests (made read only).
      const call = (method: "GET" | "POST", path: string, body?: unknown) =>
        api(method, path, token.reveal(), body).catch((e: unknown) => {
          throw e instanceof GitHubError && e.code === "rejected" ? new GitHubError("no_permission") : e;
        });
      const make = async (draft: boolean) => {
        try {
          const made = asPull(await call("POST", at, { title: pr.title, head: pr.head, base: pr.base, body: pr.body, maintainer_can_modify: false, ...(draft ? { draft: true } : {}) }), p.fullName);
          if (!made) throw new GitHubError("unreachable");
          return { ...made, existed: false };
        } catch (e) {
          if (!(e instanceof GitHubError && e.code === "invalid")) throw e;
          return null;
        }
      };
      const made = await make(pr.draft === true);
      if (made) return made;
      const open = await call("GET", `${at}?head=${encodeURIComponent(`${p.owner}:${pr.head}`)}&state=open`);
      const first = Array.isArray(open) ? asPull(open[0], p.fullName) : null;
      if (first) return { ...first, existed: true };
      // No pull request there, so GitHub refused the draft itself (drafts need a paid plan on a private repo): a plain one.
      const plain = pr.draft ? await make(false) : null;
      if (plain) return plain;
      throw new GitHubError("invalid");
    },

    /**
     * A pull request of the repo, read with the write token (installs that may hand over may read
     * pull requests): open or closed, merged, its head commit, and whether it is a draft.
     */
    async pullRequest(c: ConnectionView, fullName: string, number: number): Promise<PullState> {
      const p = parseRepo(fullName);
      if (!p || !Number.isSafeInteger(number) || number < 1) throw new GitHubError("bad_repo");
      const token = await writeToken(c, p.fullName);
      const r = (await api("GET", `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}/pulls/${number}`, token.reveal())) as { state?: unknown; merged?: unknown; draft?: unknown; head?: { sha?: unknown }; merge_commit_sha?: unknown } | null;
      const head = typeof r?.head?.sha === "string" && /^[0-9a-f]{40}$/.test(r.head.sha) ? r.head.sha : null;
      if (!head || (r?.state !== "open" && r?.state !== "closed")) throw new GitHubError("unreachable");
      return { state: r.state, merged: r.merged === true, draft: r.draft === true, head, mergeCommit: typeof r.merge_commit_sha === "string" && /^[0-9a-f]{40}$/.test(r.merge_commit_sha) ? r.merge_commit_sha : null };
    },

    /**
     * A commit's CI: its check runs and its commit statuses, with a token that may only read them
     * (CI_READ). An install without those permissions answers no_permission. None at all is "none".
     */
    async ci(c: ConnectionView, fullName: string, sha: string): Promise<CiState> {
      const p = parseRepo(fullName);
      if (!p || !/^[0-9a-f]{40}$/.test(sha)) throw new GitHubError("bad_repo");
      const token = await installationToken(c, `read CI of ${p.fullName}`, [p.fullName], CI_READ);
      const at = `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}/commits/${sha}`;
      // Every page of check runs and check suites (M3): a failing run on page 2 still fails. At
      // most CI_PAGES pages each; more than that reads as still running, never as passed.
      const pages = async (what: "check-runs" | "check-suites", key: "check_runs" | "check_suites"): Promise<unknown[] | null> => {
        const all: unknown[] = [];
        for (let page = 1; page <= CI_PAGES; page++) {
          const r = (await api("GET", `${at}/${what}?per_page=100&page=${page}`, token.reveal())) as Record<string, unknown> | null;
          const list = Array.isArray(r?.[key]) ? (r[key] as unknown[]) : [];
          all.push(...list);
          const total = typeof r?.total_count === "number" ? r.total_count : all.length;
          if (list.length < 100 || all.length >= total) return all;
        }
        return null;
      };
      const runs = await pages("check-runs", "check_runs");
      const suites = await pages("check-suites", "check_suites");
      const status = (await api("GET", `${at}/status?per_page=100`, token.reveal())) as { statuses?: unknown } | null;
      const ci = ciFrom(runs ?? [], Array.isArray(status?.statuses) ? status.statuses : [], suites ?? []);
      if (runs && suites) return ci;
      return { ...ci, state: ci.state === "failed" ? "failed" : "pending", pending: [...ci.pending, "more checks than Weemuu reads"], count: ci.count + 1 };
    },

    /**
     * Merges a pull request at exactly `sha`, with a merge commit: GitHub refuses it (409) if the
     * head has moved since. Nothing else: no force, no branch deleted. Answers the merge commit.
     */
    async mergePullRequest(c: ConnectionView, fullName: string, number: number, sha: string, title: string): Promise<{ mergeCommit: string }> {
      const p = parseRepo(fullName);
      if (!p || !Number.isSafeInteger(number) || number < 1 || !/^[0-9a-f]{40}$/.test(sha)) throw new GitHubError("bad_repo");
      const token = await writeToken(c, p.fullName);
      const r = (await api("PUT", `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}/pulls/${number}/merge`, token.reveal(), { sha, merge_method: "merge", commit_title: title.slice(0, 200) }).catch((e: unknown) => {
        throw e instanceof GitHubError && e.code === "rejected" ? new GitHubError("no_permission") : e;
      })) as { merged?: unknown; sha?: unknown } | null;
      if (r?.merged !== true || typeof r.sha !== "string" || !/^[0-9a-f]{40}$/.test(r.sha)) throw new GitHubError("unreachable");
      return { mergeCommit: r.sha };
    },

    /** The repos the installation can read, each saying whether it is picked. */
    async repos(c: ConnectionView): Promise<Repo[]> {
      return installationRepos(await installationToken(c, "list repos", null));
    },

    /** One repo, through the installation (for a clone's default branch). */
    async repo(c: ConnectionView, fullName: string): Promise<Repo> {
      const p = parseRepo(fullName);
      if (!p) throw new GitHubError("bad_repo");
      const token = await installationToken(c, `read ${p.fullName}`, [p.fullName]);
      const r = (await api("GET", `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}`, token.reveal())) as { full_name?: unknown; private?: unknown; default_branch?: unknown; description?: unknown; size?: unknown } | null;
      const q = parseRepo(r?.full_name);
      if (!q || typeof r?.default_branch !== "string") throw new GitHubError("unreachable");
      return { fullName: q.fullName, private: r.private === true, defaultBranch: r.default_branch, description: typeof r.description === "string" ? r.description.slice(0, 300) : "", ...sizeOf(r.size) };
    },

    /**
     * The first commit of an empty repo (no branch at all), file by file through the contents
     * API, the first of which makes its default branch: only for a repo the owner made for an OK'd
     * brief (lean/task-setup.ts seedFiles). A repo with any branch is left alone: "not_empty".
     */
    async seedEmpty(c: ConnectionView, fullName: string, files: { path: string; text: string }[], message: string): Promise<"seeded" | "not_empty"> {
      const p = parseRepo(fullName);
      // Plain paths only, and never .github/ (CI is the owner's): checked before GitHub is asked anything.
      if (!p || !files.length || files.some((f) => !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(f.path) || f.path.includes("..") || f.path.startsWith(".github"))) throw new GitHubError("bad_repo");
      const token = await writeToken(c, p.fullName);
      const at = `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}`;
      const branches = await api("GET", `${at}/branches?per_page=1`, token.reveal());
      if (!Array.isArray(branches) || branches.length) return "not_empty";
      for (const f of files) {
        await api("PUT", `${at}/contents/${f.path.split("/").map(encodeURIComponent).join("/")}`, token.reveal(), { message, content: Buffer.from(f.text, "utf8").toString("base64") });
      }
      return "seeded";
    },

    /** Whether the repo has a branch (a first commit): an empty one has none, so nothing can be cloned from it. */
    async hasBranch(c: ConnectionView, fullName: string): Promise<boolean> {
      const p = parseRepo(fullName);
      if (!p) throw new GitHubError("bad_repo");
      const token = await installationToken(c, `read ${p.fullName}`, [p.fullName]);
      const b = await api("GET", `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}/branches?per_page=1`, token.reveal());
      return Array.isArray(b) && b.length > 0;
    },

    /** Forgets this connection's token (Remove). */
    forget: (id: string) => void tokens.delete(id),
  };
}

export type GitHubApp = ReturnType<typeof createGitHubApp>;

export type PullState = { state: "open" | "closed"; merged: boolean; draft: boolean; head: string; mergeCommit: string | null };
/** A commit's CI in one word, with the names of the checks that failed or still run. */
export type CiState = { state: "none" | "passed" | "failed" | "pending"; failing: string[]; pending: string[]; count: number };

const PASSED = new Set(["success", "neutral", "skipped"]);
/** Pages of 100 check runs (and of check suites) Weemuu reads per commit. */
const CI_PAGES = 10;
/**
 * How long a check suite may sit queued with no check runs before Weemuu takes it for an app
 * that runs nothing on this commit (WEEM-1: GitHub makes a suite for every installed app, such
 * as AWS Amplify or Claude, and those stay queued forever).
 */
export const EMPTY_SUITE_GRACE_MS = 5 * 60_000;
/**
 * Check runs, commit statuses and check suites as GitHub lists them, in one word: any failing,
 * else any running, else passed; none is none. A suite that hasn't completed is still running
 * (a workflow queued before its first run shows up); a completed one that didn't pass fails.
 * A suite still queued with no runs past EMPTY_SUITE_GRACE_MS doesn't count at all.
 */
export function ciFrom(runs: unknown[], statuses: unknown[], suites: unknown[] = [], now = Date.now()): CiState {
  const failing: string[] = [];
  const pending: string[] = [];
  let count = 0;
  const name = (x: unknown, k: string) => (typeof x === "string" && x ? x.slice(0, 100) : k);
  for (const r of runs as { name?: unknown; status?: unknown; conclusion?: unknown }[]) {
    if (!r || typeof r !== "object") continue;
    count++;
    if (r.status !== "completed") pending.push(name(r.name, "a check"));
    else if (!PASSED.has(String(r.conclusion))) failing.push(name(r.name, "a check"));
  }
  // Commit statuses: the latest per context (GitHub lists newest first).
  const seen = new Set<string>();
  for (const s of statuses as { context?: unknown; state?: unknown }[]) {
    if (!s || typeof s !== "object") continue;
    const ctx = name(s.context, "a status");
    if (seen.has(ctx)) continue;
    seen.add(ctx);
    count++;
    if (s.state === "pending") pending.push(ctx);
    else if (s.state !== "success") failing.push(ctx);
  }
  for (const x of suites as { status?: unknown; conclusion?: unknown; latest_check_runs_count?: unknown; created_at?: unknown; app?: { name?: unknown } }[]) {
    if (!x || typeof x !== "object") continue;
    const born = typeof x.created_at === "string" ? Date.parse(x.created_at) : NaN;
    if (x.status === "queued" && x.latest_check_runs_count === 0 && Number.isFinite(born) && now - born > EMPTY_SUITE_GRACE_MS) continue;
    count++;
    const n = `${name(x.app?.name, "a check suite")} (suite)`;
    if (x.status !== "completed") pending.push(n);
    else if (!PASSED.has(String(x.conclusion)) && x.conclusion !== "stale") failing.push(n);
  }
  return { state: count === 0 ? "none" : failing.length ? "failed" : pending.length ? "pending" : "passed", failing, pending, count };
}
