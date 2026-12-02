// The Claude and readiness routes: owner only, fixed error codes, and wrong sign-in codes
// counted like wrong passwords.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp, type AppDeps } from "../app.ts";
import { hashPassword } from "../password.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { ClaudeSetupError } from "./claude-setup.ts";

const ORIGIN = "http://127.0.0.1:3290";
const HASH = await hashPassword("right horse battery", { cost: 1024 });
let app: Running;
let cookie: string;
let codes: string[];

async function start(over: Partial<AppDeps> = {}) {
  codes = [];
  app = await listen(
    createApp({
      ownerPasswordHash: HASH,
      sessions: createSessionStore(),
      cookieSecure: false,
      allowedOrigins: [ORIGIN],
      claudeSetup: {
        status: async (host) => ({
          installed: true,
          signedIn: false,
          plan: null,
          version: "2.1.179",
          minVersion: "2.1.327",
          tooOld: { version: "2.1.179", needs: "2.1.327" },
          install: { state: "idle", error: null },
          update: { state: "idle", error: null },
          signIn: { mode: "relay", terminalLine: `ssh -t deploy@${host} claude` },
          replacesOwnSignIn: false,
        }),
        install: async () => ({ install: { state: "running", error: null } }),
        update: async () => ({ update: { state: "running", error: null } }),
        login: async () => ({ url: "https://claude.com/cai/oauth/authorize?x=1" }),
        code: async (c) => {
          codes.push(String(c));
          if (c !== "good#s") throw new ClaudeSetupError("code_rejected");
          return { signedIn: true };
        },
      },
      readiness: async () => ({ memory: { availableMb: 1, totalMb: 2 }, roles: [] }),
      prepareServer: (() => {
        let running = false;
        return () => (running ? null : ((running = true), { prepare: { state: "running", error: null } }));
      })(),
      ...over,
    }),
  );
  const res = await fetch(app.base + "/api/session", { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: "right horse battery" }) });
  cookie = sessionCookie(res);
}
const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  fetch(app.base + path, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, cookie, ...headers }, body: JSON.stringify(body) });

beforeEach(() => start());
afterEach(() => app.close());

