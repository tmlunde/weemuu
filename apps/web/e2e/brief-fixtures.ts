// Briefs waiting for the owner's yes (one fixed process, step 4), as the server sends them: the
// queue item, the work item's record (GET /api/names/<name>) and its plan (GET /api/plans/<id>).
// Four variants, as the design board's section 1: full, short, solo (only Duuni hired) and
// blocked (photon-camera can't be read).
export type BriefVariant = "full" | "short" | "solo" | "blocked";

const project = { id: "scan", name: "Photon Scan" };
export const BRIEF_PLAN = "e0000000-0000-4000-8000-0000000000b1";
export const BRIEF_ITEM = "e0000000-0000-4000-8000-0000000000a1";

const src = (n: number, kind: string, name: string, state: string, o: Record<string, unknown> = {}) => ({ n, kind, name, state, projectId: null, withoutAt: null, ...o });
const STAGES = { full: ["brief", "design", "review", "plan", "build", "verify", "use", "ship"], short: ["brief", "build", "verify", "ship"] };
const stagesOf = (path: "full" | "short", cast: Record<string, string>) =>
  STAGES[path].map((stage, i) => ({
    stage,
    mark: i === 0 ? "you" : "later",
    doer: cast[stage] ?? null,
    checks:
      i === 0
        ? [
            { key: "result", text: "The result in one sentence you can check", by: "agent", mark: "ok", tick: { by: "agent", byId: "lead", at: new Date().toISOString() } },
            { key: "read", text: "What I read: every source readable, or left out by your choice", by: "machine", mark: "ok", tick: { by: "machine", byId: null, at: new Date().toISOString() } },
            { key: "path", text: "Path chosen", by: "agent", mark: "ok", tick: { by: "agent", byId: "lead", at: new Date().toISOString() } },
            { key: "yes", text: "Your yes", by: "owner", mark: "you", tick: null },
          ]
        : [],
  }));

const VARIANTS: Record<BriefVariant, { name: string; title: string; result: string; why: string; path: "full" | "short"; cast: Record<string, string>; verifier: string; sources: ReturnType<typeof src>[]; cap: number; doneWhen: string[]; who: Record<string, string> }> = {
  full: {
    name: "PHO-21",
    title: "Upload health per photo kiosk",
    result: "On a site's page, each photo kiosk shows when its last clip arrived. A post with no clip for 30 minutes says so in words.",
    why: "It adds a screen part and a new route.",
    path: "full",
    cast: { brief: "agent:lead", design: "agent:feeni", review: "agent:feeni", plan: "agent:lead", build: "agent:lead", verify: "agent:kooti", use: "agent:feeni", ship: "agent:lead" },
    verifier: "agent:kooti",
    sources: [src(1, "repo", "crew-sandbox", "read", { about: "the repo, at main 2cbf6ed" }), src(2, "project", "Photon Scan", "read", { projectId: "scan", about: "this chat and Made of" }), src(3, "design", "Photon design library", "read", { within: "Photon Scan", projectId: "scan", about: "the brand's colours and type" })],
    cap: 3,
    doneWhen: ["The design is handed in with every journey and state", "The build plan is ready for the owner's yes"],
    who: { lead: "Duuni", feeni: "Feeni", kooti: "Kooti" },
  },
  short: {
    name: "PHO-22",
    title: "Typo on the upload page",
    result: "“recieved” becomes “received” on the upload page.",
    why: "No new screen, no new route, no safety part, one build step.",
    path: "short",
    cast: { brief: "agent:lead", build: "agent:lead", verify: "agent:kooti", ship: "agent:lead" },
    verifier: "agent:kooti",
    sources: [src(1, "file", "apps/web/src/upload.ts", "read", { within: "crew-sandbox", about: "the upload page" })],
    cap: 2,
    doneWhen: ["The upload page says “received”", "A test checks the word"],
    who: { lead: "Duuni", kooti: "Kooti" },
  },
  solo: {
    name: "PHO-21",
    title: "Upload health per photo kiosk",
    result: "On a site's page, each photo kiosk shows when its last clip arrived. A post with no clip for 30 minutes says so in words.",
    why: "It adds a screen part and a new route.",
    path: "full",
    cast: { brief: "agent:lead", design: "agent:lead", review: "agent:lead", plan: "agent:lead", build: "agent:lead", verify: "owner", use: "agent:lead", ship: "agent:lead" },
    verifier: "owner",
    sources: [src(1, "repo", "crew-sandbox", "read", { about: "the repo, at main 2cbf6ed" }), src(2, "project", "Photon Scan", "read", { projectId: "scan", about: "this chat and Made of" })],
    cap: 3,
    doneWhen: ["The design is handed in with every journey and state", "The build plan is ready for the owner's yes"],
    who: { lead: "Duuni" },
  },
  blocked: {
    name: "PHO-27",
    title: "A design library for photon-camera",
    result: "photon-camera gets a design library made from its own files: the colours, type, drawings and parts it already uses, each with where it lives.",
    why: "It adds a library and its pages.",
    path: "full",
    cast: { brief: "agent:lead", design: "agent:feeni", review: "agent:feeni", plan: "agent:lead", build: "agent:lead", verify: "agent:kooti", use: "agent:feeni", ship: "agent:lead" },
    verifier: "agent:kooti",
    sources: [src(1, "repo", "photon-camera", "cant_read"), src(2, "design", "Photon design library", "read", { within: "Photon Scan", projectId: "scan", about: "the brand library it builds on" })],
    cap: 3,
    doneWhen: ["The design is handed in with every journey and state", "The build plan is ready for the owner's yes"],
    who: { lead: "Duuni", feeni: "Feeni", kooti: "Kooti" },
  },
};

