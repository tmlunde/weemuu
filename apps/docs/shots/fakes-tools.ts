// Tools, as apps/web/e2e/tools.e2e.ts fakes them (copied: that file is a spec, so it can't be
// imported): programs (kits) to install, and the tools each Weemuu has.
import { WORLD, type Page, type Route } from "./shoot.ts";
import { shellBody } from "../../web/e2e/shell-fixtures.ts";

// Duuni and Olli as WORLD has them, so their faces match the menu (the e2e spec uses face: null).
const [duuni, , olli] = WORLD.team;
const DUUNI = duuni.id;
const OLLI = olli.id;
const LESSON = "33333333-3333-4333-8333-333333333333";
const NOTES = "44444444-4444-4444-8444-444444444444";
const AGENTS = [
  { id: DUUNI, name: "Duuni", role: "tech_lead", roleLabel: "Tech Lead", face: duuni.face },
  { id: OLLI, name: "Olli", role: "ops", roleLabel: "Ops", face: olli.face },
];
type KitFake = { id: string; label: string; about: string; programs: string[]; version: string | null; state: string; needMb: number; sizeMb: number | null; progress: unknown; error: string | null; agents: { id: string; byRole: boolean }[]; roles: string[] };
type Fake = { lesson: string[]; notes: string[] | null; puts: unknown[]; posts: unknown[]; kits: KitFake[]; kitCalls: string[] };
const kit = (over: Partial<KitFake>): KitFake => ({ id: "jq", label: "jq and yq", about: "Reads and reshapes JSON and YAML.", programs: ["jq", "yq"], version: "1.8.1", state: "missing", needMb: 40, sizeMb: null, progress: null, error: null, agents: [], roles: [], ...over });
export const fresh = (): Fake => ({
  lesson: [],
  notes: null,
  puts: [],
  posts: [],
  kitCalls: [],
  kits: [
    kit({ id: "imagemagick", label: "ImageMagick", about: "Resizes, crops and combines pictures; contact sheets of design versions.", programs: ["magick"], version: "7.1.2", needMb: 170, roles: [] }),
    kit({ agents: [{ id: OLLI, byRole: true }], roles: ["Ops"], state: "installed", sizeMb: 38 }),
    kit({ id: "blender", label: "Blender", about: "3D scenes from a script.", programs: ["blender"], version: null, state: "unsupported", needMb: 1200 }),
  ],
});

export async function open(page: Page, f: Fake): Promise<void> {
  await page.route("**/api/**", (route: Route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const lesson = () => ({ id: LESSON, kind: "agent", name: "propose_lesson", label: "Propose a lesson", about: "Proposes something the team learned. It counts only after your yes on Lessons.", command: null, agents: f.lesson });
    const notes = () => ({ id: NOTES, kind: "mcp", name: "notes", label: "notes", about: "", command: "notes-mcp --read-only", agents: f.notes ?? [] });
    if (p === `/api/tools/${LESSON}/grants` && req.method() === "PUT") {
      const body = req.postDataJSON() as { agents: string[] };
      f.puts.push(body);
      f.lesson = body.agents;
      return json(200, { tool: lesson() });
    }
    if (p === "/api/tools" && req.method() === "POST") {
      const body = req.postDataJSON() as { agents: string[] };
      f.posts.push(body);
      f.notes = body.agents;
      return json(201, { tool: notes() });
    }
    if (p === `/api/tools/${NOTES}/remove`) {
      f.notes = null;
      return json(200, { ok: true });
    }
    if (p === "/api/tools") return json(200, { agents: AGENTS, tools: [lesson(), ...(f.notes ? [notes()] : [])] });
    const k = /^\/api\/kits\/([a-z-]+)\/(install|cancel|remove|agents)$/.exec(p);
    if (k) {
      const one = f.kits.find((x) => x.id === k[1])!;
      f.kitCalls.push(`${req.method()} ${k[2]} ${k[1]}`);
      if (k[2] === "install") Object.assign(one, { state: "installing", progress: { step: "Downloading ImageMagick", doneMb: 34, totalMb: 170 } });
      if (k[2] === "cancel") Object.assign(one, { state: "missing", progress: null });
      if (k[2] === "remove") Object.assign(one, { state: "missing", sizeMb: null });
      if (k[2] === "agents") one.agents = (req.postDataJSON() as { agents: string[] }).agents.map((id) => ({ id, byRole: false }));
      return json(k[2] === "install" ? 202 : 200, { kit: one });
    }
    if (p === "/api/kits") {
      const installing = f.kits.find((x) => x.state === "installing")?.id ?? null;
      return json(200, { platform: "linux-x64", installing, disk: { freeMb: 50_000, kitsMb: f.kits.reduce((n, x) => n + (x.sizeMb ?? 0), 0) }, agents: AGENTS, kits: f.kits });
    }
    if (p === "/api/shell") return json(200, shellBody(WORLD));
    return json(200, { items: [] });
  });
  await page.goto("/tools.html");
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

