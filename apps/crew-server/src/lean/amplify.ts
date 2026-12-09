// AWS Amplify Hosting, followed by Weemuu (the owner chose "Follow + ask", 9 Dec). The owner hosts
// web apps on Amplify, connected to GitHub in the AWS console, so a merge into main (Ship) starts
// an Amplify build by itself. Weemuu holds an AWS key (Connections, provider amplify: Weemuu's own,
// never a Weemuu's) and READS by itself; it CHANGES Amplify only on the owner's answer:
//   hosting   the project page's Hosting line per repo (migration 148 repo.amplify): the linked app,
//             its branch and addresses, each custom domain's status and DNS records; or the app whose
//             repository is this repo, proposed ("Connect to Amplify"); or no key yet.
//   link      the owner connects a repo to its app (only an app whose repository is that repo).
//   begin     after a task's merge (ship.ts afterMerge): a merged repo with a link is followed
//             (task.amplify); the task waits at Ship, its live check after the build.
//   follow    each minute: the Amplify job whose commit is the merge commit. Running: Work says so.
//             SUCCEED: the live check goes on (gate.ts liveCheck). FAILED: one question card with the
//             failed step's log tail: Send back (the task to build with the log), Build again
//             (startJob RELEASE), Leave it for now. No build in 30 minutes: the same card, Build again.
//   domain    the live check's For you card, when the site's domain isn't on the app yet: the owner's
//             "Add app.earnest.io to Amplify" adds it (createDomainAssociation), then the card shows
//             Amplify's DNS records and status, read each minute, and closes itself once the domain
//             is AVAILABLE and the site opens.
// The two changes (startJob, createDomainAssociation) run only from an answer the owner gave on a
// card: items.ts refuses the lead on these cards, and no timer calls them. A safety rule.
import type pg from "pg";
import { AMPLIFY_REASONS, AmplifyError, branchUrl, splitHost, type Amplify, type AmplifyApp, type AmplifyCall, type DnsRecord, type DomainAssociation, type JobSummary } from "../connections/amplify.ts";
import type { ConnectionView } from "../connections/store.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import type { LeanConnections } from "./connections.ts";
import { ownerFor } from "./gate.ts";
import type { ItemView, LeanItems } from "./items.ts";
import type { LeanWork, TaskView } from "./work.ts";

/** A repo's link to its Amplify app (148 repo.amplify). */
export interface AmplifyLink {
  connectionId: string;
  appId: string;
  appName: string;
  branch: string;
  defaultDomain: string;
}

export type FollowStatus = "waiting" | "running" | "succeed" | "failed" | "missing";

/** The build Weemuu follows after a merge (148 task.amplify). */
export interface AmplifyFollow {
  connectionId: string;
  appId: string;
  appName: string;
  branch: string;
  repo: string;
  /** The merge commit on the linked branch (null when GitHub gave none: the first build after the merge). */
  commit: string | null;
  mergedAt: string;
  jobId: string | null;
  status: FollowStatus;
  /** Where it goes live: the task's site, else the app's custom domain for the branch, else Amplify's own address. */
  site: { url: string; host: string };
  failedStep?: string | null;
  logTail?: string | null;
  at: string;
  checkedAt?: string | null;
}

/** What Work and the task page see of it: never the log. */
export type AmplifyFollowView = Pick<AmplifyFollow, "status" | "jobId" | "appName" | "branch" | "site">;

/** A domain on the live check's For you card (payload.amplifyDomain). */
export interface DomainCard {
  connectionId: string;
  appId: string;
  appName: string;
  branch: string;
  /** The root domain (earnest.io) and the prefix (app). */
  domain: string;
  prefix: string;
  host: string;
  /** The option that adds it ("Add app.earnest.io to Amplify"); null once it is on the app. */
  add: string | null;
  status: string | null;
  records: DnsRecord[];
  checkedAt: string | null;
  error?: string | null;
}

export type HostingErrorCode = "not_found" | "no_key" | "not_this_repo" | "bad_input" | "aws";

export class HostingError extends Error {
  readonly code: HostingErrorCode;
  constructor(code: HostingErrorCode, message?: string) {
    super(message ?? code);
    this.name = "HostingError";
    this.code = code;
  }
}

/** How long a merge may wait for its Amplify build to show before the owner hears of it. */
export const NO_BUILD_MS = 30 * 60_000;
const RUNNING = new Set(["PENDING", "PROVISIONING", "RUNNING", "CANCELLING"]);
/** How long the key, once opened, and AWS's lists are kept in memory. */
const KEY_MS = 15 * 60_000;
const LIST_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A Hosting line's domain: its host, Amplify's status in words, and the records still to add. */
export interface HostingDomain {
  host: string;
  status: string;
  words: string;
  available: boolean;
  records: DnsRecord[];
}

