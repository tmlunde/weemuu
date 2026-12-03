// Team's people, through createApp with members: the owner and admins see everyone;
// a member herself, the owner and whoever shares a project with her, and only the projects she may
// open; never an email. Everyone sets their own way (PUT /api/team/you), the owner's on lean.owner.
// Who's next counts the people with a way (team.ts hiring).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { createCompany } from "./company.ts";
import { createProjectPeople } from "./people.ts";
import { createLeanTeam } from "./team.ts";
import { teamPeopleRoutes } from "./team-people-routes.ts";

const ORIGIN = "http://127.0.0.1:5173";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

describe.skipIf(!testDatabaseUrl)("Team's people (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  const ids: Record<string, string> = {};
  const cookies = { owner: "", admin: "", member: "", kai: "" };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const one = async (sql: string, args: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, args)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.owner (id, name) VALUES (true, 'Ada') ON CONFLICT (id) DO UPDATE SET name = 'Ada'`);
    for (const [key, role, name] of [["owner", "owner", "Ada"], ["admin", "admin", "Aino"], ["member", "member", "Meri"], ["kai", "member", "Kai"]] as const)
      ids[key] = await one(`INSERT INTO ${s}.member (role, name, email) VALUES ($1, $2, $3) RETURNING id`, [role, name, `${name.toLowerCase()}@example.com`]);
    ids.gone = await one(`INSERT INTO ${s}.member (role, name, removed_at) VALUES ('member', 'Gone', now()) RETURNING id`);
    ids.p = await one(`INSERT INTO ${s}.project (name, key) VALUES ('Photon Scan', 'PHO') RETURNING id`);
    ids.q = await one(`INSERT INTO ${s}.project (name, key) VALUES ('Quay', 'QQ') RETURNING id`);
    // Meri and Kai on P; Aino and Kai on Q.
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2), ($1, $3), ($4, $5), ($4, $3)`, [ids.p, ids.member, ids.kai, ids.q, ids.admin]);
    const people = createProjectPeople({ pool: db.pool, schema: s });
    const sessions = createSessionStore();
    app = await listen(
      createApp({
        ownerPasswordHash: "set",
        sessions,
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: {
          routes: [...teamPeopleRoutes({ people, company: createCompany({ pool: db.pool, schema: s }), allowedOrigins: [ORIGIN] })],
          members: {
            who: async (id) => {
              const m = (await db.pool.query<{ role: "owner" | "admin" | "member"; name: string }>(`SELECT role, name FROM ${s}.member WHERE id = $1 AND removed_at IS NULL`, [id])).rows[0];
              return m ? { role: m.role, memberId: id, name: m.name } : null;
            },
            handoff: async () => ({ memberId: ids.member!, joined: false }),
            ownerId: async () => ids.owner!,
            inviteKey: async () => null,
            self: () => "http://127.0.0.1",
          },
        },
      }),
    );
    for (const k of ["owner", "admin", "member", "kai"] as const) cookies[k] = `crew_session=${(await sessions.create(ids[k]!)).token}`;
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const call = async (who: keyof typeof cookies, method: string, path: string, body?: unknown) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { cookie: cookies[who], origin: ORIGIN, "content-type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const names = (b: Body) => (b.people as { name: string }[]).map((p) => p.name);

  it("the owner and an admin see everyone, the owner first; a member herself, the owner and who shares a project; never an email or the removed", async () => {
    const o = await call("owner", "GET", "/api/team/people");
    expect(o.status).toBe(200);
    expect(names(o.body)).toEqual(["Ada", "Aino", "Kai", "Meri"]);
    expect(o.body.me).toEqual({ role: "owner", way: null });
    expect(o.body.people[0]).toEqual({ id: ids.owner, name: "Ada", role: "owner", way: null, projects: [], everyProject: true, you: true });
    expect(o.body.people.find((p: Body) => p.name === "Kai").projects).toEqual(["Photon Scan", "Quay"]);
    expect(JSON.stringify(o.body)).not.toMatch(/@example\.com|Gone/);
    expect(names((await call("admin", "GET", "/api/team/people")).body)).toEqual(["Ada", "Aino", "Kai", "Meri"]);

    const m = await call("member", "GET", "/api/team/people");
    expect(names(m.body)).toEqual(["Ada", "Kai", "Meri"]);
    expect(m.body.me).toEqual({ role: "member", way: null });
    expect(m.body.people.find((p: Body) => p.you).name).toBe("Meri");
    // Kai is on P and Q; Meri may open only P, so she sees only P on Kai's row.
    expect(m.body.people.find((p: Body) => p.name === "Kai").projects).toEqual(["Photon Scan"]);
    expect(JSON.stringify(m.body)).not.toMatch(/@example\.com|Aino|Quay/);
  });

  it("each sets their own way: a member's on her row, the owner's on lean.owner; a bad way is refused", async () => {
    const set = await call("member", "PUT", "/api/team/you", { way: "skeptic" });
    expect(set.status).toBe(200);
    expect(set.body.me.way).toBe("skeptic");
    expect((await db.pool.query(`SELECT way FROM ${s}.member WHERE id = $1`, [ids.member])).rows[0].way).toBe("skeptic");
    expect((await call("member", "PUT", "/api/team/you", { way: "boss" })).status).toBe(400);
    expect((await call("member", "PUT", "/api/team/you", { way: null })).body.me.way).toBeNull();
    await call("member", "PUT", "/api/team/you", { way: "skeptic" });

    const own = await call("owner", "PUT", "/api/team/you", { way: "explorer" });
    expect(own.status).toBe(200);
    expect(own.body.people[0]).toMatchObject({ name: "Ada", way: "explorer", you: true });
    expect((await db.pool.query(`SELECT way FROM ${s}.owner`)).rows[0].way).toBe("explorer");
    // Nobody else's row changed; Kai (on P and Q) sees Aino too, and Meri's way.
    const k = await call("kai", "GET", "/api/team/people");
    expect(k.body.people.map((p: Body) => [p.name, p.way])).toEqual([["Ada", "explorer"], ["Aino", null], ["Kai", null], ["Meri", "skeptic"]]);
    expect((await call("member", "GET", "/api/team/you")).status).toBe(403);
    expect((await call("owner", "GET", "/api/team/you")).status).toBe(405);
    expect((await call("member", "POST", "/api/team/people")).status).toBe(403);
  });

  it("Who's next counts the owner and the people with a way", async () => {
    const team = createLeanTeam({ pool: db.pool, schema: s, defaultModel: "claude-opus-5-5" } as Parameters<typeof createLeanTeam>[0]);
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('tech_lead', 'Duuni', 'live', 'finisher')`);
    await db.pool.query(`UPDATE ${s}.owner SET way = 'explorer'`);
    await db.pool.query(`UPDATE ${s}.member SET way = 'explorer' WHERE id = $1`, [ids.member]);
    const h = await team.hiring();
    expect(h.suggestion).toMatchObject({ role: "tester", way: "skeptic" });
    expect(h.suggestion!.why).toBe("You and Meri dream it up, and the others help. Nobody tries to break it before you see it.");
    await db.pool.query(`UPDATE ${s}.member SET way = 'skeptic' WHERE id = $1`, [ids.kai]);
    expect((await team.hiring()).suggestion!.role).not.toBe("tester");
  });
});
