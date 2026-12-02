// Weemuu, the example project (lean/example.ts, migration 111): made once per install once it is
// claimed, never again after the owner deletes or renames it; Off, no repo; its library is
// Weemuu's own from code (with the Weemuus); a Show description in the template, a done example
// task with a plan, steps and a hand-in, and its closed thread, all marked as an example.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDescription, type Facts } from "../describe/template.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createAccess } from "./access.ts";
import { createExample, EXAMPLE } from "./example.ts";
import { createLibrary, LibraryError } from "./library.ts";
import { createMadeOf } from "./made-of.ts";
import { createShow } from "./show.ts";

describe.skipIf(!testDatabaseUrl)("the example project (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  const q = async <T extends Record<string, unknown> = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await db.pool.query<T & Record<string, unknown>>(sql.replaceAll("$s", s), args)).rows;
  const claim = () => db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', 'hash')`);

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
  });
  afterEach(async () => {
    await db.drop();
  });

  it("waits until the install is claimed", async () => {
    expect((await createExample({ pool: db.pool, schema: s }).ensure()).did).toBe("not_claimed");
    // An owner row with no password (setup saved a step before a claim) isn't a claim either.
    await db.pool.query(`INSERT INTO ${s}.owner (id, name) VALUES (true, 'T')`);
    expect((await createExample({ pool: db.pool, schema: s }).ensure()).did).toBe("not_claimed");
    expect(await q("SELECT 1 FROM $s.project")).toHaveLength(0);
    expect(await q("SELECT 1 FROM $s.brand")).toHaveLength(0);
  });

  it("makes the Weemuu brand and project once the install is claimed: Off, no repo, Weemuu's library, an example task and thread", async () => {
    await claim();
    const r = await createExample({ pool: db.pool, schema: s }).ensure();
    expect(r.did).toBe("made");
    const [b] = await q<{ id: string; name: string; builtin: string; shared: string }>("SELECT id, name, builtin, shared FROM $s.brand");
    expect(b).toMatchObject({ name: "Weemuu", builtin: "weemuu" });
    const [p] = await q<{ id: string; name: string; brand_id: string; access: string; example: boolean; key: string; about: string }>("SELECT id, name, brand_id, access, example, key, about FROM $s.project");
    expect(p).toMatchObject({ id: r.projectId, name: "Weemuu", brand_id: b!.id, access: "off", example: true, key: "WEE" });
    expect(p!.about).toMatch(/example/i);
    expect(await q("SELECT 1 FROM $s.repo")).toHaveLength(0);
    expect((await q<{ kind: string }>("SELECT kind FROM $s.view WHERE project_id = $1", [p!.id])).map((v) => v.kind)).toEqual(["designs"]);
    // The Show description is in the template, as a Tech Lead's would be (no links, short, plain).
    const [d] = await q<{ text: unknown; written_at: Date | null }>("SELECT text, written_at FROM $s.project_description WHERE project_id = $1", [p!.id]);
    const facts: Facts = { project: { id: p!.id, name: "Weemuu", about: p!.about, brand: "Weemuu" }, readme: null, repos: [], servers: [], sites: [], parts: [], apis: [], databases: [], read: { at: null, files: 0 } };
    expect(readDescription(d!.text, facts)).toMatchObject({ ok: true });
    expect(d!.written_at).not.toBeNull();
    // The example task: done, nobody's, with a plan of steps and a hand-in with how to check it.
    const [t] = await q<{ id: string; ref: string; title: string; state: string; agent_id: string | null; chat_id: string }>("SELECT id, ref, title, state, agent_id, chat_id FROM $s.task");
    expect(t).toMatchObject({ ref: "WEE-1", state: "done", agent_id: null });
    expect(t!.title).toMatch(/^Example: /);
    const steps = await q<{ n: number; title: string }>("SELECT st.n, st.title FROM $s.step st JOIN $s.plan pl ON pl.id = st.plan_id WHERE pl.task_id = $1 ORDER BY st.n", [t!.id]);
    expect(steps.length).toBeGreaterThanOrEqual(4);
    const [h] = await q<{ report: { changed: string; howToCheck: string }; branch: string | null }>("SELECT report, branch FROM $s.hand_in WHERE task_id = $1", [t!.id]);
    expect(h!.branch).toBeNull();
    expect(h!.report.howToCheck).toBeTruthy();
    // Its thread: closed (read only), the project's, the task's, saying first that it is an example.
    const [c] = await q<{ id: string; title: string; project_id: string; task_ref: string; closed: boolean }>("SELECT id, title, project_id, task_ref, closed_at IS NOT NULL AS closed FROM $s.chat");
    expect(c).toMatchObject({ id: t!.chat_id, project_id: p!.id, task_ref: "WEE-1", closed: true });
    const msgs = await q<{ author: string; body: string }>("SELECT author, body FROM $s.message WHERE chat_id = $1 ORDER BY created_at, id", [c!.id]);
    expect(msgs[0]).toMatchObject({ author: "weemuu" });
    expect(msgs[0]!.body).toMatch(/example/i);
    expect(msgs.some((m) => m.author === "owner")).toBe(true);
    // Nothing ran, nothing waits.
    expect(await q("SELECT 1 FROM $s.run")).toHaveLength(0);
    expect(await q("SELECT 1 FROM $s.item")).toHaveLength(0);
    expect(await q("SELECT 1 FROM $s.chat_member")).toHaveLength(0);
    expect((await q<{ at: Date | null }>("SELECT example_at AS at FROM $s.owner"))[0]!.at).not.toBeNull();
    expect(await q("SELECT 1 FROM audit_event WHERE action = 'project.example'")).toHaveLength(1);
  });

  it("is made once: a second start, two at once, a rename and a delete never make it again", async () => {
    await claim();
    const ex = createExample({ pool: db.pool, schema: s });
    const both = await Promise.all([ex.ensure(), createExample({ pool: db.pool, schema: s }).ensure()]);
    expect(both.map((r) => r.did).sort()).toEqual(["done", "made"]);
    expect((await ex.ensure()).did).toBe("done");
    expect(await q("SELECT 1 FROM $s.project")).toHaveLength(1);
    expect(await q("SELECT 1 FROM $s.task")).toHaveLength(1);
    // The owner renames it: still one, never a second "Weemuu".
    await q("UPDATE $s.project SET name = 'Our look'");
    expect((await ex.ensure()).did).toBe("done");
    expect(await q("SELECT 1 FROM $s.project")).toHaveLength(1);
    // The owner deletes it and its brand: it stays gone.
    await q("DELETE FROM $s.task");
    await q("DELETE FROM $s.chat");
    await q("DELETE FROM $s.project");
    await q("DELETE FROM $s.brand");
    expect((await ex.ensure()).did).toBe("done");
    expect(await q("SELECT 1 FROM $s.project")).toHaveLength(0);
    expect(await q("SELECT 1 FROM $s.brand")).toHaveLength(0);
  });

  it("an install whose owner's password is in .env counts as claimed", async () => {
    const r = await createExample({ pool: db.pool, schema: s, claimedByEnv: true }).ensure();
    expect(r.did).toBe("made");
    expect((await q<{ at: Date | null }>("SELECT example_at AS at FROM $s.owner"))[0]!.at).not.toBeNull();
  });

  it("an install claimed before (no example yet) gets it once at start", async () => {
    await claim();
    await q("INSERT INTO $s.project (name, key) VALUES ('Photon Scan', 'PHO')");
    expect((await createExample({ pool: db.pool, schema: s }).ensure()).did).toBe("made");
    expect(await q("SELECT 1 FROM $s.project WHERE example")).toHaveLength(1);
  });

  it("takes another key when WEE is the owner's, and leaves the owner's project alone", async () => {
    await claim();
    await q("INSERT INTO $s.project (name, key) VALUES ('Weekly', 'WEE')");
    const r = await createExample({ pool: db.pool, schema: s }).ensure();
    const [p] = await q<{ key: string }>("SELECT key FROM $s.project WHERE id = $1", [r.projectId]);
    expect(p!.key).not.toBe("WEE");
    expect(p!.key).toMatch(/^[A-Z][A-Z0-9]{1,5}$/);
    expect((await q<{ ref: string }>("SELECT ref FROM $s.task"))[0]!.ref).toBe(`${p!.key}-1`);
    expect((await q<{ example: boolean }>("SELECT example FROM $s.project WHERE key = 'WEE'"))[0]!.example).toBe(false);
  });

  it("adopts a Weemuu project with no repo that is there already (the old default, imported), never a second", async () => {
    await claim();
    const bid = (await q<{ id: string }>("INSERT INTO $s.brand (name) VALUES ('Weemuu') RETURNING id"))[0]!.id;
    const pid = (await q<{ id: string }>("INSERT INTO $s.project (name, brand_id, access) VALUES ('Weemuu', $1, 'off') RETURNING id", [bid]))[0]!.id;
    const r = await createExample({ pool: db.pool, schema: s }).ensure();
    expect(r).toEqual({ did: "adopted", projectId: pid });
    expect(await q("SELECT 1 FROM $s.project")).toHaveLength(1);
    expect((await q<{ example: boolean }>("SELECT example FROM $s.project"))[0]!.example).toBe(true);
    expect((await q<{ builtin: string | null }>("SELECT builtin FROM $s.brand WHERE id = $1", [bid]))[0]!.builtin).toBe("weemuu");
    expect(await q("SELECT 1 FROM $s.view WHERE project_id = $1 AND kind = 'designs'", [pid])).toHaveLength(1);
  });

  it("the brand's library and the project's Design library are Weemuu's own, with the Weemuus; a member sees them only on the project", async () => {
    await claim();
    const r = await createExample({ pool: db.pool, schema: s }).ensure();
    const access = createAccess({ pool: db.pool, schema: s });
    const madeOf = createMadeOf({ pool: db.pool, schema: s, access });
    const library = createLibrary({ pool: db.pool, schema: s, madeOf });
    const [b] = await q<{ id: string }>("SELECT id FROM $s.brand");
    const lib = await library.library(b!.id);
    expect(lib.brand).toMatchObject({ id: b!.id, name: "Weemuu" });
    expect(lib.readOnly).toBe(true);
    expect(lib.items.filter((i) => i.section === "creatures").map((i) => i.title)).toEqual(expect.arrayContaining(["The brand Weemuu", "Duuni", "Feeni"]));
    expect(lib.items.some((i) => i.section === "colour")).toBe(true);
    const view = await madeOf.view(r.projectId!, "designs");
    expect(view.home?.brand.id).toBe(b!.id);
    expect(view.home?.items.length).toBe(lib.items.length);
    // A member not on the project doesn't see the brand's library; on it, she does.
    const m = (await q<{ id: string }>("INSERT INTO $s.member (role, name) VALUES ('member', 'Meri') RETURNING id"))[0]!.id;
    const who = { role: "member" as const, memberId: m };
    await expect(library.library(b!.id, who)).rejects.toBeInstanceOf(LibraryError);
    await q("INSERT INTO $s.project_person (project_id, member_id) VALUES ($1, $2)", [r.projectId, m]);
    expect((await library.library(b!.id, who)).items.length).toBe(lib.items.length);
  });

  it("Show says Weemuu wrote the example's description, not a Tech Lead", async () => {
    await claim();
    const r = await createExample({ pool: db.pool, schema: s }).ensure();
    const show = createShow({ pool: db.pool, schema: s, access: createAccess({ pool: db.pool, schema: s }), projects: { detail: async () => ({}) as never }, runClaude: null, runs: null, model: "haiku", timeoutMs: 1000 });
    const got = await show.show(r.projectId!);
    expect(got.description.description?.writer.name).toBe("Weemuu");
    expect(got.description.description?.text.what).toBe(EXAMPLE.description.what);
  });

  it("says plainly what it is", () => {
    expect(EXAMPLE.project.about).toMatch(/example/i);
    expect(EXAMPLE.task.title.startsWith("Example: ")).toBe(true);
  });
});
