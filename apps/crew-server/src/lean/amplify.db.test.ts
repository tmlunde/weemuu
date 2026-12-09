// AWS Amplify Hosting (lean/amplify.ts, migration 148), "Follow + ask": Weemuu reads by itself and
// changes AWS only from the owner's answer on a card. A repo linked to its app; after a task's
// merge its build is followed (running, built: the live check; failed: one card with the log's
// tail); Send back, Build again (startJob, the owner's alone), Leave it; the live check's card adds
// the domain on the owner's answer (createDomainAssociation), shows Amplify's DNS records, and
// closes itself once Available and open. No timer and no lead ever calls a change.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AmplifyError, type Amplify, type AmplifyApp, type DomainAssociation, type JobSummary } from "../connections/amplify.ts";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createAmplifyHosting, HostingError } from "./amplify.ts";
import { createLeanConnections } from "./connections.ts";
import { createGate, stepWords } from "./gate.ts";
import { createItems, ItemError } from "./items.ts";
import { createShip } from "./ship.ts";
import { shipState } from "./ship-state.ts";
import { createWork } from "./work.ts";

const KEY = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
const MERGE = "a".repeat(40);
const APP: AmplifyApp = { appId: "d1a2b3c4", name: "earnestio-app", repository: "https://github.com/example-org/earnestio-app", repo: "example-org/earnestio-app", defaultDomain: "d1a2b3c4.amplifyapp.com", productionBranch: "main" };

/** A fake Amplify: what it answers, and every call it got (the changes apart). */
function fakeAmplify() {
  const calls: string[] = [];
  const changes: string[] = [];
  const st = {
    apps: [APP, { ...APP, appId: "e9f8", name: "lumen-api", repository: "https://github.com/example-org/lumen-api", repo: "example-org/lumen-api" }] as AmplifyApp[],
    jobs: [] as JobSummary[],
    steps: [] as { stepName: string; status: JobSummary["status"]; logUrl: string | null; statusReason: string | null }[],
    domains: [] as DomainAssociation[],
    log: "npm ERR! code ELIFECYCLE\nnpm ERR! earnestio-app@1.0.0 build: `vite build`\nError: Cannot find module 'maplibre-gl'",
    fail: null as AmplifyError | null,
  };
  const read = <T>(name: string, v: () => T) => async () => {
    calls.push(name);
    if (st.fail) throw st.fail;
    return v();
  };
  const a: Pick<Amplify, "listApps" | "getApp" | "listBranches" | "listJobs" | "getJob" | "listDomainAssociations" | "getDomainAssociation" | "startJob" | "createDomainAssociation" | "logTail"> = {
    listApps: read("listApps", () => st.apps),
    getApp: async (_c, id) => {
      calls.push("getApp");
      const app = st.apps.find((x) => x.appId === id);
      if (!app) throw new AmplifyError("not_found");
      return app;
    },
    listBranches: read("listBranches", () => [{ branchName: "main", stage: "PRODUCTION", autoBuild: true }]),
    listJobs: read("listJobs", () => st.jobs),
    getJob: async (_c, _a, _b, jobId) => {
      calls.push("getJob");
      return { summary: st.jobs.find((j) => j.jobId === jobId)!, steps: st.steps };
    },
    listDomainAssociations: read("listDomainAssociations", () => st.domains),
    getDomainAssociation: async (_c, _a, domain) => {
      calls.push("getDomainAssociation");
      const d = st.domains.find((x) => x.domainName === domain);
      if (!d) throw new AmplifyError("not_found");
      return d;
    },
    logTail: async (url) => {
      calls.push(`logTail ${url}`);
      return st.log;
    },
    startJob: async (c, appId, branch) => {
      changes.push(`startJob ${appId} ${branch} ${c.region}`);
      const j: JobSummary = { jobId: "13", commitId: MERGE, status: "PENDING", jobType: "RELEASE", startTime: null, endTime: null };
      st.jobs = [j, ...st.jobs];
      return j;
    },
    createDomainAssociation: async (_c, appId, o) => {
      changes.push(`createDomainAssociation ${appId} ${o.domainName} ${o.prefix} ${o.branchName}`);
      const d: DomainAssociation = {
        domainName: o.domainName,
        domainStatus: "PENDING_VERIFICATION",
        statusReason: null,
        certificateRecord: { name: "_c3e2d7.earnest.io.", type: "CNAME", value: "_f1b2.acm-validations.aws." },
        subDomains: [{ prefix: o.prefix, branchName: o.branchName, verified: false, record: { name: "app", type: "CNAME", value: "d1234abcd.cloudfront.net" } }],
      };
      st.domains = [d];
      return d;
    },
  };
  return { a, st, calls, changes };
}