describe("the Claude routes", () => {
  it("are for the signed-in owner only", async () => {
    for (const path of ["/api/setup/claude", "/api/setup/readiness"]) expect((await fetch(app.base + path)).status, path).toBe(401);
    expect((await fetch(app.base + "/api/setup/claude/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await post("/api/setup/claude/login", {}, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("report status, start an install and a sign-in, and take a code", async () => {
    // Reached on this machine (a tunnel), the line can't name the server: it says so.
    const status = await (await fetch(app.base + "/api/setup/claude", { headers: { cookie } })).json();
    expect(status).toMatchObject({ signIn: { terminalLine: "ssh -t deploy@your-server claude" } });
    expect((await post("/api/setup/claude/install")).status).toBe(202);
    expect(await (await post("/api/setup/claude/update")).json()).toEqual({ update: { state: "running", error: null } });
    expect(await (await post("/api/setup/claude/login")).json()).toEqual({ url: "https://claude.com/cai/oauth/authorize?x=1" });
    expect(await (await post("/api/setup/claude/login/code", { code: "good#s" })).json()).toEqual({ signedIn: true });
    expect(await (await fetch(app.base + "/api/setup/readiness", { headers: { cookie } })).json()).toEqual({ memory: { availableMb: 1, totalMb: 2 }, roles: [] });
    expect(await (await post("/api/setup/readiness/prepare")).json()).toEqual({ prepare: { state: "running", error: null } });
    expect(await (await post("/api/setup/readiness/prepare")).json()).toEqual({ error: "preparing" });
  });

  it("map the step's errors to fixed codes", async () => {
    await app.close();
    const fail = (code: ConstructorParameters<typeof ClaudeSetupError>[0]) => async () => {
      throw Object.assign(new ClaudeSetupError(code), { terminalLine: "ssh -t deploy@h claude" });
    };
    await start({ claudeSetup: { status: fail("bad_input"), install: fail("installing"), update: fail("not_installed"), login: fail("signed_in"), code: fail("no_login") } });
    expect(await (await post("/api/setup/claude/update")).json()).toEqual({ error: "not_installed" });
    expect(await (await post("/api/setup/claude/login")).json()).toEqual({ error: "signed_in", signedIn: true });
    expect((await post("/api/setup/claude/install")).status).toBe(409);
    expect(await (await post("/api/setup/claude/login/code", { code: "x" })).json()).toEqual({ error: "no_login" });
    await app.close();
    await start({ claudeSetup: { status: fail("bad_input"), install: fail("root"), update: fail("updating"), login: fail("login_unavailable"), code: fail("bad_input") } });
    const res = await post("/api/setup/claude/login");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "login_unavailable", signIn: { mode: "terminal", line: "ssh -t deploy@h claude" } });
  });

  it("say no team line without an agent user, and have no team sign-in then", async () => {
    expect(await (await fetch(app.base + "/api/setup/claude", { headers: { cookie } })).json()).toMatchObject({ team: null });
    expect((await post("/api/setup/claude/team/login")).status).toBe(404);
    expect((await post("/api/setup/claude/team/login/code", { code: "good#s" })).status).toBe(404);
  });

  it("with an agent user: say whether the team is signed in, start its own sign-in and take its code, counted with Weemuu's", async () => {
    await app.close();
    const teamCodes: string[] = [];
    let signedIn = false;
    await start({
      claudeTeam: {
        status: async () => ({ installed: true, version: "2.1.334", signedIn, ranOut: false, installLine: null }),
        login: async () => ({ url: "https://claude.com/cai/oauth/authorize?team=1" }),
        code: async (c) => {
          teamCodes.push(String(c));
          if (c !== "team#s") throw new ClaudeSetupError("code_rejected");
          signedIn = true;
          return { signedIn: true };
        },
      },
    });
    expect(await (await fetch(app.base + "/api/setup/claude", { headers: { cookie } })).json()).toMatchObject({ signedIn: false, team: { signedIn: false, ranOut: false } });
    expect((await post("/api/setup/claude/team/login", {}, { origin: "https://evil.example" })).status).toBe(403);
    expect(await (await post("/api/setup/claude/team/login")).json()).toEqual({ url: "https://claude.com/cai/oauth/authorize?team=1" });
    expect((await post("/api/setup/claude/team/login/code", { code: "bad#s" })).status).toBe(400);
    expect(await (await post("/api/setup/claude/team/login/code", { code: "team#s" })).json()).toEqual({ signedIn: true });
    expect(teamCodes).toEqual(["bad#s", "team#s"]);
    expect(codes).toEqual([]);
    expect(await (await fetch(app.base + "/api/setup/claude", { headers: { cookie } })).json()).toMatchObject({ team: { signedIn: true } });
    for (let i = 0; i < 4; i++) await post("/api/setup/claude/login/code", { code: `bad${i}#s` });
    expect((await post("/api/setup/claude/team/login/code", { code: "team#s" })).status).toBe(429);
  });

  it("with an agent user whose Claude Code isn't installed: say so, with the one line to run, and no secret in it", async () => {
    await app.close();
    const line = "sudo -u weemuu-agent -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s 2.1.334'";
    await start({
      claudeTeam: {
        status: async () => ({ installed: false, version: null, signedIn: false, ranOut: false, installLine: line }),
        login: async () => ({ url: "https://claude.com/cai/oauth/authorize?team=1" }),
        code: async () => ({ signedIn: true }),
      },
    });
    const body = await (await fetch(app.base + "/api/setup/claude", { headers: { cookie } })).json();
    expect(body).toMatchObject({ team: { installed: false, version: null, signedIn: false, installLine: line } });
    expect(JSON.stringify(body.team)).not.toMatch(/token|key|password/i);
  });

  it("lock code tries after 5 rejected codes, and say when to try again", async () => {
    for (let i = 0; i < 5; i++) expect((await post("/api/setup/claude/login/code", { code: `bad${i}#s` })).status).toBe(400);
    const locked = await post("/api/setup/claude/login/code", { code: "good#s" });
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as { retryAfter: number }).retryAfter).toBeGreaterThan(0);
    expect(codes).toHaveLength(5);
  });
});
