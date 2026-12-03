// Read the repo again from a project's own design library (lean/design-read-routes.ts), over a
// static site whose CSS is all in its pages' <style> (spaces/fixtures/ember-grill) plus a font file
// it ships: the palette, both fonts, the wordmark, the favicon and share image kept as pictures,
// the font file served back as a font. Clone faked (a local git repo); nothing leaves this machine.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createAccess } from "./access.ts";
import { designReadRoutes } from "./design-read-routes.ts";
import { createItems } from "./items.ts";
import { createLibrary } from "./library.ts";
import { createMadeOf } from "./made-of.ts";
import { leanOwnerHash } from "./owner.ts";
import { createProjectPeople } from "./people.ts";
import { projectRoutes } from "./project-routes.ts";
import { createLeanProjects, type LeanProjects } from "./projects.ts";
import type { Show } from "./show.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("Read the repo again from a project's design library", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let repoDir: string;
  let app: Running;
  let cookie: string;
  let projects: LeanProjects;
  let gh: string;
  const git = (...a: string[]) => execFileSync("git", ["-C", repoDir, "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...a], { stdio: "ignore" });

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "lean-dread-"));
    repoDir = join(dir, "ember");
    cpSync(join(import.meta.dirname, "..", "spaces", "fixtures", "ember-grill"), repoDir, { recursive: true });
    git("init", "-q", "-b", "main");
    git("add", ".");
    git("commit", "-q", "-m", "first");
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    gh = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'github_token', 'github_token', 'GitHub', 'v1.000000000000.x') RETURNING id`)).rows[0].id;
    const access = createAccess({ pool: db.pool, schema: s });
    const madeOf = createMadeOf({ pool: db.pool, schema: s, access });
    const library = createLibrary({ pool: db.pool, schema: s, madeOf, items: createItems({ pool: db.pool, schema: s }) });
    // The first read happens without the design library (as an older Weemuu's read did).
    projects = createLeanProjects({ pool: db.pool, schema: s, access, clone: async () => ({ ok: true, dir: repoDir }), scan: async () => ({ designFiles: 0 }), isGithub: async (id) => id === gh });
    const routes = [
      ...designReadRoutes({ madeOf, allowedOrigins: [ORIGIN] }),
      ...projectRoutes({ projects, people: createProjectPeople({ pool: db.pool, schema: s }), madeOf, library, show: {} as Show, allowedOrigins: [ORIGIN] }),
    ];
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const get = async (path: string) => fetch(`${app.base}${path}`, { headers: { cookie } });
  const send = async (path: string, method: string, body?: unknown, origin = ORIGIN) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { "content-type": "application/json", cookie, origin }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("reads colours, fonts and the wordmark into the project's library, keeps pictures and serves a font file back as a font", async () => {
    // A font the site ships, beside its Google Fonts.
    mkdirSync(join(repoDir, "fonts"));
    writeFileSync(join(repoDir, "fonts", "house.woff2"), Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(60)]));
    writeFileSync(join(repoDir, "fonts.css"), "@font-face { font-family: 'House Serif'; src: url('fonts/house.woff2') format('woff2'); }\n");
    git("add", ".");
    git("commit", "-q", "-m", "font");
    const made = await send("/api/projects", "POST", { connectionId: gh, repos: ["someone/ember-grill"], name: "Ember Grill" });
    expect(made.status).toBe(201);
    const pid = made.body.projectId as string;
    await projects.settled(pid);
    const before = (await (await get(`/api/projects/${pid}/made-of?view=designs`)).json()) as Body;
    expect(before.items).toEqual([]);

    expect((await send(`/api/projects/${pid}/library/read`, "POST", undefined, "http://evil.example")).status).toBe(403);
    const read = await send(`/api/projects/${pid}/library/read`, "POST");
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ files: 3, partial: false });

    const items = ((await (await get(`/api/projects/${pid}/made-of?view=designs`)).json()) as Body).items as Body[];
    const titles = (sec: string) => items.filter((i) => i.section === sec).map((i) => i.title);
    expect(titles("colour")).toEqual(["Bone", "Brass", "Hairline", "Coal", "Smoke", "Ash", "Ember"]);
    expect(titles("type")).toEqual(["Fraunces", "Zen Kaku Gothic New", "House Serif"]);
    expect(titles("logo")).toEqual(["Wordmark", "Favicon", "Share image"]);
    expect(items.filter((i) => i.section === "logo").map((i) => i.picture)).toEqual([false, true, true]);

    const house = items.find((i) => i.title === "House Serif")!;
    expect(house.picture).toBe(true);
    const font = await get(`/api/design-items/${house.id}/picture`);
    expect(font.headers.get("content-type")).toBe("font/woff2");
    expect(Buffer.from(await font.arrayBuffer()).subarray(0, 4).toString("latin1")).toBe("wOF2");

    // Reading again keeps the items (same ids).
    const ids = items.map((i) => i.id).sort();
    expect((await send(`/api/projects/${pid}/library/read`, "POST")).body).toMatchObject({ retired: 0 });
    const again = ((await (await get(`/api/projects/${pid}/made-of?view=designs`)).json()) as Body).items as Body[];
    expect(again.map((i) => i.id).sort()).toEqual(ids);
  });

  it("is the owner's, for a project that exists", async () => {
    expect((await send(`/api/projects/00000000-0000-4000-8000-000000000000/library/read`, "POST")).status).toBe(404);
    expect((await fetch(`${app.base}/api/projects/00000000-0000-4000-8000-000000000000/library/read`, { method: "POST", headers: { origin: ORIGIN } })).status).toBe(401);
  });
});