/** The project page's Hosting line for one repo. */
export interface HostingRepo {
  repoId: string;
  fullName: string;
  link: (AmplifyLink & { url: string; domains: HostingDomain[] }) | null;
  /** The app whose repository is this repo, when none is linked: "Connect to Amplify". */
  match: { appId: string; appName: string; branch: string; url: string } | null;
}

/** Amplify's domain status in the owner's words. */
export function domainWords(status: string | null): string {
  switch (status) {
    case "AVAILABLE":
      return "Available";
    case null:
      return "Not on Amplify yet";
    case "PENDING_VERIFICATION":
    case "AWAITING_APP_CNAME":
      return "Waiting for DNS";
    case "PENDING_DEPLOYMENT":
    case "IN_PROGRESS":
    case "CREATING":
    case "REQUESTING_CERTIFICATE":
    case "UPDATING":
    case "IMPORTING_CUSTOM_CERTIFICATE":
      return "Setting up";
    case "FAILED":
      return "Failed";
    default:
      return status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, " ");
  }
}

/** The records Amplify gives for one host: the certificate's check, then the host's own. */
export function recordsFor(a: DomainAssociation, prefix: string): DnsRecord[] {
  const sub = a.subDomains.find((s) => s.prefix === prefix);
  return [a.certificateRecord, sub?.record ?? null].filter((r): r is DnsRecord => !!r);
}

/** Work's words for a build being followed (ship-state.ts). */
export function followWords(f: AmplifyFollowView): string {
  if (f.status === "waiting") return `Merged; waiting for Amplify to start the build of ${f.appName}`;
  if (f.status === "running") return `Deploying on Amplify (build ${f.jobId ?? "?"} running)`;
  if (f.status === "failed") return `Amplify couldn't build it (build ${f.jobId ?? "?"})`;
  if (f.status === "missing") return "Amplify started no build of the merge";
  return `Amplify built it (build ${f.jobId ?? "?"}); checking it live at ${f.site.url}`;
}

/** The task's follow, read from the row; null when it doesn't fit. */
export function followOf(v: unknown): AmplifyFollow | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<AmplifyFollow>;
  if (typeof o.appId !== "string" || typeof o.branch !== "string" || typeof o.status !== "string" || !o.site || typeof o.site.url !== "string") return null;
  return o as AmplifyFollow;
}

const linkOf = (v: unknown): AmplifyLink | null => {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<AmplifyLink>;
  return typeof o.appId === "string" && typeof o.branch === "string" && typeof o.connectionId === "string" && typeof o.defaultDomain === "string" ? { connectionId: o.connectionId, appId: o.appId, appName: typeof o.appName === "string" ? o.appName : o.appId, branch: o.branch, defaultDomain: o.defaultDomain } : null;
};

export function domainCardOf(v: unknown): DomainCard | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<DomainCard>;
  if (typeof o.connectionId !== "string" || typeof o.appId !== "string" || typeof o.branch !== "string" || typeof o.domain !== "string" || typeof o.prefix !== "string" || typeof o.host !== "string") return null;
  return { connectionId: o.connectionId, appId: o.appId, appName: typeof o.appName === "string" ? o.appName : o.appId, branch: o.branch, domain: o.domain, prefix: o.prefix, host: o.host, add: typeof o.add === "string" ? o.add : null, status: typeof o.status === "string" ? o.status : null, records: Array.isArray(o.records) ? o.records : [], checkedAt: typeof o.checkedAt === "string" ? o.checkedAt : null, error: typeof o.error === "string" ? o.error : null };
}

export interface AmplifyHostingDeps {
  pool: pg.Pool;
  schema: string;
  connections: Pick<LeanConnections, "list" | "get" | "forOwner">;
  amplify: Pick<Amplify, "listApps" | "getApp" | "listBranches" | "listJobs" | "getJob" | "listDomainAssociations" | "getDomainAssociation" | "startJob" | "createDomainAssociation" | "logTail">;
  items: Pick<LeanItems, "raise" | "coverOpen" | "openWith" | "lastCard">;
  work: Pick<LeanWork, "get" | "setState" | "setStep" | "due">;
  /** The live check, once the build is in (gate.ts liveCheck). */
  liveCheck: (t: TaskView) => Promise<boolean>;
  /** Whether the site opens (owner-checks.ts siteUp). */
  siteUp: (url: string) => Promise<{ ok: true } | { ok: false; why: string }>;
  now?: () => number;
  log?: (line: string) => void;
}

