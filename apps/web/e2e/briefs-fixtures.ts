// Three briefs answering one owner message (one fixed process, step 12, choice 22; the design
// board WeemuuProcess, section 2), as the server sends them: each brief's queue item, its record
// (GET /api/names/<name>) and its plan, and the project status that says, per item, the owner
// message it answers (`group`). `blocked`: PHO-23 rests on photon-camera, which Weemuu can't read.
export const GROUP = "a0000000-0000-4000-8000-000000000001";

type B = { name: string; title: string; result: string; why: string; waitsFor: { name: string; line: string }[]; sources: { n: number; kind: string; name: string; state: string }[] };

const sandbox = { n: 1, kind: "repo", name: "crew-sandbox", state: "read" };
export function briefs(blocked = false): B[] {
  return [
    { name: "PHO-23", title: "Filter the clip list by post", result: "On the clip list, a Post menu shows only that post's clips.", why: "It adds a new control on a screen.", waitsFor: [], sources: blocked ? [sandbox, { n: 2, kind: "repo", name: "photon-camera", state: "cant_read" }] : [sandbox] },
    { name: "PHO-24", title: "Export a site's clips as CSV", result: "A site's page has Download CSV; the file opens in Excel with one row per clip.", why: "It adds a new route.", waitsFor: [], sources: [sandbox] },
    { name: "PHO-25", title: "Email the weekly CSV to the site manager", result: "Every Monday at 07:00 the site manager gets last week's CSV.", why: "It adds a weekly job.", waitsFor: [{ name: "PHO-24", line: "It sends the file PHO-24 makes" }], sources: [sandbox] },
  ];
}

export const itemId = (i: number) => `e0000000-0000-4000-8000-0000000000c${i}`;
export const planId = (i: number) => `e0000000-0000-4000-8000-0000000000d${i}`;

export function queueItem(b: B, i: number, at: string) {
  return { id: itemId(i), kind: "plan" as const, agentId: "lead", taskId: null, paperclipApprovalId: null, title: `Brief ${b.name}: ${b.title}`, why: b.result, status: "waiting" as const, decidedBy: null, decidedAt: null, note: null, sourceId: `propose_plan:${planId(i)}`, createdAt: at, name: b.name };
}

export function record(b: B, i: number) {
  return {
    name: b.name,
    kind: "work",
    planId: planId(i),
    workItemId: `w-${b.name}`,
    taskId: null,
    of: null,
    project: { id: "scan", name: "Photon Scan" },
    who: { lead: "Duuni", feeni: "Feeni", kooti: "Kooti" },
    work: {
      item: { id: `w-${b.name}`, title: b.title, result: b.result, why: b.why, path: "full", phase: "brief", revision: 1, origin: "owner", leadAgentId: "lead", cast: { design: "agent:feeni", build: "agent:lead", verify: "agent:kooti", use: "agent:feeni" }, verifier: "agent:kooti" },
      sources: b.sources.map((s) => ({ ...s, projectId: null, withoutAt: null })),
      stages: [],
      current: "brief",
      plans: [{ id: planId(i), role: "design", status: "proposed", costCapUsd: 3, costSoFarUsd: 0, branch: "plan/x", approvedAt: null, steps: [] }],
      yeses: [],
      waiting: true,
      trail: [],
      github: null,
      change: null,
      waitsFor: b.waitsFor,
    },
  };
}

export function plan(b: B, i: number) {
  return {
    id: planId(i),
    companyId: "c1",
    leadAgentId: "lead",
    goal: `${b.title}. ${b.result}`,
    summary: b.why,
    steps: [
      { id: "s1", title: "Design it", goal: "Design", agentId: "feeni", doneWhen: ["Every journey drawn"], review: false, taskId: null, stage: null, commit: null },
      { id: "s2", title: "Draft the plan", goal: "Draft", agentId: "lead", doneWhen: ["The build plan is ready"], review: false, after: ["s1"], taskId: null, stage: null, commit: null },
    ],
    ownerDecisions: [],
    doneWhen: ["The design is handed in with every journey and state", "The build plan is ready for the owner's yes"],
    costCapUsd: 3,
    status: "proposed",
    ownerNote: null,
    approvedBy: null,
    approvedAt: null,
    branch: "plan/x",
    createdAt: new Date().toISOString(),
    stopped: null,
    costSoFarUsd: 0,
  };
}
