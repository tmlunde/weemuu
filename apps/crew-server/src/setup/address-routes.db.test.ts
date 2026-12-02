// Saving the public address: only one that answers as this Weemuu over https; it restarts
// crew-server and hands the owner a one-time token that signs them in on the new address.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createClaim, type Claim } from "../claim.ts";
import { loadConfig } from "../config.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { createHandoff, HANDOFF_TTL_MS } from "../handoff.ts";
import { leanClaim } from "../lean/claim.ts";
import { leanOwnerHash, leanPublicUrl } from "../lean/owner.ts";
import { createLeanSetup } from "../lean/setup.ts";
import { leanSchema } from "../runs/schema.ts";
import { createDbSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import type { AddressDeps } from "./address.ts";
import type { Restart } from "./restart.ts";

const OLD = "http://127.0.0.1:3290";
const NEW = "https://team.example.com";

describe.skipIf(!testDatabaseUrl)("the address step", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let claim: Claim;
  let app: Running;
  let cookie: string;
  let restarts = 0;
  let clock = Date.parse("2026-11-19T10:00:00Z");
  const now = () => clock;
  let probe: AddressDeps["probe"];
  let schema: string;

  async function start(env: Record<string, string> = {}) {
    // As main.ts does: the address setup saved (lean.owner) is the instance's.
    const config = loadConfig(env, { isBuilt: () => false, instance: { publicUrl: await leanPublicUrl(db.pool, schema) } });
    const restart: Restart = { mode: "supervised", request: () => void restarts++ };
    const firstRun = createLeanSetup({ pool: db.pool, schema, config: { publicUrl: config.setInEnv.publicUrl ? config.publicUrl : null, setInEnv: config.setInEnv }, restart, checkClaude: async () => ({ installed: true, signedIn: true }), plans: [] });
    const deps: AddressDeps = { resolve4: async () => ["203.0.113.24"], resolve6: async () => [], serverIps: async () => ({ ipv4: "203.0.113.24", ipv6: null, source: "echo" }), probe: (d) => probe(d), instanceId: "me", enableHttps: "sudo /home/deploy/.local/share/crew/bin/weemuu enable-https" };
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim,
        firstRun,
        restart,
        handoff: createHandoff({ pool: db.pool, now }),
        address: { deps, publicUrl: config.publicUrl, setInEnv: config.setInEnv.publicUrl, platform: "linux" },
        sessions: createDbSessionStore(db.pool, { now }),
        cookieSecure: false,
        allowedOrigins: config.allowedOrigins.concat(OLD),
        lean: { routes: [], ownerPasswordHash: leanOwnerHash(db.pool, schema), claim: leanClaim(db.pool, schema, now) },
        now,
      }),
    );
  }
  const call = (method: string, path: string, body?: unknown, origin = OLD, withCookie = true) =>
    fetch(app.base + path, { method, headers: { "content-type": "application/json", origin, ...(withCookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

  beforeEach(async () => {
    restarts = 0;
    probe = async () => ({ instance: "me" });
    db = await freshSchema();
    schema = await leanSchema(db.pool);
    claim = await createClaim({ pool: db.pool, now });
    await start();
    const res = await call("POST", "/api/setup/claim", { code: (await claim.issue()).code, name: "Kari", password: "a long enough password" }, OLD, false);
    cookie = sessionCookie(res);
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });

  it("reports how the owner got here, and checks a domain", async () => {
    expect(await (await call("GET", "/api/setup/address")).json()).toMatchObject({ reachedAs: "tunnel", https: false, platform: "linux", publicUrl: null, setInEnv: false });
    expect(await (await call("GET", "/api/setup/address/check?domain=Team.Example.com")).json()).toMatchObject({ domain: "team.example.com", pointsHere: true, https: { ok: true } });
    expect((await call("GET", "/api/setup/address/check?domain=203.0.113.24")).status).toBe(400);
    expect((await call("GET", "/api/setup/address", undefined, OLD, false)).status).toBe(401);
  });

  it("saves an https address, restarts, and the handoff signs the owner in on it once", async () => {
    const res = await call("POST", "/api/setup/address", { publicUrl: "https://team.example.com/" });
    expect(res.status).toBe(202);
    const body = (await res.json()) as { publicUrl: string; continueUrl: string; restart: unknown };
    expect(body.publicUrl).toBe(NEW);
    expect(body.restart).toEqual({ restarting: true });
    expect(body.continueUrl).toMatch(/^https:\/\/team\.example\.com\/setup\.html#handoff=[A-Za-z0-9_-]{43}$/);
    await new Promise((r) => setTimeout(r, 50));
    expect(restarts).toBe(1);
    expect((await db.pool.query(`SELECT public_url, onboarding->'address'->>'value' AS value FROM ${schema}.owner`)).rows[0]).toEqual({ public_url: NEW, value: NEW });
    expect(JSON.stringify((await db.pool.query("SELECT * FROM handoff_token")).rows)).not.toContain(body.continueUrl.split("#handoff=")[1]!);

    // The next start: the new origin is allowed and the cookie is secure.
    await app.close();
    await start();
    const token = body.continueUrl.split("#handoff=")[1]!;
    const first = await call("POST", "/api/setup/handoff", { token }, NEW, false);
    expect(first.status).toBe(200);
    const newCookie = sessionCookie(first);
    expect((await fetch(app.base + "/api/session", { headers: { cookie: newCookie } })).status).toBe(200);
    expect(await (await call("POST", "/api/setup/handoff", { token }, NEW, false)).json()).toEqual({ error: "handoff_invalid" });
  });

  it("refuses an address that doesn't answer as this Weemuu, and one set in .env", async () => {
    probe = async () => ({ error: "no_answer" });
    const res = await call("POST", "/api/setup/address", { publicUrl: NEW });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "https_not_ready", https: { ok: false, error: "no_answer" } });
    for (const bad of ["http://team.example.com", "https://team.example.com/app", "https://203.0.113.24", "nonsense"]) {
      expect((await call("POST", "/api/setup/address", { publicUrl: bad })).status, bad).toBe(400);
    }
    expect(restarts).toBe(0);
    await app.close();
    await start({ CREW_PUBLIC_URL: "https://env.example.com" });
    expect((await call("POST", "/api/setup/address", { publicUrl: NEW }, "https://env.example.com")).status).toBe(409);
  });

  it("keeps the IP without a restart", async () => {
    const res = await call("POST", "/api/setup/address", { keepIp: true });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { address: { value: string } }).address.value).toBe("ip");
    expect(restarts).toBe(0);
  });

  it("refuses an expired handoff, and counts bad ones toward the lockout", async () => {
    const handoff = createHandoff({ pool: db.pool, now });
    const token = await handoff.issue();
    clock += HANDOFF_TTL_MS;
    expect((await call("POST", "/api/setup/handoff", { token }, OLD, false)).status).toBe(401);
    for (let i = 0; i < 4; i++) await call("POST", "/api/setup/handoff", { token: "x".repeat(43) }, OLD, false);
    expect((await call("POST", "/api/setup/handoff", { token: await handoff.issue() }, OLD, false)).status).toBe(429);
  });
});