/** The queue item of the brief: a plan item, raised by Duuni. */
export function briefItem(v: BriefVariant, at = new Date().toISOString()) {
  const b = VARIANTS[v];
  return { id: BRIEF_ITEM, kind: "plan" as const, agentId: "lead", taskId: null, paperclipApprovalId: null, title: `Brief ${b.name}: ${b.title}`, why: b.result, status: "waiting" as const, decidedBy: null, decidedAt: null, note: null, sourceId: `propose_plan:${BRIEF_PLAN}`, createdAt: at, name: b.name };
}

/** GET /api/names/<name> for the brief; `without` marks those sources as gone without. */
export function briefRecord(v: BriefVariant, without: number[] = []) {
  const b = VARIANTS[v];
  const sources = b.sources.map((s) => (without.includes(s.n) && s.state === "cant_read" ? { ...s, state: "without", withoutAt: new Date().toISOString() } : s));
  return {
    name: b.name,
    kind: "work",
    planId: BRIEF_PLAN,
    workItemId: "w-brief",
    taskId: null,
    of: null,
    project,
    who: b.who,
    work: {
      item: { id: "w-brief", title: b.title, result: b.result, why: b.why, path: b.path, phase: "brief", revision: 1, origin: "owner", leadAgentId: "lead", cast: b.cast, verifier: b.verifier },
      sources,
      stages: stagesOf(b.path, b.cast),
      current: "brief",
      plans: [{ id: BRIEF_PLAN, role: b.path === "full" ? "design" : "short", status: "proposed", costCapUsd: b.cap, costSoFarUsd: 0, branch: "plan/e0000000", approvedAt: null, steps: [] }],
      yeses: [],
      waiting: true,
    },
  };
}

/** GET /api/plans/<id> for the brief's plan. */
export function briefPlan(v: BriefVariant) {
  const b = VARIANTS[v];
  return {
    id: BRIEF_PLAN,
    companyId: "c1",
    leadAgentId: "lead",
    goal: `${b.title}. ${b.result}`,
    summary: b.why,
    steps:
      b.path === "full"
        ? [
            { id: "s1", title: "Design it", goal: "Design", agentId: b.cast.design!.slice(6), doneWhen: ["Every journey drawn"], review: false, taskId: null, stage: null, commit: null },
            { id: "s2", title: "Draft the plan", goal: "Draft", agentId: "lead", doneWhen: ["The build plan is ready"], review: false, after: ["s1"], taskId: null, stage: null, commit: null },
          ]
        : [{ id: "s1", title: b.title, goal: b.result, agentId: "lead", doneWhen: b.doneWhen, review: false, taskId: null, stage: null, commit: null }],
    ownerDecisions: [],
    doneWhen: b.doneWhen,
    costCapUsd: b.cap,
    status: "proposed",
    ownerNote: null,
    approvedBy: null,
    approvedAt: null,
    branch: "plan/e0000000",
    createdAt: new Date().toISOString(),
    stopped: null,
    costSoFarUsd: 0,
  };
}