export function createAmplifyHosting(d: AmplifyHostingDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const log = d.log ?? (() => undefined);
  const iso = () => new Date(now()).toISOString();

  const entry = (action: string, targetType: string, targetId: string, summary: string, details: Record<string, unknown>, by: "owner" | "system" = "owner"): NewEntry => ({
    at: iso(),
    actorType: by,
    actorId: null,
    agentId: null,
    runId: null,
    taskId: null,
    action,
    targetType,
    targetId,
    summary: summary.slice(0, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });
  const audit = async (e: NewEntry) => {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      await appendInTransaction(c, [e]);
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      c.release();
    }
  };

  // ---- the key: Weemuu's own, opened by the owner's connection and kept a while in memory ----
  const opened = new Map<string, { call: AmplifyCall; at: number; updatedAt: string }>();
  const lists = new Map<string, { at: number; value: unknown }>();

  /** The AWS Amplify connection (the first one); null when there is none. */
  async function connection(id?: string): Promise<ConnectionView | null> {
    if (id) return d.connections.get(id).then((c) => (c.provider === "amplify" ? c : null)).catch(() => null);
    return ((await d.connections.list()) as ConnectionView[]).find((c) => c.kind === "api_key" && c.provider === "amplify") ?? null;
  }

  async function callFor(c: ConnectionView, purpose: string): Promise<AmplifyCall> {
    const kept = opened.get(c.id);
    if (kept && kept.updatedAt === c.updatedAt && now() - kept.at < KEY_MS) return kept.call;
    const region = typeof c.config.region === "string" ? c.config.region : "";
    const { secret } = await d.connections.forOwner(c.id, purpose);
    const call = { key: secret, region };
    opened.set(c.id, { call, at: now(), updatedAt: c.updatedAt });
    return call;
  }

  async function cached<T>(key: string, f: () => Promise<T>): Promise<T> {
    const k = lists.get(key);
    if (k && now() - k.at < LIST_MS) return k.value as T;
    const value = await f();
    lists.set(key, { at: now(), value });
    return value;
  }

  // ---- the project page --------------------------------------------------------------------

  async function domainsOf(c: ConnectionView, link: AmplifyLink): Promise<HostingDomain[]> {
    const call = await callFor(c, "read Amplify");
    const all = await cached(`domains:${c.id}:${link.appId}`, () => d.amplify.listDomainAssociations(call, link.appId));
    return all.flatMap((a) =>
      a.subDomains
        .filter((sd) => sd.branchName === link.branch)
        .map((sd) => {
          const available = a.domainStatus === "AVAILABLE";
          return { host: sd.prefix ? `${sd.prefix}.${a.domainName}` : a.domainName, status: a.domainStatus, words: domainWords(a.domainStatus), available, records: available ? [] : recordsFor(a, sd.prefix) };
        }),
    );
  }

  /** The Hosting line of each of a project's repos; `error`: AWS couldn't be asked just now, in words. */
  async function hosting(projectId: string): Promise<{ key: { id: string; status: string } | null; error: string | null; repos: HostingRepo[] }> {
    const rows = (await d.pool.query<{ id: string; full_name: string; amplify: unknown }>(`SELECT id, full_name, amplify FROM ${s}.repo WHERE project_id = $1 ORDER BY position`, [projectId])).rows;
    const c = await connection();
    const out: HostingRepo[] = rows.map((r) => {
      const link = linkOf(r.amplify);
      return { repoId: r.id, fullName: r.full_name, link: link ? { ...link, url: branchUrl(link.defaultDomain, link.branch), domains: [] } : null, match: null };
    });
    if (!c) return { key: null, error: null, repos: out };
    let error: string | null = null;
    try {
      const call = await callFor(c, "read Amplify");
      const apps = rows.some((r) => !linkOf(r.amplify)) ? await cached(`apps:${c.id}`, () => d.amplify.listApps(call)) : [];
      for (const r of out) {
        if (r.link) r.link.domains = await domainsOf(c, r.link);
        else {
          const app = apps.find((a) => a.repo === r.fullName.toLowerCase());
          if (app) {
            const branch = app.productionBranch ?? "main";
            r.match = { appId: app.appId, appName: app.name, branch, url: branchUrl(app.defaultDomain, branch) };
          }
        }
      }
    } catch (e) {
      if (!(e instanceof AmplifyError)) throw e;
      error = AMPLIFY_REASONS[e.code];
    }
    return { key: { id: c.id, status: c.status }, error, repos: out };
  }

  /** The owner links a repo to its app: only an app whose repository is that repo, on one of its branches. */
  async function link(repoId: string, raw: Record<string, unknown>): Promise<AmplifyLink> {
    if (!UUID.test(repoId)) throw new HostingError("not_found");
    const r = (await d.pool.query<{ id: string; full_name: string; default_branch: string | null }>(`SELECT id, full_name, default_branch FROM ${s}.repo WHERE id = $1`, [repoId])).rows[0];
    if (!r) throw new HostingError("not_found");
    const appId = typeof raw.appId === "string" && /^[a-z0-9]{1,20}$/i.test(raw.appId) ? raw.appId : null;
    if (!appId) throw new HostingError("bad_input", "appId");
    const c = await connection();
    if (!c) throw new HostingError("no_key");
    let app: AmplifyApp;
    let branches: string[];
    try {
      const call = await callFor(c, "read Amplify");
      app = await d.amplify.getApp(call, appId);
      branches = (await d.amplify.listBranches(call, appId)).map((b) => b.branchName);
    } catch (e) {
      if (e instanceof AmplifyError) throw new HostingError(e.code === "not_found" ? "not_found" : "aws", AMPLIFY_REASONS[e.code]);
      throw e;
    }
    if (app.repo !== r.full_name.toLowerCase()) throw new HostingError("not_this_repo", `${app.name} builds ${app.repo ?? "another repository"}, not ${r.full_name}.`);
    const want = typeof raw.branch === "string" && raw.branch ? raw.branch : (app.productionBranch ?? r.default_branch ?? "main");
    if (!branches.includes(want)) throw new HostingError("bad_input", `${app.name} has no branch ${want} on Amplify.`);
    const l: AmplifyLink = { connectionId: c.id, appId: app.appId, appName: app.name, branch: want, defaultDomain: app.defaultDomain };
    const conn = await d.pool.connect();
    try {
      await conn.query("BEGIN");
      await conn.query(`UPDATE ${s}.repo SET amplify = $2 WHERE id = $1`, [r.id, JSON.stringify(l)]);
      await appendInTransaction(conn, [entry("repo.amplify", "repo", r.id, `The owner connected ${r.full_name} to Amplify (${app.name}, ${want})`, { repoId: r.id, fullName: r.full_name, appId: app.appId, branch: want })]);
      await conn.query("COMMIT");
    } catch (e) {
      await conn.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      conn.release();
    }
    return l;
  }

  async function unlink(repoId: string): Promise<void> {
    if (!UUID.test(repoId)) throw new HostingError("not_found");
    const r = (await d.pool.query<{ id: string; full_name: string }>(`UPDATE ${s}.repo SET amplify = NULL WHERE id = $1 RETURNING id, full_name`, [repoId])).rows[0];
    if (!r) throw new HostingError("not_found");
    await audit(entry("repo.amplify", "repo", r.id, `The owner took ${r.full_name} off Amplify`, { repoId: r.id, fullName: r.full_name, appId: null }));
  }

  // ---- after the merge: the build ------------------------------------------------------------

  async function team(): Promise<{ id: string; role: string; name: string }[]> {
    return (await d.pool.query<{ id: string; role: string; name: string }>(`SELECT id, role, name FROM ${s}.agent WHERE stage = 'live' AND paused_at IS NULL ORDER BY created_at, id`)).rows;
  }

  const setFollow = (taskId: string, f: AmplifyFollow | null) => d.pool.query(`UPDATE ${s}.task SET amplify = $2 WHERE id = $1`, [taskId, f ? JSON.stringify(f) : null]);
  const followRow = async (taskId: string) => followOf((await d.pool.query<{ amplify: unknown }>(`SELECT amplify FROM ${s}.task WHERE id = $1`, [taskId])).rows[0]?.amplify);

  /**
   * After a task's merge (ship.ts afterMerge, before the live check): a merged repo linked to an
   * Amplify app is followed, and the task waits at Ship for its build. True when it took the task over.
   */
  async function begin(t: TaskView): Promise<boolean> {
    if (t.parent || t.trial) return false;
    const rows = (
      await d.pool.query<{ repo: string; merge_commit: string | null; merged_at: Date; amplify: unknown; latest: boolean }>(
        `SELECT DISTINCT ON (lower(h.repo)) h.repo, h.merge_commit, h.merged_at, r.amplify, h.id = $2 AS latest
           FROM ${s}.hand_in h JOIN ${s}.repo r ON lower(r.full_name) = lower(h.repo)
          WHERE h.task_id = $1 AND h.merged_at IS NOT NULL AND r.amplify IS NOT NULL
          ORDER BY lower(h.repo), h.merged_at DESC`,
        [t.id, t.handIn?.id ?? null],
      )
    ).rows;
    // The task's own repo first (the one its site is built from), else the first merged.
    const row = rows.find((r) => r.latest) ?? rows[0];
    const l = row ? linkOf(row.amplify) : null;
    if (!row || !l) return false;
    const c = await connection(l.connectionId);
    if (!c) return false;
    let site = t.setup?.site ?? null;
    if (!site) {
      // No site in the brief: the app's custom domain for the branch, else Amplify's own address.
      const custom = await domainsOf(c, l).catch(() => [] as HostingDomain[]);
      site = { url: custom[0] ? `https://${custom[0].host}/` : `${branchUrl(l.defaultDomain, l.branch)}/`, host: "AWS Amplify" };
    }
    const f: AmplifyFollow = { connectionId: l.connectionId, appId: l.appId, appName: l.appName, branch: l.branch, repo: row.repo, commit: row.merge_commit, mergedAt: row.merged_at.toISOString(), jobId: null, status: "waiting", site, at: iso(), checkedAt: null };
    await setFollow(t.id, f);
    const who = ownerFor("verify", await team(), null) ?? ownerFor("ship", await team(), null);
    if (t.state === "review") await d.work.setState(t.ref, "doing", { actorType: "system" }, { from: ["review"] });
    await d.work.setStep(t.ref, "ship", { actorType: "system" }, { agentId: who, note: `Merged. Amplify builds ${l.appName} (${l.branch}) now; it is checked live at ${site.url} once the build is in.`, due: false });
    log(`amplify: following ${t.ref}'s merge of ${row.repo} on ${l.appName} (${l.branch})`);
    return true;
  }

  /** The job of the merge: by its id once known, else by the merge commit, else the first started after the merge. */
  function jobFor(jobs: JobSummary[], f: AmplifyFollow): JobSummary | null {
    if (f.jobId) return jobs.find((j) => j.jobId === f.jobId) ?? null;
    if (f.commit) {
      const c = f.commit.toLowerCase();
      return jobs.find((j) => j.commitId && j.commitId !== "HEAD" && (c.startsWith(j.commitId) || j.commitId.startsWith(c))) ?? null;
    }
    const after = jobs.filter((j) => j.startTime && j.startTime >= f.mergedAt);
    return after.at(-1) ?? null;
  }

  /** The tasks whose build Weemuu follows, or whose build failed and waits for the owner. */
  async function following(): Promise<string[]> {
    return (await d.pool.query<{ ref: string }>(`SELECT ref FROM ${s}.task WHERE amplify IS NOT NULL AND state = 'doing' AND step = 'ship' ORDER BY ref`)).rows.map((r) => r.ref);
  }

  /** Each minute: where each followed build is. Answers what it did, per task. */
  async function follow(): Promise<{ ref: string; did: string }[]> {
    const did: { ref: string; did: string }[] = [];
    for (const ref of await following()) {
      try {
        const t = await d.work.get(ref);
        const f = await followRow(t.id);
        if (!f || (f.status !== "waiting" && f.status !== "running")) continue;
        const c = await connection(f.connectionId);
        if (!c) continue;
        const call = await callFor(c, "follow an Amplify build");
        const job = jobFor(await d.amplify.listJobs(call, f.appId, f.branch), f);
        if (!job) {
          if (now() - Date.parse(f.at) < NO_BUILD_MS) continue;
          const next: AmplifyFollow = { ...f, status: "missing", checkedAt: iso() };
          await setFollow(t.id, next);
          await failedCard(t, next);
          did.push({ ref, did: "no build" });
          continue;
        }
        if (RUNNING.has(job.status)) {
          if (f.status !== "running" || f.jobId !== job.jobId) {
            await setFollow(t.id, { ...f, status: "running", jobId: job.jobId, checkedAt: iso() });
            did.push({ ref, did: `build ${job.jobId} running` });
          }
          continue;
        }
        if (job.status === "SUCCEED") {
          await setFollow(t.id, { ...f, status: "succeed", jobId: job.jobId, checkedAt: iso() });
          await d.liveCheck(await d.work.get(ref));
          did.push({ ref, did: `build ${job.jobId} in` });
          continue;
        }
        // FAILED or CANCELLED: the failed step and the last lines of its log.
        const steps = await d.amplify.getJob(call, f.appId, f.branch, job.jobId).then((j) => j.steps).catch(() => []);
        const bad = steps.find((x) => x.status === "FAILED") ?? steps.at(-1) ?? null;
        const tail = bad?.logUrl ? await d.amplify.logTail(bad.logUrl, 60) : null;
        const next: AmplifyFollow = { ...f, status: "failed", jobId: job.jobId, failedStep: bad?.stepName ?? null, logTail: tail ?? bad?.statusReason ?? null, checkedAt: iso() };
        await setFollow(t.id, next);
        await failedCard(t, next);
        did.push({ ref, did: `build ${job.jobId} failed` });
      } catch (e) {
        log(`amplify: following ${ref}: ${e instanceof AmplifyError ? AMPLIFY_REASONS[e.code] : (e as Error).message}`);
      }
    }
    return did;
  }

  /** The one card for a failed build (or none started): Send back, Build again, Leave it for now. */
  async function failedCard(t: TaskView, f: AmplifyFollow): Promise<ItemView | null> {
    if (await d.items.openWith(t.ref, "amplifyBuild")) return null;
    const all = await team();
    const builderId = ownerFor("build", all, null);
    const builder = all.find((a) => a.id === builderId);
    const holder = builder?.name ?? "the team";
    const missing = f.status === "missing";
    return d.items.raise({
      kind: "question",
      title: (missing ? `Amplify didn't build ${t.ref}` : `Amplify couldn't build ${t.ref}`).slice(0, 300),
      why: missing
        ? `${t.ref} was merged into ${f.branch}, but Amplify started no build of ${f.appName} for it in ${NO_BUILD_MS / 60_000} minutes. Is auto-build on for the ${f.branch} branch? Build again starts one now.`
        : `Build ${f.jobId ?? "?"} of ${f.appName} (${f.branch}) failed${f.failedStep ? ` at ${f.failedStep}` : ""}. Send it back and ${holder} fixes it with the log below, then it ships again. Or build again, if it was a hiccup on Amplify's side.`,
      agentId: null,
      runId: null,
      chatId: t.chatId,
      projectId: t.project?.id ?? null,
      taskRef: t.ref,
      payload: {
        options: missing ? ["Build again", "Leave it for now"] : [`Send back to ${holder}`, "Build again", "Leave it for now"],
        recommended: 0,
        amplifyBuild: { appId: f.appId, appName: f.appName, branch: f.branch, jobId: f.jobId, step: f.failedStep ?? null },
        ...(f.logTail ? { logTail: f.logTail } : {}),
      },
    });
  }

  /** The owner's answer on a build card (wire/lean.ts resume). True when it was one. */
  async function onBuildAnswer(item: ItemView): Promise<boolean> {
    if (item.kind !== "question" || !item.payload.amplifyBuild || !item.taskRef) return false;
    // Only the owner's answer changes AWS (items.ts refuses the lead here; this checks again).
    if (item.answeredBy !== "owner") return true;
    const choice = typeof item.answer?.choice === "string" ? item.answer.choice : "";
    const t = await d.work.get(item.taskRef);
    const f = await followRow(t.id);
    if (!f || t.state !== "doing" || t.step !== "ship" || (f.status !== "failed" && f.status !== "missing")) return true;
    if (choice === "Build again") {
      const c = await connection(f.connectionId);
      if (!c) return true;
      try {
        const job = await d.amplify.startJob(await callFor(c, "build again on Amplify"), f.appId, f.branch);
        await setFollow(t.id, { ...f, status: "running", jobId: job.jobId, failedStep: null, logTail: null, at: iso(), checkedAt: iso() });
        await audit(entry("amplify.build_started", "task", t.id, `The owner built ${f.appName} (${f.branch}) again on Amplify for ${t.ref}: build ${job.jobId}`, { taskRef: t.ref, appId: f.appId, branch: f.branch, jobId: job.jobId, itemId: item.id }));
      } catch (e) {
        if (!(e instanceof AmplifyError)) throw e;
        await setFollow(t.id, { ...f, at: iso() });
        await d.items.raise({ kind: "question", title: `Amplify didn't start a build of ${t.ref}`, why: AMPLIFY_REASONS[e.code], agentId: null, runId: null, chatId: t.chatId, projectId: t.project?.id ?? null, taskRef: t.ref, payload: { ...item.payload } });
      }
      return true;
    }
    if (choice.startsWith("Send back")) {
      const builder = ownerFor("build", await team(), null);
      await setFollow(t.id, null);
      await d.work.setStep(t.ref, "build", { actorType: "owner" }, { agentId: builder, note: `Sent back: Amplify couldn't build it (build ${f.jobId ?? "?"}${f.failedStep ? `, ${f.failedStep}` : ""}).`, due: false });
      // The log goes on as what is passed on (gate.ts passedOn: the last note), then the turn.
      const words = [`Amplify couldn't build ${t.ref}: build ${f.jobId ?? "?"} of ${f.appName} (${f.branch})${f.failedStep ? ` failed at ${f.failedStep}` : " failed"}.`, f.logTail ? `The last lines of its log:\n\`\`\`\n${f.logTail}\n\`\`\`` : "Its log couldn't be read.", "Fix it in your folder so it builds the way amplify.yml says (run that build yourself), commit, and hand it on to verify. It ships again after the owner's Ship yes."].join("\n\n");
      if (t.chatId) await d.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'note', $2)`, [t.chatId, words.slice(0, 20000)]);
      await d.work.due(t.ref, true);
      return true;
    }
    return true;
  }

  // ---- the domain on the live check's card ------------------------------------------------------

  /**
   * The live check's For you card, for a task followed on Amplify whose site's domain isn't
   * answering: its domain part (payload.amplifyDomain) and the owner's steps. Null when the site
   * isn't a custom domain of a followed app.
   */
  async function domainPart(t: TaskView, site: { url: string }): Promise<{ card: DomainCard; steps: string[] } | null> {
    const f = await followRow(t.id);
    if (!f) return null;
    const host = new URL(site.url).hostname.toLowerCase();
    const split = splitHost(host);
    if (!split || host.endsWith(".amplifyapp.com")) return null;
    const c = await connection(f.connectionId);
    if (!c) return null;
    const call = await callFor(c, "read Amplify");
    const assoc = (await d.amplify.listDomainAssociations(call, f.appId)).find((a) => a.domainName === split.root) ?? null;
    const base = { connectionId: f.connectionId, appId: f.appId, appName: f.appName, branch: f.branch, domain: split.root, prefix: split.prefix, host, checkedAt: iso() };
    if (!assoc) {
      const add = `Add ${host} to Amplify`;
      return {
        card: { ...base, add, status: null, records: [] },
        steps: [`Press "${add}": Weemuu adds ${host} to ${f.appName} for the ${f.branch} branch, and shows the DNS records Amplify gives.`, `Add those records at your domain's DNS provider (where ${split.root} is managed).`, `Weemuu checks every minute, and this card closes itself once ${host} opens.`],
      };
    }
    if (!assoc.subDomains.some((x) => x.prefix === split.prefix))
      return { card: { ...base, add: null, status: assoc.domainStatus, records: [] }, steps: [`${split.root} is on ${f.appName} already, without ${host}. In the Amplify console, open ${f.appName} → Hosting → Custom domains → ${split.root} → Manage subdomains, and add ${split.prefix || "the root"} for ${f.branch}.`, `Add the DNS record it gives you at your domain's DNS provider.`, `Wait until ${site.url} opens, then press Done.`] };
    return { card: { ...base, add: null, status: assoc.domainStatus, records: recordsFor(assoc, split.prefix) }, steps: dnsSteps(host, split.root) };
  }

  const dnsSteps = (host: string, root: string) => [`Add these records at your domain's DNS provider (where ${root} is managed). Names are as Amplify gives them; some providers want them without ".${root}".`, `Weemuu reads Amplify's status every minute. This card closes itself once ${host} is Available and opens.`];

  /** The owner's "Add … to Amplify" on the live check's card: the domain added, and the card with its DNS records. */
  async function addDomain(item: ItemView): Promise<ItemView | null> {
    const a = domainCardOf(item.payload.amplifyDomain);
    if (!a || !a.add || item.answer?.choice !== a.add || !item.taskRef || (item.answeredBy !== "owner")) return null;
    const t = await d.work.get(item.taskRef);
    const c = await connection(a.connectionId);
    const url = typeof (item.payload.check as { url?: unknown } | undefined)?.url === "string" ? (item.payload.check as { url: string }).url : `https://${a.host}/`;
    const again = (card: DomainCard, steps: unknown, why: string) =>
      d.items.raise({ kind: "for_you", title: item.title, why, agentId: null, chatId: t.chatId, projectId: t.project?.id ?? null, taskRef: t.ref, payload: { ...item.payload, steps, amplifyDomain: card } });
    if (!c) return again({ ...a, error: "The AWS Amplify connection is gone. Add it again in Connections." }, item.payload.steps, item.why);
    try {
      const assoc = await d.amplify.createDomainAssociation(await callFor(c, "add a domain on Amplify"), a.appId, { domainName: a.domain, prefix: a.prefix, branchName: a.branch });
      await audit(entry("amplify.domain_added", "task", t.id, `The owner added ${a.host} to ${a.appName} (${a.branch}) on Amplify, for ${t.ref}`, { taskRef: t.ref, appId: a.appId, domain: a.domain, prefix: a.prefix, branch: a.branch, itemId: item.id }));
      lists.delete(`domains:${c.id}:${a.appId}`);
      return d.items.raise({
        kind: "for_you",
        title: `For you: add the DNS records for ${a.host}, so ${t.ref} can go live`,
        why: `${a.host} is on ${a.appName} now. Amplify waits for these records at your DNS provider; then it makes the certificate and serves ${t.ref} there.`,
        agentId: null,
        chatId: t.chatId,
        projectId: t.project?.id ?? null,
        taskRef: t.ref,
        payload: { steps: dnsSteps(a.host, a.domain), check: { kind: "site_up", url }, live: true, options: ["Done", "I can't"], amplifyDomain: { ...a, add: null, status: assoc.domainStatus, records: recordsFor(assoc, a.prefix), checkedAt: iso(), error: null } },
      });
    } catch (e) {
      if (!(e instanceof AmplifyError)) throw e;
      return again({ ...a, error: AMPLIFY_REASONS[e.code] }, item.payload.steps, `AWS didn't add ${a.host}: ${AMPLIFY_REASONS[e.code]}`);
    }
  }

  /**
   * Each minute: every open domain card reads Amplify's status again (and a domain added in the
   * console meanwhile drops its Add); one that is AVAILABLE and opens closes itself, and the live check goes on.
   */
  async function refreshDomains(): Promise<{ ref: string; did: string }[]> {
    const did: { ref: string; did: string }[] = [];
    const open = (await d.pool.query<{ id: string; task_ref: string; payload: Record<string, unknown> }>(`SELECT id, task_ref, payload FROM ${s}.item WHERE kind = 'for_you' AND state IN ('open', 'undone') AND payload ? 'amplifyDomain' AND task_ref IS NOT NULL ORDER BY created_at`)).rows;
    for (const it of open) {
      try {
        const a = domainCardOf(it.payload.amplifyDomain);
        if (!a) continue;
        const c = await connection(a.connectionId);
        if (!c) continue;
        const assoc = await d.amplify.getDomainAssociation(await callFor(c, "read Amplify"), a.appId, a.domain).catch((e: unknown) => {
          if (e instanceof AmplifyError && e.code === "not_found") return null;
          throw e;
        });
        if (!assoc || !assoc.subDomains.some((x) => x.prefix === a.prefix)) continue;
        const next: DomainCard = { ...a, add: null, status: assoc.domainStatus, records: recordsFor(assoc, a.prefix), checkedAt: iso(), error: null };
        await d.pool.query(`UPDATE ${s}.item SET payload = payload || jsonb_build_object('amplifyDomain', $2::jsonb, 'steps', $3::jsonb) WHERE id = $1 AND state IN ('open', 'undone')`, [it.id, JSON.stringify(next), JSON.stringify(dnsSteps(a.host, a.domain))]);
        if (assoc.domainStatus !== "AVAILABLE") continue;
        const url = typeof (it.payload.check as { url?: unknown } | undefined)?.url === "string" ? (it.payload.check as { url: string }).url : `https://${a.host}/`;
        const up = await d.siteUp(url).catch(() => ({ ok: false as const, why: "no answer" }));
        if (!up.ok) continue;
        await d.items.coverOpen(it.task_ref, "amplifyDomain", `${a.host} is Available on Amplify and opens`);
        did.push({ ref: it.task_ref, did: `${a.host} is live` });
        const t = await d.work.get(it.task_ref);
        if (t.state === "doing" && t.step === "ship") await d.liveCheck(t);
      } catch (e) {
        log(`amplify: a domain card of ${it.task_ref}: ${e instanceof AmplifyError ? AMPLIFY_REASONS[e.code] : (e as Error).message}`);
      }
    }
    return did;
  }

  /** Ship's sweep (ship.ts ensureCards): the one card for a failed build, from what is kept on the task. */
  async function failedCardOf(t: TaskView): Promise<ItemView | null> {
    const f = await followRow(t.id);
    return f ? failedCard(t, f) : null;
  }

  return { hosting, link, unlink, begin, follow, following, failedCard: failedCardOf, onBuildAnswer, domainPart, addDomain, refreshDomains };
}

export type AmplifyHosting = ReturnType<typeof createAmplifyHosting>;
