// read_design_system: a run reads the design system of its own project only, read
// only; a project's own items stand in for the brand items they override; retired ones are left
// out; a run with no project, or a brand with nothing, gets none. The summary in the system
// prompt (designSummary) stays short.
import { TEMPLATE_LIBRARY, templateItems } from "@workforce/shared/template-library";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { promptParts } from "../runs/skills.ts";
import { runStore } from "../runs/store.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { createItems } from "./items.ts";
import { createLibrary, DESIGN_SUMMARY_MAX, designSummary } from "./library.ts";
import { taskToolRoutes } from "./task-tools.ts";
import { createWork } from "./work.ts";

describe("designSummary", () => {
  it("names the brand, each section's items with their value, and where the files are, in that order", () => {
    const text = designSummary({
      brand: "Photon",
      shared: "Calm and clear.",
      items: [
        { section: "type", title: "Text", about: null, facts: [{ label: "Value", value: "Inter · 400" }, { label: "Lives in", value: "photon:web/tokens.css" }] },
        { section: "colour", title: "Ink", about: null, facts: [{ label: "Value", value: "#151A16" }, { label: "Lives in", value: "photon:web/tokens.css" }] },
        { section: "components", title: "Button", about: "Pill, 48 px", facts: [{ label: "File", value: "web/button.ts" }] },
      ],
    });
    expect(text).toBe("Photon: Calm and clear.\nColours: Ink #151A16\nType: Text Inter · 400\nComponents: Button\nFiles: web/tokens.css, web/button.ts");
  });

  it("Weemuu's own: the owner's rules first and whole, the Never rule surviving the cap", () => {
    const ds = { brand: "Weemuu", shared: TEMPLATE_LIBRARY.sentence, items: templateItems().filter((t) => t.section !== "creatures").map((t) => ({ section: t.section, title: t.title, about: t.note || null, facts: t.facts })) };
    const text = designSummary(ds);
    expect(text.length).toBeLessThanOrEqual(DESIGN_SUMMARY_MAX);
    const never = TEMPLATE_LIBRARY.rules.find((r) => r.slot === "never")!.sentence;
    expect(text).toContain(never);
    for (const r of TEMPLATE_LIBRARY.rules) expect(text).toContain(r.sentence);
    expect(text).toMatch(/dark accent bar/);
    expect(text).toMatch(/\( or \] marker/);
    expect(text).toContain("#EDF0EC");
    expect(text).toContain("One hero per screen. At most one primary action.");
    // The rules come before every other section.
    expect(text.indexOf("Rules:")).toBeLessThan(text.indexOf("Colours:"));
    expect(text).toMatch(/\nFiles: packages\/shared\/src\/template-library\.ts, packages\/ui\/src\/tokens\.ts/);
  });

  it("keeps a brand's rules whole even when its other sections are far past the cap", () => {
    const items = [
      ...Array.from({ length: 200 }, (_, i) => ({ section: "colour", title: `Colour ${i}`, about: null, facts: [{ label: "Value", value: "#000000" }] })),
      { section: "rules", title: "Never", about: "Never a dark bar on the left edge.", facts: [] },
    ];
    const text = designSummary({ brand: "Big", shared: null, items });
    expect(text.length).toBe(DESIGN_SUMMARY_MAX);
    expect(text).toContain("Rules:\n- Never a dark bar on the left edge.\nColours:");
  });

  it("is cut at the cap", () => {
    const items = Array.from({ length: 200 }, (_, i) => ({ section: "colour", title: `Colour ${i}`, about: null, facts: [{ label: "Value", value: "#000000" }] }));
    const text = designSummary({ brand: "Big", shared: null, items });
    expect(text.length).toBe(DESIGN_SUMMARY_MAX);
    expect(text.endsWith("…")).toBe(true);
  });
});

