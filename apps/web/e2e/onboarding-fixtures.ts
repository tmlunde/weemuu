// Onboarding's crew-server, faked in the browser and shaped like live data (setup.e2e.ts and the
// screenshots in onboarding-shots.e2e.ts): the steps as /api/setup/state says them, Claude, the
// profile, the company and its share, Duuni joining, GitHub and its repos, servers with their keys
// and surveys, Telegram, and the map proposal with sure ones, a guess, a project there is already
// and repos left over.
import type { Page, Route } from "@playwright/test";
import { chatPaneBody, chatThreadBody, shellBody, type FakeMessage } from "./shell-fixtures.ts";

export const CODE = "MUU-7Q4K-2HXP";
export type Step = "account" | "name" | "you" | "claude" | "github" | "servers" | "telegram";
export const STEPS: Step[] = ["account", "name", "you", "claude", "github", "servers", "telegram"];
type Done = { doneAt: string; value?: string } | null;
const now = () => new Date().toISOString();

export const PLANS = [
  { id: "light", team: { runs: 180, hours: 18 }, agent: { runs: 90, hours: 9 }, estimatedUsd: 90, warnAt: 0.8, pauseAt: 0.9 },
  { id: "normal", team: { runs: 520, hours: 52 }, agent: { runs: 260, hours: 26 }, estimatedUsd: 260, warnAt: 0.8, pauseAt: 0.9 },
  { id: "heavy", team: { runs: 1000, hours: 130 }, agent: { runs: 650, hours: 65 }, estimatedUsd: 650, warnAt: 0.8, pauseAt: 0.9 },
];

const KEY = (host: string) => `no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 ${"A".repeat(68)} weemuu-${host}`;

export const ghApp = (over: Record<string, unknown> = {}) => ({
  id: "0f5e8a52-3f7b-4a55-9b38-5c1a2d0e9a10",
  kind: "github",
  provider: "github_app",
  label: "GitHub",
  config: { method: "app", appId: 101, slug: "weemuu-unheard", installationId: 9001, account: "example-org" },
  roles: [],
  roleLevels: {},
  repos: ["example-org/photon-receiver"],
  secretHint: null,
  status: "ok",
  statusReason: null,
  readable: true,
  testedAt: now(),
  lastUsedAt: null,
  createdAt: now(),
  updatedAt: now(),
  ...over,
});

const REPOS = ["weemuu", "photon-receiver", "photon-map", "photon-insight", "photon-camera", "earnest.io", "lumen-api", "solar-api", "grid-tiles", "hub-api", "oldbox"].map((n) => ({
  fullName: `example-org/${n}`,
  private: true,
  defaultBranch: "main",
  description: null,
  allowed: true,
  project: n === "photon-map" ? { id: "map", name: "Photon map" } : null,
}));

export const serverConn = (id: string, host: string, status = "untested") => ({ ...ghApp(), id, kind: "server", provider: "ssh", label: host, config: { host, port: 22, user: "deploy" }, repos: undefined, status, statusReason: null as string | null });

/** Live-shaped: Photon and earnest.io, sure ones, a guess, one there is already, repos and a service left over. */
export const PROPOSAL = {
  id: "0f0e0d0c-0b0a-4908-8706-050403020100",
  at: now(),
  brands: ["Photon", "earnest.io"],
  summary: "Four projects under two main ones.",
  projects: [
    { key: "p1", brand: "Photon", name: "Photon receiver", about: null, repos: ["example-org/photon-receiver"], servers: [{ id: "s1", label: "eu-b-photon01", dirs: ["/home/photon/photon-receiver"] }], sites: ["app.photon.example"], why: "It runs there.", sure: true, evidence: [] },
    { key: "p2", brand: "Photon", name: "Photon insight", about: null, repos: ["example-org/photon-insight"], servers: [], sites: [], why: "Its name.", sure: false, evidence: [] },
    { key: "m1", brand: "Photon", name: "Photon map", about: null, repos: ["example-org/photon-map"], servers: [], sites: [], why: "", sure: false, evidence: [], move: { projectId: "map" } },
    { key: "p3", brand: "earnest.io", name: "earnest.io APIs", about: null, repos: ["example-org/lumen-api", "example-org/solar-api"], servers: [{ id: "s2", label: "eu-a-earnest02", dirs: [] }], sites: [], why: "", sure: true, evidence: [] },
  ],
  unplaced: { repos: ["example-org/oldbox", "example-org/photon-camera"], running: [{ server: "eu-b-photon01", what: "photon-analyzer" }] },
  created: null as null | { key: string; projectId: string | null; error: string | null }[],
};

