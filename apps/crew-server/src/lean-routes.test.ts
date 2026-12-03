// The routes app.ts tries (src/lean/): only past the sign-in check, in order, and a path none
// answers is a 404. The shell's reads are faked here; lean/shell.db.test.ts covers the real ones.
import { afterEach, describe, expect, it } from "vitest";
import { createApp, type AppDeps } from "./app.ts";
import { HttpError, handled, NEXT, sendJson, type PlainRoute } from "./http-core.ts";
import { leanRoutes, type LeanDeps } from "./lean/routes.ts";
import { hashPassword } from "./password.ts";
import { createSessionStore } from "./sessions.ts";
import { listen, sessionCookie, type Running } from "./test-helpers.ts";

const PASSWORD = "lean routes test password";
const HASH = await hashPassword(PASSWORD, { cost: 1024 });
const ORIGIN = "http://127.0.0.1:5173";

let app: Running;
let cookie: string;

async function start(over: Partial<AppDeps> = {}) {
  app = await listen(createApp({ ownerPasswordHash: HASH, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], ...over }));
  const res = await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
  cookie = sessionCookie(res);
}
afterEach(() => app.close());

/** A lean route for a path an old handler has (/api/team). */
const leanTeam: PlainRoute = (req, res, path) =>
  handled(async () => {
    if (path !== "/api/team") return NEXT;
    if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
    return sendJson(res, 200, { lean: true });
  });

const shell: LeanDeps["shell"] = {
  shell: async () => ({ brands: [], projects: [], waiting: 0, lessonWaits: false, team: [], leadId: null, mapWaiting: null, rulesOff: 0 }),
  home: async () => ({ needs: [], team: [], projects: [], setup: null, readiness: null, coffee: null, weather: null }),
  names: async () => ({ entries: [], keys: [] }),
};

describe("the routes", () => {
  it("answer their own paths; any other path is a 404, the old Paperclip-era ones too", async () => {
    await start({ lean: { routes: [leanTeam] } });
    expect(await (await fetch(`${app.base}/api/team`, { headers: { cookie } })).json()).toEqual({ lean: true });
    for (const p of ["/api/usage", "/api/queue", "/api/paperclip/status", "/api/agent/tools/close_task"]) expect((await fetch(`${app.base}${p}`, { headers: { cookie } })).status, p).toBe(404);
  });

  it("are for a signed-in session only", async () => {
    await start({ lean: { routes: [leanTeam, ...leanRoutes({ shell })] } });
    for (const p of ["/api/team", "/api/shell", "/api/home", "/api/names"]) expect((await fetch(`${app.base}${p}`)).status, p).toBe(401);
  });
});

describe("part 1's lean routes", () => {
  it("GET /api/shell, /api/home and /api/names answer from the shell; other methods are 405", async () => {
    await start({ lean: { routes: leanRoutes({ shell }) } });
    expect(await (await fetch(`${app.base}/api/shell`, { headers: { cookie } })).json()).toMatchObject({ brands: [], waiting: 0, leadId: null });
    expect(await (await fetch(`${app.base}/api/home`, { headers: { cookie } })).json()).toMatchObject({ needs: [], projects: [] });
    expect(await (await fetch(`${app.base}/api/names`, { headers: { cookie } })).json()).toEqual({ entries: [], keys: [] });
    for (const p of ["/api/shell", "/api/home", "/api/names"]) expect((await fetch(`${app.base}${p}`, { method: "POST", headers: { cookie, origin: ORIGIN } })).status, p).toBe(405);
  });

  it("GET /api/names?task= or ?plan= (an old link's id) is a 404: a task is found by its ref", async () => {
    await start({ lean: { routes: leanRoutes({ shell }) } });
    expect((await fetch(`${app.base}/api/names?task=t1`, { headers: { cookie } })).status).toBe(404);
    expect((await fetch(`${app.base}/api/names?plan=p1`, { headers: { cookie } })).status).toBe(404);
  });

  it("a failed read is a plain 500 with no text", async () => {
    await start({ lean: { routes: leanRoutes({ shell: { ...shell, shell: () => Promise.reject(new Error("relation does not exist")) } }) } });
    const res = await fetch(`${app.base}/api/shell`, { headers: { cookie } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal" });
  });
});