describe.skipIf(!testDatabaseUrl)("read_design_system", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let token: string;
  let projectId: string | null;
  let mine: string;
  let other: string;
  const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;
  const library = () => createLibrary({ pool: db.pool, schema: s, madeOf: { readDesign: async () => Promise.reject(new Error("no")) } });

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const agent = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Feeni', 'live') RETURNING id`)).id!;
    const brand = (await one(`INSERT INTO ${s}.brand (name, shared) VALUES ('Photon', 'Calm and clear.') RETURNING id`)).id!;
    const otherBrand = (await one(`INSERT INTO ${s}.brand (name) VALUES ('Earth') RETURNING id`)).id!;
    mine = (await one(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ('Scan', 'PHS', $1) RETURNING id`, [brand])).id!;
    other = (await one(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ('Ledger', 'EGL', $1) RETURNING id`, [otherBrand])).id!;
    const ink = (await one(`INSERT INTO ${s}.design_item (brand_id, section, kind, title, facts, state, origin) VALUES ($1, 'colour', 'colour', 'Ink', '[{"label":"Value","value":"#151A16"}]', 'real', 'owner') RETURNING id`, [brand])).id!;
    await one(`INSERT INTO ${s}.design_item (brand_id, section, kind, title, state, origin) VALUES ($1, 'colour', 'colour', 'Old red', 'retired', 'owner') RETURNING id`, [brand]);
    await one(`INSERT INTO ${s}.design_item (project_id, section, kind, title, facts, state, overrides, origin) VALUES ($1, 'colour', 'colour', 'Scan ink', '[{"label":"Value","value":"#000000"}]', 'real', $2, 'owner') RETURNING id`, [mine, ink]);
    await one(`INSERT INTO ${s}.design_item (brand_id, section, kind, title, state, origin) VALUES ($1, 'colour', 'colour', 'Earth blue', 'real', 'owner') RETURNING id`, [otherBrand]);
    const store = await runStore(db.pool, s);
    const t = mintToken();
    token = t.token;
    await store.open({ agentId: agent, kind: "chat", cwd: "/x", model: "m", sessionId: "s1", tokenHash: t.hash });
    projectId = mine;
    const lib = library();
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [],
        lean: {
          routes: [],
          agentRoutes: taskToolRoutes({
            identify: runIdentity(store),
            work: createWork({ pool: db.pool, schema: s }),
            ship: { handIn: async () => Promise.reject(new Error("no")), close: async () => Promise.reject(new Error("no")) },
            items: createItems({ pool: db.pool, schema: s }),
            runContext: async () => ({ chatId: null, taskRef: null, projectId }),
            agentName: async () => "Feeni",
            designSystem: (id) => lib.designSystem(id),
          }),
          ownerPasswordHash: async () => "claimed",
        },
      }),
    );
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const read = async (body: unknown = {}, auth = `Bearer ${token}`) => {
    const r = await fetch(`${app.base}/api/agent/tools/read_design_system`, { method: "POST", headers: { "content-type": "application/json", authorization: auth }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  it("gives the run its own project's design system: the project's own item in place of the brand's, no retired ones", async () => {
    const got = await read();
    expect(got.status).toBe(200);
    expect(got.body.designSystem).toMatchObject({ brand: "Photon", shared: "Calm and clear." });
    expect(got.body.designSystem.items.map((i: { title: string }) => i.title)).toEqual(["Scan ink"]);
    expect(got.body.shown).toBe("Read the design system · 1 items");
  });

  it("never another project's, whatever the body names", async () => {
    const got = await read({ projectId: other });
    expect(got.body.designSystem.items.map((i: { title: string }) => i.title)).toEqual(["Scan ink"]);
  });

  it("gives none to a run with no project, and refuses a stranger", async () => {
    projectId = null;
    expect((await read()).body).toMatchObject({ designSystem: null, shown: "No design system yet" });
    expect((await read({}, "Bearer nope")).status).toBe(401);
  });

  it("a project without a brand has none; Weemuu's own library serves the example's brand", async () => {
    const bare = (await one(`INSERT INTO ${s}.project (name, key) VALUES ('Bare', 'BAR') RETURNING id`)).id!;
    expect(await library().designSystem(bare)).toBeNull();
    const ex = (await one(`INSERT INTO ${s}.brand (name, builtin) VALUES ('Example', 'weemuu') RETURNING id`)).id!;
    const exp = (await one(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ('Ex', 'EXA', $1) RETURNING id`, [ex])).id!;
    const ds = await library().designSystem(exp);
    expect(ds?.items.length).toBeGreaterThan(5);
    expect(ds?.items.some((i) => i.section === "creatures")).toBe(false);
    expect(designSummary(ds!).length).toBeLessThanOrEqual(DESIGN_SUMMARY_MAX);
    // What every run on it reads in its system prompt (runs/skills.ts promptParts): the Never rule, whole.
    const design = promptParts("", {}, [], { design: designSummary(ds!), designTool: true }).design;
    expect(design).toContain(TEMPLATE_LIBRARY.rules.find((r) => r.slot === "never")!.sentence);
    expect(design).toContain("read_design_system gives you all of it");
    // read_design_system gives the rest: the space tokens and the gaps.
    expect(ds?.items.find((i) => i.title === "Corners")?.facts).toContainEqual({ label: "Value", value: "8 · 14 · 16 · 999" });
  });
});