export type Fake = ReturnType<typeof fresh>;

export function fresh() {
  return {
    claimed: false,
    signedIn: false,
    /** The address Weemuu answers at, when the link is opened at another one (a tunnel's own port). */
    openAt: null as string | null,
    database: true,
    steps: Object.fromEntries(STEPS.map((s) => [s, null])) as Record<Step, Done>,
    address: { reachedAs: "ip", host: "203.0.113.24:3290", https: false, platform: "linux", publicUrl: null as string | null, setInEnv: false },
    addressDone: null as Done,
    claude: { installed: true, signedIn: false, plan: null as string | null, install: { state: "idle", error: null }, signIn: { mode: "relay", terminalLine: "ssh -t deploy@203.0.113.24 claude" }, replacesOwnSignIn: false, tooOld: null as null | { version: string; needs: string }, update: { state: "idle", error: null }, team: null as null | { signedIn: boolean; ranOut?: boolean; installed?: boolean; version?: string | null; installLine?: string | null } },
    profile: { name: "Kari Nordmann", role: null as string | null },
    company: { company: null as null | { id: string; name: string; description: string }, goals: [] as { id: string; title: string }[], plan: "normal" as string | null, plans: PLANS },
    companyRestart: true,
    lead: null as null | { id: string; name: string; stage: string; agentId: string },
    leadFail: null as null | { status: number; error: string; message?: string },
    github: null as null | Record<string, unknown>,
    servers: [] as ReturnType<typeof serverConn>[],
    /** Which servers sign in at Test. */
    keyAdded: {} as Record<string, boolean>,
    surveys: [] as { id: string; label: string; surveying: boolean; error: string | null; survey: { folders: unknown[]; sites: unknown[] } | null }[],
    telegram: { connected: false, bot: null as string | null, paired: null as null | { name: string | null }, pairLink: null as string | null, pairExpires: null as string | null },
    map: null as null | { phase: string; error: string | null; lead: { id: string; name: string } | null; servers: { id: string; label: string; surveying: boolean; error: string | null; folders: number; sites: number }[]; proposal: typeof PROPOSAL | null },
    posts: [] as { path: string; body: unknown }[],
    restarting: 0,
    /** A real restart: for this many ms after a new company (or from `downUntil`), nothing answers. */
    downMs: 0,
    downUntil: 0,
    /** While down, nginx answers 502 for Weemuu (a real server) instead of nothing (a Mac). */
    down502: false,
    /** Install Claude: how long the install runs, then Weemuu restarts for `downMs`. */
    installMs: 0,
    /** Join Duuni: Paperclip is still pausing the new hire for this many tries. */
    leadNotReady: 0,
    installDoneAt: 0,
    queue: [] as unknown[],
    /** The lean chats (chat.html's one thread service): Duuni's 1:1 threads and what was said in them. */
    chats: [] as { id: string; title: string; messages: FakeMessage[] }[],
  };
}

/** Claimed and signed in, with the steps before `step` done (and what doing them leaves behind). */
export function at(step: Step, f: Fake = fresh()): Fake {
  f.claimed = true;
  f.signedIn = true;
  for (const s of STEPS.slice(0, STEPS.indexOf(step))) f.steps[s] = { doneAt: now() };
  if (STEPS.indexOf(step) > STEPS.indexOf("name")) {
    f.company.company = { id: "c1", name: "Unheard", description: "Unheard's Weemuu" };
    f.addressDone = { doneAt: now(), value: "ip" };
  }
  if (STEPS.indexOf(step) > STEPS.indexOf("you")) f.profile.role = "Founder";
  if (STEPS.indexOf(step) > STEPS.indexOf("claude")) {
    f.claude.signedIn = true;
    f.claude.plan = "max";
    f.lead = { id: "h1", name: "Duuni", stage: "live", agentId: "duuni-1" };
  }
  return f;
}