describe.skipIf(!testDatabaseUrl)("AWS Amplify hosting (148)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let duuni: string;
  let kooti: string;
  let pemi: string;
  let project: string;
  let repoId: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "amplify-"));
    const add = async (role: string, name: string, mode = "manual") => (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ($1, $2, 'live', $3) RETURNING id`, [role, name, mode])).id!;
    duuni = await add("tech_lead", "Duuni", "auto");
    kooti = await add("tester", "Kooti");
    pemi = await add("engineer", "Pemi");
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'ship') RETURNING id`)).id!;
    repoId = (await one(`INSERT INTO ${s}.repo (project_id, position, full_name, default_branch) VALUES ($1, 0, 'example-org/earnestio-app', 'main') RETURNING id`, [project])).id!;
  });
  afterEach(async () => {
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  async function setup(o: { site?: string | null; up?: () => boolean; noKey?: boolean } = {}) {
    const fake = fakeAmplify();
    const connections = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(dir), roles: ["designer", "tech_lead"] });
    const conn = o.noKey ? null : await connections.add({ kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: JSON.stringify(KEY), config: { region: "eu-north-1", accessKeyId: KEY.accessKeyId } });
    const items = createItems({ pool: db.pool, schema: s });
    const work = createWork({ pool: db.pool, schema: s, items });
    const siteUp = async () => ((o.up ?? (() => false))() ? { ok: true as const } : { ok: false as const, why: "no answer" });
    let gateRef: ReturnType<typeof createGate> | null = null;
    const hosting = createAmplifyHosting({ pool: db.pool, schema: s, connections, amplify: fake.a, items, work, liveCheck: (t) => gateRef!.liveCheck(t), siteUp });
    const gate = createGate({ pool: db.pool, schema: s, work, chats: { turn: async () => undefined }, workspace: async () => ({ cwd: "/tmp", profile: { args: [] }, repo: "x" }), raise: (x) => items.raise(x), siteUp, hosting });
    gateRef = gate;
    /** A whole task, merged into main at the owner's Ship yes (its hand-in carries the merge commit). */
    const merged = async () => {
      const t = await work.create({ projectId: project, title: "Fresh look", agentId: duuni });
      const site = o.site === undefined ? "https://app.earnest.io/" : o.site;
      await db.pool.query(`UPDATE ${s}.task SET state = 'review', step = 'ship', setup = $2 WHERE id = $1`, [t.id, site ? JSON.stringify({ brief: "b", project: null, repo: null, reads: [], site: { url: site, host: "AWS Amplify" }, servers: [] }) : null]);
      await db.pool.query(`INSERT INTO ${s}.hand_in (task_id, agent_id, branch, commit, repo, report, merged_at, merge_commit) VALUES ($1, $2, 'b', $3, 'example-org/earnestio-app', '{"changed":"x","howToCheck":"y"}', now(), $4)`, [t.id, pemi, "b".repeat(40), MERGE]);
      return work.get(t.ref);
    };
    return { fake, connections, conn, items, work, gate, hosting, merged };
  }

  it("the Hosting line: no key; the app that builds the repo, proposed; linked by the owner, with its addresses and domains", async () => {
    const none = await setup({ noKey: true });
    expect(await none.hosting.hosting(project)).toEqual({ key: null, error: null, repos: [{ repoId, fullName: "example-org/earnestio-app", link: null, match: null }] });
    await expect(none.hosting.link(repoId, { appId: APP.appId })).rejects.toMatchObject({ code: "no_key" });

    const { hosting, fake, conn } = await setup();
    const before = await hosting.hosting(project);
    expect(before.repos[0]).toMatchObject({ link: null, match: { appId: "d1a2b3c4", appName: "earnestio-app", branch: "main", url: "https://main.d1a2b3c4.amplifyapp.com" } });
    // Only the app whose repository is this repo.
    await expect(hosting.link(repoId, { appId: "e9f8" })).rejects.toMatchObject({ code: "not_this_repo" });
    await expect(hosting.link(repoId, { appId: "../x" })).rejects.toBeInstanceOf(HostingError);
    await expect(hosting.link(repoId, { appId: APP.appId, branch: "nope" })).rejects.toMatchObject({ code: "bad_input" });
    expect(await hosting.link(repoId, { appId: APP.appId })).toEqual({ connectionId: conn!.id, appId: "d1a2b3c4", appName: "earnestio-app", branch: "main", defaultDomain: "d1a2b3c4.amplifyapp.com" });
    fake.st.domains = [{ domainName: "earnest.io", domainStatus: "PENDING_VERIFICATION", statusReason: null, certificateRecord: { name: "_c3.earnest.io.", type: "CNAME", value: "_f1.acm-validations.aws." }, subDomains: [{ prefix: "app", branchName: "main", verified: false, record: { name: "app", type: "CNAME", value: "d1.cloudfront.net" } }] }];
    const after = await hosting.hosting(project);
    expect(after.repos[0]!.link).toMatchObject({ appName: "earnestio-app", url: "https://main.d1a2b3c4.amplifyapp.com", domains: [{ host: "app.earnest.io", words: "Waiting for DNS", available: false, records: [{ name: "_c3.earnest.io.", type: "CNAME", value: "_f1.acm-validations.aws." }, { name: "app", type: "CNAME", value: "d1.cloudfront.net" }] }] });
    expect((await one(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'repo.amplify'`)).n).toBe(1);
    await hosting.unlink(repoId);
    expect((await one<{ amplify: unknown }>(`SELECT amplify FROM ${s}.repo WHERE id = $1`, [repoId])).amplify).toBeNull();
    // Reading never changed anything on AWS.
    expect(fake.changes).toEqual([]);
    // AWS down: the line says so in the owner's words (a new service: the lists are kept a minute).
    const again = await setup();
    again.fake.st.fail = new AmplifyError("unreachable");
    expect((await again.hosting.hosting(project)).error).toBe("AWS didn't answer. Try again in a minute.");
  });

  it("follows the merge's build: waiting, running on Work, then built: the tester's live check", async () => {
    const { hosting, fake, work, merged } = await setup({ up: () => true });
    // Not linked: not followed.
    expect(await hosting.begin(await merged())).toBe(false);
    await hosting.link(repoId, { appId: APP.appId });
    const t = await merged();
    expect(await hosting.begin(t)).toBe(true);
    let now = await work.get(t.ref);
    expect(now).toMatchObject({ state: "doing", step: "ship", agent: { id: kooti }, turnDue: false, amplify: { status: "waiting", appName: "earnestio-app", branch: "main", site: { url: "https://app.earnest.io/" } } });
    expect(shipState(now, { shipYes: true })).toEqual({ kind: "live", words: "Merged; waiting for Amplify to start the build of earnestio-app" });

    // Another commit's build is not this one.
    fake.st.jobs = [{ jobId: "11", commitId: "c".repeat(40), status: "RUNNING", jobType: "WEB_HOOK", startTime: null, endTime: null }];
    expect(await hosting.follow()).toEqual([]);
    fake.st.jobs = [{ jobId: "12", commitId: MERGE.slice(0, 40), status: "RUNNING", jobType: "WEB_HOOK", startTime: null, endTime: null }, ...fake.st.jobs];
    expect(await hosting.follow()).toEqual([{ ref: t.ref, did: "build 12 running" }]);
    now = await work.get(t.ref);
    expect(shipState(now, { shipYes: true })).toEqual({ kind: "live", words: "Deploying on Amplify (build 12 running)" });

    fake.st.jobs[0] = { ...fake.st.jobs[0]!, status: "SUCCEED" };
    expect(await hosting.follow()).toEqual([{ ref: t.ref, did: "build 12 in" }]);
    now = await work.get(t.ref);
    expect(now).toMatchObject({ state: "doing", step: "ship", agent: { id: kooti }, turnDue: true, amplify: { status: "succeed", jobId: "12" } });
    expect(stepWords(now)).toMatch(/Amplify built and deployed it \(build 12 of earnestio-app, main\)/);
    // Done following: nothing more is asked of AWS for it, and nothing was changed.
    const calls = fake.calls.length;
    await hosting.follow();
    expect(fake.calls.length).toBe(calls);
    expect(fake.changes).toEqual([]);
  });

  it("no site in the brief: the app's own address is where it goes live", async () => {
    const { hosting, work, merged } = await setup({ site: null });
    await hosting.link(repoId, { appId: APP.appId });
    const t = await merged();
    await hosting.begin(t);
    expect((await work.get(t.ref)).amplify?.site).toEqual({ url: "https://main.d1a2b3c4.amplifyapp.com/", host: "AWS Amplify" });
  });

  it("a failed build: one card with the failed step's log tail; Send back gives the builder the log; Build again only on the owner's answer", async () => {
    const { hosting, fake, work, items, merged } = await setup();
    await hosting.link(repoId, { appId: APP.appId });
    const t = await merged();
    await hosting.begin(t);
    fake.st.jobs = [{ jobId: "12", commitId: MERGE, status: "FAILED", jobType: "WEB_HOOK", startTime: null, endTime: null }];
    fake.st.steps = [{ stepName: "BUILD", status: "FAILED", logUrl: "https://x.s3.eu-north-1.amazonaws.com/BUILD.txt?sig=1", statusReason: null }, { stepName: "DEPLOY", status: "CANCELLED", logUrl: null, statusReason: null }];
    expect(await hosting.follow()).toEqual([{ ref: t.ref, did: "build 12 failed" }]);
    const card = (await items.list()).open.find((i) => i.payload.amplifyBuild)!;
    expect(card).toMatchObject({ kind: "question", title: `Amplify couldn't build ${t.ref}`, taskRef: t.ref, payload: { options: ["Send back to Pemi", "Build again", "Leave it for now"], amplifyBuild: { jobId: "12", step: "BUILD" }, logTail: expect.stringContaining("Cannot find module 'maplibre-gl'") } });
    expect(fake.calls).toContain("logTail https://x.s3.eu-north-1.amazonaws.com/BUILD.txt?sig=1");
    expect(shipState(await work.get(t.ref), { shipYes: true })).toEqual({ kind: "blocked", words: "Amplify couldn't build it (build 12)", fix: "amplify_build", repo: "example-org/earnestio-app" });
    // Again: still the one card; and the lead can't answer it in the owner's place.
    await hosting.follow();
    expect((await items.list()).open.filter((i) => i.payload.amplifyBuild)).toHaveLength(1);
    await expect(items.answer(card.id, { choice: "Build again" }, "web", { lead: { id: duuni, name: "Duuni" } })).rejects.toBeInstanceOf(ItemError);
    expect(fake.changes).toEqual([]);

    // The owner's Build again: a RELEASE job, followed from there.
    const yes = await items.answer(card.id, { choice: "Build again" }, "web");
    expect(await hosting.onBuildAnswer(yes)).toBe(true);
    expect(fake.changes).toEqual(["startJob d1a2b3c4 main eu-north-1"]);
    expect((await work.get(t.ref)).amplify).toMatchObject({ status: "running", jobId: "13" });
    expect((await one(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'amplify.build_started' AND actor_type = 'owner'`)).n).toBe(1);
    // A stale answer on the card again changes nothing more.
    expect(await hosting.onBuildAnswer(yes)).toBe(true);
    expect(fake.changes).toHaveLength(1);

    // It fails again; the owner sends it back: the task goes to build with the builder, the log passed on.
    fake.st.jobs[0] = { ...fake.st.jobs[0]!, status: "FAILED" };
    await hosting.follow();
    const card2 = (await items.list()).open.find((i) => i.payload.amplifyBuild)!;
    await hosting.onBuildAnswer(await items.answer(card2.id, { choice: "Send back to Pemi" }, "web"));
    const back = await work.get(t.ref);
    expect(back).toMatchObject({ state: "doing", step: "build", agent: { id: pemi }, turnDue: true, amplify: null });
    const note = await one<{ body: string }>(`SELECT body FROM ${s}.message WHERE chat_id = $1 AND author = 'weemuu' AND kind = 'note' ORDER BY created_at DESC, id DESC LIMIT 1`, [back.chatId]);
    expect(note.body).toMatch(/^Amplify couldn't build EAR-\d+: build 13 of earnestio-app \(main\) failed at BUILD\./);
    expect(note.body).toContain("Cannot find module 'maplibre-gl'");
    expect(fake.changes).toHaveLength(1);
  });

  it("no build of the merge in 30 minutes: the owner hears it, with Build again", async () => {
    let at = Date.parse("2026-12-09T10:00:00Z");
    const fake = fakeAmplify();
    const connections = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(dir), roles: [] });
    await connections.add({ kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: JSON.stringify(KEY), config: { region: "eu-north-1" } });
    const items = createItems({ pool: db.pool, schema: s });
    const work = createWork({ pool: db.pool, schema: s, items });
    const hosting = createAmplifyHosting({ pool: db.pool, schema: s, connections, amplify: fake.a, items, work, liveCheck: async () => true, siteUp: async () => ({ ok: true }), now: () => at });
    await hosting.link(repoId, { appId: APP.appId });
    const t = await work.create({ projectId: project, title: "Quiet", agentId: duuni });
    await db.pool.query(`UPDATE ${s}.task SET state = 'review', step = 'ship' WHERE id = $1`, [t.id]);
    await db.pool.query(`INSERT INTO ${s}.hand_in (task_id, agent_id, branch, commit, repo, report, merged_at, merge_commit) VALUES ($1, $2, 'b', $3, 'example-org/earnestio-app', '{"changed":"x","howToCheck":"y"}', now(), $4)`, [t.id, pemi, "b".repeat(40), MERGE]);
    await hosting.begin(await work.get(t.ref));
    expect(await hosting.follow()).toEqual([]);
    at += 31 * 60_000;
    expect(await hosting.follow()).toEqual([{ ref: t.ref, did: "no build" }]);
    expect((await items.list()).open.find((i) => i.payload.amplifyBuild)).toMatchObject({ title: `Amplify didn't build ${t.ref}`, payload: { options: ["Build again", "Leave it for now"] } });
    expect(fake.changes).toEqual([]);
  });

  it("Ship's sweep keeps the one card for a failed build, and none after Leave it for now", async () => {
    const { hosting, fake, work, items, merged } = await setup();
    await hosting.link(repoId, { appId: APP.appId });
    const t = await merged();
    await hosting.begin(t);
    fake.st.jobs = [{ jobId: "12", commitId: MERGE, status: "FAILED", jobType: "WEB_HOOK", startTime: null, endTime: null }];
    await hosting.follow();
    const ship = createShip({ work, items, repoOf: async () => null, copyDir: () => "/tmp", keepDir: () => "/tmp", github: null, hosting });
    const card = (await items.list()).open.find((i) => i.payload.amplifyBuild)!;
    // Covered by mistake: the sweep raises it again.
    await items.coverOpen(t.ref, "amplifyBuild", "x");
    expect(await ship.ensureCards()).toEqual([{ ref: t.ref, did: "amplify card" }]);
    const again = (await items.list()).open.find((i) => i.payload.amplifyBuild)!;
    expect(again.id).not.toBe(card.id);
    await items.answer(again.id, { choice: "Leave it for now" }, "web");
    expect(await ship.ensureCards()).toEqual([]);
    expect(fake.changes).toEqual([]);
  });

  it("the live check's card adds the domain on the owner's answer, shows Amplify's DNS records, and closes itself once Available and open", async () => {
    let up = false;
    const { hosting, fake, work, items, merged } = await setup({ up: () => up });
    await hosting.link(repoId, { appId: APP.appId });
    const t = await merged();
    await hosting.begin(t);
    fake.st.jobs = [{ jobId: "12", commitId: MERGE, status: "SUCCEED", jobType: "WEB_HOOK", startTime: null, endTime: null }];
    await hosting.follow();
    // The site doesn't answer: the For you card offers to add the domain.
    const card = (await items.list()).open.find((i) => i.kind === "for_you")!;
    expect(card).toMatchObject({ title: `For you: make app.earnest.io answer, so ${t.ref} can go live`, payload: { live: true, check: { kind: "site_up", url: "https://app.earnest.io/" }, amplifyDomain: { appId: "d1a2b3c4", domain: "earnest.io", prefix: "app", branch: "main", add: "Add app.earnest.io to Amplify", status: null, records: [] } } });
    expect((card.payload.steps as string[])[0]).toMatch(/^Press "Add app\.earnest\.io to Amplify": Weemuu adds app\.earnest\.io to earnestio-app for the main branch/);
    // A timer never adds it; the lead can't answer it.
    await hosting.refreshDomains();
    await expect(items.answer(card.id, { choice: "Add app.earnest.io to Amplify" }, "web", { lead: { id: duuni, name: "Duuni" } })).rejects.toBeInstanceOf(ItemError);
    await expect(items.answer(card.id, { choice: "Add something else" }, "web")).rejects.toBeInstanceOf(ItemError);
    expect(fake.changes).toEqual([]);

    // The owner's answer: the domain added (prefix app, root earnest.io, branch main), and a card with its records.
    const { gate } = { gate: createGate({ pool: db.pool, schema: s, work, chats: { turn: async () => undefined }, workspace: async () => ({ cwd: "/tmp", profile: { args: [] }, repo: "x" }), raise: (x) => items.raise(x), siteUp: async () => ({ ok: false, why: "no answer" }), hosting }) };
    await gate.onAnswer(await items.answer(card.id, { choice: "Add app.earnest.io to Amplify" }, "web"), "yes");
    expect(fake.changes).toEqual(["createDomainAssociation d1a2b3c4 earnest.io app main"]);
    expect((await one(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'amplify.domain_added' AND actor_type = 'owner'`)).n).toBe(1);
    const dns = (await items.list()).open.find((i) => i.kind === "for_you")!;
    expect(dns).toMatchObject({ title: `For you: add the DNS records for app.earnest.io, so ${t.ref} can go live`, payload: { live: true, amplifyDomain: { add: null, status: "PENDING_VERIFICATION", records: [{ name: "_c3e2d7.earnest.io.", type: "CNAME", value: "_f1b2.acm-validations.aws." }, { name: "app", type: "CNAME", value: "d1234abcd.cloudfront.net" }] } } });
    expect(await work.get(t.ref)).toMatchObject({ state: "doing", step: "ship", turnDue: false });

    // Each minute: the status read again; Available but not open yet: the card stays.
    fake.st.domains[0] = { ...fake.st.domains[0]!, domainStatus: "AVAILABLE" };
    expect(await hosting.refreshDomains()).toEqual([]);
    expect((await items.get(dns.id)).payload.amplifyDomain).toMatchObject({ status: "AVAILABLE" });
    // Available and open: the card closes itself, and the tester's live check is due.
    up = true;
    expect(await hosting.refreshDomains()).toEqual([{ ref: t.ref, did: "app.earnest.io is live" }]);
    expect((await items.get(dns.id)).state).toBe("yes");
    expect(await work.get(t.ref)).toMatchObject({ state: "doing", step: "ship", agent: { id: kooti }, turnDue: true });
    expect(fake.changes).toHaveLength(1);
  });

  it("a domain already on the app: its records, no Add", async () => {
    const { hosting, fake, items, merged } = await setup();
    await hosting.link(repoId, { appId: APP.appId });
    fake.st.domains = [{ domainName: "earnest.io", domainStatus: "PENDING_VERIFICATION", statusReason: null, certificateRecord: null, subDomains: [{ prefix: "app", branchName: "main", verified: false, record: { name: "app", type: "CNAME", value: "d1.cloudfront.net" } }] }];
    const t = await merged();
    await hosting.begin(t);
    fake.st.jobs = [{ jobId: "12", commitId: MERGE, status: "SUCCEED", jobType: "WEB_HOOK", startTime: null, endTime: null }];
    await hosting.follow();
    const card = (await items.list()).open.find((i) => i.kind === "for_you")!;
    expect(card.payload.amplifyDomain).toMatchObject({ add: null, status: "PENDING_VERIFICATION", records: [{ name: "app", type: "CNAME", value: "d1.cloudfront.net" }] });
    expect(fake.changes).toEqual([]);
  });
});