/** Everything done, with the map proposal ready on the landing. */
export function mapped(f: Fake = at("telegram")): Fake {
  f.steps.telegram = { doneAt: now() };
  f.github = ghApp();
  f.servers = [serverConn("s1", "eu-b-photon01", "ok"), serverConn("s2", "eu-a-earnest02", "ok")];
  f.map = {
    phase: "ready",
    error: null,
    lead: { id: "duuni-1", name: "Duuni" },
    servers: [
      { id: "s1", label: "eu-b-photon01", surveying: false, error: null, folders: 6, sites: 2 },
      { id: "s2", label: "eu-a-earnest02", surveying: false, error: null, folders: 7, sites: 4 },
    ],
    proposal: structuredClone(PROPOSAL),
  };
  return f;
}

export async function fakeServer(page: Page, f: Fake): Promise<void> {
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.addInitScript(() => {
    const w = window as unknown as { opened: string[]; copied: string[] };
    w.opened = [];
    w.copied = [];
    window.open = ((url: string) => {
      w.opened.push(url);
      return null;
    }) as typeof window.open;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => void w.copied.push(t) }, configurable: true });
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    let body: Record<string, unknown> | null;
    try {
      body = method === "GET" ? null : (req.postDataJSON() as Record<string, unknown> | null);
    } catch {
      body = null;
    }
    if (Date.now() < f.downUntil) return f.down502 ? route.fulfill({ status: 502, contentType: "text/html", body: "<html><body><center><h1>502 Bad Gateway</h1></center></body></html>" }) : route.abort();
    if (method !== "GET") f.posts.push({ path, body });
    if (path === "/api/health") {
      if (f.restarting > 0) {
        f.restarting--;
        return route.abort();
      }
      return json(route, 200, { status: "ok" });
    }
    if (path === "/api/setup/state") {
      if (!f.database) return json(route, 503, { error: "no_database" });
      if (!f.claimed || !f.signedIn) return json(route, 200, { claimed: f.claimed, signedIn: false, restart: "supervised" });
      return json(route, 200, {
        claimed: true,
        signedIn: true,
        restart: "supervised",
        ownerName: f.profile.name,
        steps: f.steps,
        next: STEPS.find((s) => !f.steps[s]) ?? null,
        address: f.addressDone,
        setInEnv: { companyId: false, publicUrl: false, ownerPassword: false },
        publicUrl: f.address.publicUrl,
        companyId: f.company.company?.id ?? null,
        claude: { installed: f.claude.installed, signedIn: f.claude.signedIn },
      });
    }
    if (path === "/api/setup/claim/check") {
      if (f.claimed) return json(route, 409, { error: "already_claimed" });
      if (f.openAt) return json(route, 403, { error: "origin_not_allowed", openAt: f.openAt });
      return body?.code === CODE ? json(route, 200, { valid: true }) : json(route, 401, { error: "code_invalid" });
    }
    if (path === "/api/setup/claim") {
      if (String(body?.password ?? "").length < 12) return json(route, 400, { error: "bad_input", field: "password" });
      f.claimed = true;
      f.signedIn = true;
      f.steps.account = { doneAt: now() };
      f.profile.name = String(body?.name);
      return json(route, 200, { signedIn: true, expiresAt: now() });
    }
    if (!f.claimed) return json(route, 403, { error: "not_claimed" });
    if (!f.signedIn) return json(route, 401, { error: "signed_out" });
    if (path === "/api/setup/progress") {
      if (body!.step === "address") f.addressDone = { doneAt: now(), value: "ip" };
      else f.steps[body!.step as Step] = { doneAt: now() };
      return json(route, 200, { steps: f.steps, address: f.addressDone });
    }
    if (path === "/api/setup/address") {
      if (method === "GET") return json(route, 200, f.address);
      f.addressDone = { doneAt: now(), value: "ip" };
      return json(route, 200, { steps: f.steps, address: f.addressDone });
    }
    if (path === "/api/setup/profile") {
      if (method === "GET") return json(route, 200, f.profile);
      f.profile = { name: String(body!.name), role: (body!.role as string) || null };
      f.steps.you = { doneAt: now() };
      return json(route, 200, f.profile);
    }
    if (path === "/api/setup/company") {
      if (method === "GET") return json(route, 200, f.company);
      const created = !f.company.company;
      f.company = { ...f.company, company: { id: "c1", name: String(body!.name), description: `${String(body!.name)}'s Weemuu` } };
      f.steps.name = { doneAt: now(), value: "c1" };
      if (created && f.companyRestart) f.restarting = 1;
      if (created && f.companyRestart && f.downMs) f.downUntil = Date.now() + f.downMs;
      return json(route, created && f.companyRestart ? 202 : 200, { ...f.company, ...(created && f.companyRestart ? { restart: { restarting: true } } : {}) });
    }
    if (path === "/api/setup/plan") {
      f.company.plan = String(body!.plan);
      return json(route, 200, { plan: f.company.plan, plans: PLANS });
    }
    if (path === "/api/setup/claude/install" && method === "POST") {
      f.claude.install = { state: "running", error: null };
      f.installDoneAt = Date.now() + f.installMs;
      return json(route, 202, { started: true });
    }
    if (path === "/api/setup/claude") {
      if (f.claude.install.state === "running" && Date.now() >= f.installDoneAt) {
        // Installed: crew-server restarts to turn chats on, and comes back with a fresh install state.
        f.claude.installed = true;
        f.claude.install = { state: "restarting", error: null };
        f.downUntil = Date.now() + 500 + f.downMs;
      } else if (f.claude.install.state === "restarting" && Date.now() >= f.downUntil) f.claude.install = { state: "idle", error: null };
      return json(route, 200, f.claude);
    }
    if (path === "/api/setup/claude/login") return json(route, 200, { url: "https://claude.com/cai/oauth/authorize?x=1" });
    // The team's own sign-in (CREW_AGENT_USER's), the same flow as that user.
    if (path === "/api/setup/claude/team/login") return json(route, 200, { url: "https://claude.com/cai/oauth/authorize?team=1" });
    if (path === "/api/setup/claude/team/login/code") {
      if (body?.code !== "team-code") return json(route, 400, { error: "code_rejected" });
      f.claude.team = { signedIn: true };
      return json(route, 200, { signedIn: true });
    }
    if (path === "/api/setup/claude/login/code") {
      if (body?.code !== "good-code") return json(route, 400, { error: "code_rejected" });
      f.claude.signedIn = true;
      f.claude.plan = "max";
      return json(route, 200, { signedIn: true });
    }
    if (path === "/api/setup/lead") {
      if (method === "GET") return json(route, 200, { lead: f.lead });
      if (f.leadNotReady > 0) {
        f.leadNotReady--;
        return json(route, 409, { error: "not_ready", message: "Duuni is still being paused in Paperclip. Try Go live again in a moment." });
      }
      if (f.leadFail) return json(route, f.leadFail.status, { error: f.leadFail.error, ...(f.leadFail.message ? { message: f.leadFail.message } : {}) });
      await new Promise((r) => setTimeout(r, 400));
      f.lead = { id: "h1", name: "Duuni", stage: "live", agentId: "duuni-1" };
      return json(route, 200, { lead: f.lead });
    }
    if (path === "/api/setup/readiness") return json(route, 200, { memory: { availableMb: 2400, totalMb: 3700 }, roles: [], prepare: { state: "idle", error: null } });
    if (path === "/api/hires") return json(route, 200, { next: null, choices: [], sandbox: { ok: true, repo: "tmlunde/crew-sandbox" }, model: "m", hires: f.lead ? [{ id: f.lead.id, role: "tech_lead", name: "Duuni", stage: f.lead.stage, agentId: f.lead.agentId }] : [] });
    if (path === "/api/connections" && method === "GET") {
      return json(route, 200, {
        connections: [...(f.github ? [f.github] : []), ...f.servers],
        roles: [{ id: "designer", label: "Designer" }, { id: "tech_lead", label: "Tech Lead" }],
        kinds: ["github", "api_key", "server"],
        github: { deviceFlow: false },
        spentThisMonthUsd: {},
      });
    }
    if (path === "/api/connections" && method === "POST") {
      const host = String(body!.host);
      const id = `0000000${f.servers.length + 1}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
      const c = serverConn(id, host);
      f.servers.push(c);
      const setup = body!.mode === "setup";
      return json(route, 201, { connection: c, authorizedKeysLine: setup ? `restrict,command="/usr/local/lib/weemuu/check" ssh-ed25519 ${"A".repeat(68)} weemuu-${host}` : KEY(host), setupScript: setup ? `#!/bin/sh\n# Weemuu: its own read-only user\nuseradd --system weemuu\n` : null });
    }
    const conn = /^\/api\/connections\/([^/]+)(?:\/(test|repos|server-setup))?$/.exec(path);
    if (conn) {
      const [, id, sub] = conn;
      if (!sub && method === "DELETE") {
        f.servers = f.servers.filter((s) => s.id !== id);
        return route.fulfill({ status: 204 });
      }
      if (sub === "repos") return json(route, 200, { repos: REPOS });
      if (sub === "server-setup") {
        const s = f.servers.find((x) => x.id === id)!;
        return json(route, 200, { authorizedKeysLine: KEY(s.label), setupScript: null, cleanupScript: "" });
      }
      if (sub === "test") {
        const s = f.servers.find((x) => x.id === id)!;
        s.status = f.keyAdded[id!] === false ? "failed" : "ok";
        s.statusReason = s.status === "failed" ? "Weemuu's key isn't on the server yet." : null;
        if (s.status === "ok" && !f.surveys.some((x) => x.id === id)) f.surveys.push({ id: id!, label: s.label, surveying: true, error: null, survey: null });
        return json(route, 200, { connection: s });
      }
    }
    // Lean (part 2): the surveys come with Map my servers' state (folders and sites counted, and
    // when it read them), and POST /api/map-servers starts them; it needs Duuni, not GitHub.
    if (path === "/api/map-servers" && method === "GET") {
      const servers = f.surveys.map((x) => ({ id: x.id, label: x.label, surveying: x.surveying, error: x.error, folders: x.survey?.folders.length ?? 0, sites: x.survey?.sites.length ?? 0, surveyedAt: x.survey ? "2026-12-01T10:00:00.000Z" : null }));
      // Each read finishes on the next look.
      for (const x of f.surveys) if (x.surveying) Object.assign(x, { surveying: false, survey: { folders: [1, 2, 3, 4, 5, 6], sites: [1, 2] } });
      const base = f.map ?? { phase: "idle", error: null, lead: f.lead ? { id: "duuni-1", name: "Duuni" } : null, servers: [], proposal: null };
      return json(route, 200, { ...base, servers: servers.length ? servers : base.servers });
    }
    if (path === "/api/map-servers" && method === "POST") return f.lead ? json(route, 202, { ...(f.map ?? {}), phase: "surveying" }) : json(route, 409, { error: "no_lead" });
    if (path === "/api/map-servers/create") {
      const p = f.map!.proposal!;
      const b = body as { keys: string[]; add?: { name: string }[] };
      p.created = [...b.keys.map((k) => ({ key: k, projectId: k, error: null })), ...(b.add ?? []).map((a, i) => ({ key: `a${i + 1}`, projectId: a.name, error: null }))];
      return json(route, 200, f.map);
    }
    if (path === "/api/telegram" && method === "GET") return json(route, 200, f.telegram);
    if (path === "/api/telegram" && method === "POST") {
      if (!String(body?.token).includes(":")) return json(route, 400, { error: "bad_token" });
      f.telegram = { connected: true, bot: "weemuu_unheard_bot", paired: null, pairLink: "https://t.me/weemuu_unheard_bot?start=abcdefghijklmnop1234", pairExpires: new Date(Date.now() + 3_600_000).toISOString() };
      return json(route, 200, f.telegram);
    }
    if (path === "/api/connections/github/app/start") return json(route, 200, { action: "https://github.com/settings/apps/new?state=s1", manifest: JSON.stringify({ name: "Weemuu unheard" }) });
    // The chats, as chat.html reads them: only Duuni, and his 1:1 threads.
    const duuni = { id: "duuni-1", name: "Duuni", role: "Tech Lead" };
    const row = (c: Fake["chats"][number]) => ({ id: c.id, title: c.title, members: [duuni], at: c.messages.at(-1)?.at ?? "2026-12-01T10:00:00.000Z" });
    if (path === "/api/shell") return json(route, 200, shellBody({ team: f.lead ? [{ ...duuni, status: "asleep" }] : [] }));
    if (path === "/api/chats" && method === "GET") return json(route, 200, chatPaneBody({ threads: f.chats.map(row), agents: f.lead ? [duuni] : [], leadId: f.lead ? duuni.id : null }));
    if (path === "/api/chats" && method === "POST") {
      const id = `00000000-0000-4000-8000-${String(f.chats.length + 1).padStart(12, "0")}`;
      const message: FakeMessage = { id: `m-${id}`, author: "owner", text: String(body?.text ?? ""), at: new Date().toISOString() };
      const c = { id, title: String(body?.text ?? "New conversation").slice(0, 60), messages: [message] };
      f.chats.unshift(c);
      return json(route, 201, { thread: chatThreadBody(row(c), []).thread, message: { kind: "text", stop: null, tools: null, ask: null, agent: null, ...message } });
    }
    const chat = /^\/api\/chats\/([^/]+)(\/messages|\/live)?$/.exec(path);
    if (chat) {
      const c = f.chats.find((x) => x.id === chat[1]);
      if (chat[2] === "/live") return json(route, 200, { live: null });
      if (!c) return json(route, 404, { error: "not_found" });
      if (chat[2] === "/messages") {
        const message: FakeMessage = { id: `m${c.messages.length + 1}-${c.id}`, author: "owner", text: String(body?.text ?? ""), at: new Date().toISOString() };
        c.messages.push(message);
        return json(route, 202, { message: { kind: "text", stop: null, tools: null, ask: null, agent: null, ...message } });
      }
      return json(route, 200, chatThreadBody({ ...row(c), agentMode: "manual" }, c.messages));
    }
    if (path === "/api/agents/duuni-1") return json(route, 200, { id: "duuni-1", name: "Duuni", hand: null });
    if (path === "/api/session") return json(route, 200, { signedIn: true, expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
    if (path === "/api/queue") return json(route, 200, { items: f.queue });
    if (path === "/api/team") return json(route, 200, { members: f.lead ? [{ id: "duuni-1", name: "Duuni", role: "Tech Lead", status: "asleep", doing: null, paused: false }] : [], working: 0, waiting: 0 });
    if (path === "/api/agents/faces") return json(route, 200, { faces: {} });
    if (path === "/api/project-states") return json(route, 200, { states: {} });
    if (path === "/api/watchdog/rules") return json(route, 200, { rules: [] });
    if (path.startsWith("/api/agents/") && path.endsWith("/hand")) return json(route, 200, { hand: null });
    return json(route, 404, { error: "not_found" });
  });
}

export async function open(page: Page, hash: string, f: Fake): Promise<Fake> {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await fakeServer(page, f);
  // A fresh page each time: a hash-only goto wouldn't load it again.
  await page.goto("about:blank");
  await page.goto(`/setup.html${hash}`);
  await page.locator("h1").first().waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  return f;
}
