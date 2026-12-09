// The design library (lean spec §1 library.html, §3 "Library"): a brand's library, its items
// addressed by id alone (/api/design-items/:id/…), pictures, Make real, comments, "Start from
// Weemuu's library" and "Read the repo again". Weemuu's own library (brand "weemuu") is served
// from code (packages/shared template-library.ts), read only: no seeded rows. The example's brand
// (brand.builtin 'weemuu', lean/example.ts) serves that same library under its own id and name.
// Send back and Make it a task come with the task model (parts 6 and 7): until then they say so.
// Who sees what: the owner every library and picture; a
// member or admin a brand's library only when they are on at least one of its projects, and in it
// the brand's own items and the items, projects and checks of the projects they are on, read only,
// with no asks (Needs you is the owner's). A picture likewise: a brand item's when they are on one
// of the brand's projects, a project item's when they are on that project. Anything else is not_found.
import { TEMPLATE_LIBRARY, templateItems } from "@workforce/shared/template-library";
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { atLeast, type Level } from "./access.ts";
import type { LeanItems } from "./items.ts";
import { OWNER, projectWhere, type Who } from "./who-may.ts";
import { DESIGN_SELECT, designItem, type DesignRow, type MadeOf, type ViewItem } from "./made-of.ts";
import type { Frames, Flow } from "./board-shape.ts";

/** What add_to_library adds: the picked direction of a board, and single items. */
export const TEAM_SECTIONS = ["rules", "colour", "type", "space", "icons", "voice", "components", "screens"] as const;
export type TeamItem = { section: (typeof TEAM_SECTIONS)[number]; title: string; about: string | null; facts: { label: string; value: string }[] };
const MAX_TEAM_ITEMS = 60;

/**
 * A board's direction as library items (pure): its colours and type, its words as rules, and its
 * screens. `direction` ("A") keeps only the screens whose title starts with it (A1, "A · Map"); the
 * frames are the board's whole look either way.
 */
export function boardItems(b: { ref: string; frames: Frames | null; flow: Flow | null }, direction: string | null): (TeamItem & { key: string })[] {
  const out: (TeamItem & { key: string })[] = [];
  for (const sec of b.frames?.sections ?? []) {
    if (sec.kind === "colours") for (const c of sec.items) out.push({ key: `colour:${c.name}`, section: "colour", title: c.name, about: c.where, facts: [{ label: "Value", value: c.value }, ...(c.where ? [{ label: "Where", value: c.where }] : [])] });
    else if (sec.kind === "type") for (const t of sec.items) out.push({ key: `type:${t.role}`, section: "type", title: `${t.role}: ${t.family}`, about: t.where, facts: [{ label: "Family", value: t.family }, { label: "Role", value: t.role }] });
    else if (sec.kind === "list") out.push({ key: `rules:${sec.id}`, section: "rules", title: sec.title, about: sec.items.map((x) => `- ${x}`).join("\n").slice(0, 4000), facts: [] });
    else out.push({ key: `rules:${sec.id}`, section: "rules", title: sec.title, about: sec.text.slice(0, 4000), facts: [] });
  }
  const pick = direction?.trim().toUpperCase() || null;
  for (const [n, sc] of (b.flow?.screens ?? []).entries()) {
    if (pick && !new RegExp(`^${pick.replace(/[^A-Z0-9]/g, "")}(?![A-Z])`, "i").test(sc.title.trim())) continue;
    out.push({ key: `screen:${n + 1}`, section: "screens", title: sc.title, about: sc.note, facts: [{ label: "Sketch", value: `${b.ref}, screen ${n + 1}` }] });
  }
  return out.slice(0, MAX_TEAM_ITEMS);
}

export const WEEMUU_BRAND = "weemuu";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_COMMENT = 4000;

export class LibraryError extends Error {
  readonly code: "not_found" | "bad_input" | "read_only" | "not_yet";
  constructor(code: LibraryError["code"], message?: string) {
    super(message ?? code);
    this.name = "LibraryError";
    this.code = code;
  }
}

export interface BrandLibrary {
  brand: { id: string; name: string; shared: string | null };
  /** Who keeps this design system (brand.keeper_id, lean/keeps.ts); null: no one. */
  keeper: { id: string; name: string } | null;
  checkedAt: string | null;
  refreshing: false;
  draftFrom: null;
  /** Pictures are served by item id now (GET /api/design-items/:id/picture): no project needed. */
  pictureProject: null;
  items: ViewItem[];
  projects: { id: string; name: string; adds: number; overrides: { itemId: string; by: string; title: string }[] }[];
  synced: { at: string; after: string | null } | null;
  designer: { id: string; name: string; role: string | null } | null;
  /** Waiting asks that belong to this library (so the page needn't read the whole queue). */
  asks: { id: string; title: string; kind: string }[];
  readOnly: boolean;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Weemuu's own library, from code. */
export function weemuuLibrary(brand: BrandLibrary["brand"] = { id: WEEMUU_BRAND, name: TEMPLATE_LIBRARY.name, shared: TEMPLATE_LIBRARY.sentence }): BrandLibrary {
  const at = new Date(0).toISOString();
  return {
    brand,
    keeper: null,
    checkedAt: null,
    refreshing: false,
    draftFrom: null,
    pictureProject: null,
    // The page orders a section by when each item was made: a millisecond apart keeps the template's order.
    items: templateItems().map((t, n) => ({
      id: `${WEEMUU_BRAND}-${t.slot}`,
      state: "real",
      kind: t.slot,
      title: t.title,
      about: t.note || null,
      from: "brand",
      by: null,
      createdAt: new Date(n).toISOString(),
      updatedAt: at,
      approvedAt: at,
      url: null,
      tasks: [],
      replaces: null,
      replacedBy: null,
      waitingForYou: false,
      facts: t.facts,
      versions: [],
      fromRepo: false,
      picture: false,
      pasted: false,
      projectId: null,
      section: t.section,
      overrides: null,
      unknown: [],
      preview: t.preview,
      origin: "template",
    })),
    projects: [],
    synced: null,
    designer: null,
    asks: [],
    readOnly: true,
  };
}

/** One item of a project's design system, as a run reads it (read_design_system). */
export interface DesignSystemItem {
  section: string | null;
  title: string;
  about: string | null;
  facts: { label: string; value: string }[];
}
export interface DesignSystem {
  brand: string;
  shared: string | null;
  items: DesignSystemItem[];
}

/** A run's design system in the system prompt, at most this many characters. */
export const DESIGN_SUMMARY_MAX = 1500;
const SECTION_NAMES: Record<string, string> = { rules: "Rules", logo: "Logo", colour: "Colours", type: "Type", space: "Space and motion", icons: "Icons", voice: "Voice", components: "Components", screens: "Screens", creatures: "Faces", sound: "Sound" };
// Rules first, in full: the owner's Never rules must survive the cap.
const SUMMARY_ORDER = ["rules", "colour", "type", "space", "components", "icons", "voice", "logo", "screens", "creatures", "sound"];
/** Sections that are Weemuu's own: never copied into a brand, never in a run's design system. */
const WEEMUU_ONLY = new Set<string>(["creatures", "sound"]);
const fact = (i: DesignSystemItem, label: string) => i.facts.find((f) => f.label === label)?.value ?? null;

/**
 * A short summary of a design system for a run's system prompt (Part B): the
 * brand, its rules in full, each other section's items with their value, and where the files
 * are; cut at `max` from the end, so the rules (first) are the last to go.
 */
export function designSummary(ds: DesignSystem, max = DESIGN_SUMMARY_MAX): string {
  const lines = [`${ds.brand}${ds.shared ? `: ${ds.shared}` : ""}`];
  const rank = (sec: string) => (SUMMARY_ORDER.includes(sec) ? SUMMARY_ORDER.indexOf(sec) : SUMMARY_ORDER.length);
  const sections = [...new Set(ds.items.map((i) => i.section ?? "other"))].sort((a, b) => rank(a) - rank(b));
  for (const sec of sections) {
    const its = ds.items.filter((i) => (i.section ?? "other") === sec);
    if (sec === "rules") {
      // A rule is its whole sentence, never just its title.
      const rule = (i: DesignSystemItem) => {
        const text = i.about ?? fact(i, "Value") ?? "";
        return `- ${text.toLowerCase().startsWith(i.title.toLowerCase()) ? text : `${i.title}: ${text}`}`;
      };
      lines.push(`${SECTION_NAMES.rules}:`, ...its.map(rule));
      continue;
    }
    const words = its.map((i) => {
      const v = fact(i, "Value");
      return v && v.length <= 60 && !v.includes("(") ? `${i.title} ${v}` : i.title;
    });
    lines.push(`${SECTION_NAMES[sec] ?? sec}: ${words.join("; ")}`);
  }
  // Files in the sections' order too, so the rules' and tokens' files come before the logo's pictures.
  const byRank = sections.flatMap((sec) => ds.items.filter((i) => (i.section ?? "other") === sec));
  const files = [...new Set(byRank.flatMap((i) => [fact(i, "Lives in"), fact(i, "File")]).filter((f): f is string => !!f).map((f) => f.replace(/^[a-z0-9_-]+:/i, "")))];
  // Where the files are comes last but is always kept: the sections above are cut to make room.
  const where = files.length ? `\nFiles: ${files.slice(0, 8).join(", ")}${files.length > 8 ? ", …" : ""}` : "";
  const body = lines.join("\n");
  const room = Math.max(0, max - where.length);
  const text = (body.length > room ? `${body.slice(0, room - 1)}…` : body) + where;
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function createLibrary(d: { pool: pg.Pool; schema: string; madeOf: Pick<MadeOf, "readDesign">; items?: Pick<LeanItems, "raise"> | null; now?: () => number }) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;

  async function tx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const out = await f(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
  const entry = (action: string, targetType: string, targetId: string, summary: string, details: Record<string, unknown>): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "owner",
    actorId: null,
    agentId: null,
    runId: null,
    taskId: null,
    action,
    targetType,
    targetId,
    summary: clip(summary, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });

  async function brand(brandId: string, who: Who = OWNER) {
    if (!UUID.test(brandId)) throw new LibraryError("not_found");
    const args: unknown[] = [brandId];
    const on = who.role === "owner" ? "true" : `EXISTS (SELECT 1 FROM ${s}.project p WHERE p.brand_id = b.id AND ${projectWhere(who, args, { schema: s, id: "p.id" })})`;
    const b = (await pool.query<{ id: string; name: string; shared: string | null; builtin: string | null }>(`SELECT b.id, b.name, b.shared, b.builtin FROM ${s}.brand b WHERE b.id = $1 AND ${on}`, args)).rows[0];
    if (!b) throw new LibraryError("not_found");
    return b;
  }

  async function item(itemId: string): Promise<DesignRow> {
    if (itemId.startsWith(`${WEEMUU_BRAND}-`)) throw new LibraryError("read_only", "Weemuu's own library can't be changed. Start your brand's library from it instead.");
    if (!UUID.test(itemId)) throw new LibraryError("not_found");
    const r = (await pool.query<DesignRow>(`${DESIGN_SELECT(s)} WHERE d.id = $1`, [itemId])).rows[0];
    if (!r) throw new LibraryError("not_found");
    return r;
  }

  return {
    /**
     * A project's design system, for its runs (the summary in the system prompt and the
     * read_design_system tool): its brand's items and the project's own, the project's own in
     * place of the brand items they override, retired ones left out. Null without a brand.
     */
    async designSystem(projectId: string): Promise<DesignSystem | null> {
      if (!UUID.test(projectId)) return null;
      const b = (await pool.query<{ id: string; name: string; shared: string | null; builtin: string | null }>(`SELECT b.id, b.name, b.shared, b.builtin FROM ${s}.project p JOIN ${s}.brand b ON b.id = p.brand_id WHERE p.id = $1`, [projectId])).rows[0];
      if (!b) return null;
      if (b.builtin === WEEMUU_BRAND) return { brand: b.name, shared: b.shared ?? TEMPLATE_LIBRARY.sentence, items: templateItems().filter((t) => !WEEMUU_ONLY.has(t.section)).map((t) => ({ section: t.section, title: t.title, about: t.note || null, facts: t.facts })) };
      const rows = (await pool.query<DesignRow>(`${DESIGN_SELECT(s)} WHERE (d.brand_id = $1 AND d.project_id IS NULL OR d.project_id = $2) AND d.state <> 'retired' ORDER BY d.section NULLS LAST, d.created_at, d.id`, [b.id, projectId])).rows;
      const replaced = new Set(rows.map((r) => r.overrides).filter(Boolean));
      return { brand: b.name, shared: b.shared, items: rows.filter((r) => !replaced.has(r.id)).map((r) => ({ section: r.section, title: r.title, about: r.about, facts: r.facts })) };
    },

    async library(brandId: string, who: Who = OWNER): Promise<BrandLibrary> {
      // Who keeps it (lean/keeps.ts): Weemuu's own library through the install's builtin brand.
      const keeperOf = async (where: string, args: unknown[]) =>
        (await pool.query<{ id: string; name: string }>(`SELECT a.id, a.name FROM ${s}.brand b JOIN ${s}.agent a ON a.id = b.keeper_id AND a.stage = 'live' WHERE ${where}`, args)).rows[0] ?? null;
      if (brandId === WEEMUU_BRAND) return { ...weemuuLibrary(), keeper: await keeperOf("b.builtin = 'weemuu'", []) };
      const b = await brand(brandId, who);
      const keeper = await keeperOf("b.id = $1", [b.id]);
      // The example's brand (migration 111): Weemuu's own library, under the brand's own name.
      if (b.builtin === WEEMUU_BRAND) return { ...weemuuLibrary({ id: b.id, name: b.name, shared: b.shared ?? TEMPLATE_LIBRARY.sentence }), keeper };
      const owner = who.role === "owner";
      // The brand's projects someone sees: every one for the owner, else the ones they are on.
      const args: unknown[] = [b.id];
      const mine = `(SELECT p.id FROM ${s}.project p WHERE p.brand_id = $1 AND ${projectWhere(who, args, { schema: s, id: "p.id" })})`;
      const [items, projects, synced, designer, asks] = await Promise.all([
        pool.query<DesignRow>(`${DESIGN_SELECT(s)} WHERE d.brand_id = $1 OR d.project_id IN ${mine} ORDER BY d.section NULLS LAST, d.created_at, d.id`, args),
        pool.query<{ id: string; name: string }>(`SELECT id, name FROM ${s}.project WHERE id IN ${mine} ORDER BY name, id`, args),
        pool.query<{ at: Date | null; after: string | null }>(`SELECT max(synced_at) AS at, (array_agg(synced_after ORDER BY synced_at DESC NULLS LAST))[1] AS after FROM ${s}.view WHERE kind = 'designs' AND project_id IN ${mine}`, args),
        pool.query<{ id: string; name: string; role: string }>(`SELECT id, name, role FROM ${s}.agent WHERE role = 'designer' AND stage = 'live' ORDER BY created_at LIMIT 1`),
        owner
          ? pool.query<{ id: string; title: string; kind: string }>(`SELECT id, title, kind FROM ${s}.item WHERE state IN ('open', 'undone') AND project_id IN (SELECT id FROM ${s}.project WHERE brand_id = $1) ORDER BY created_at`, [b.id])
          : Promise.resolve({ rows: [] as { id: string; title: string; kind: string }[] }),
      ]);
      const all = items.rows.map(designItem);
      const brandItems = all.filter((i) => !i.projectId);
      return {
        brand: b,
        keeper,
        checkedAt: null,
        refreshing: false,
        draftFrom: null,
        pictureProject: null,
        items: brandItems,
        projects: projects.rows.map((p) => {
          const own = all.filter((i) => i.projectId === p.id);
          return {
            id: p.id,
            name: p.name,
            adds: own.filter((i) => !i.overrides).length,
            overrides: own.filter((i) => i.overrides).map((i) => ({ itemId: i.overrides!, by: i.id, title: i.title })),
          };
        }),
        synced: synced.rows[0]?.at ? { at: synced.rows[0].at.toISOString(), after: synced.rows[0].after } : null,
        designer: designer.rows[0] ?? null,
        asks: asks.rows,
        // Read the repo again, Start from Weemuu's library, Make real and comments are the owner's.
        readOnly: !owner,
      };
    },

    /** Read the repo again: each of the brand's projects at Read or more; the others are left out and named. */
    async read(brandId: string): Promise<{ items: number; retired: number; files: number; skipped: string[] }> {
      const b = await brand(brandId);
      if (b.builtin) throw new LibraryError("read_only", "Weemuu's own library can't be changed.");
      const ps = (await pool.query<{ id: string; name: string; access: Level; repos: string }>(`SELECT p.id, p.name, p.access, (SELECT count(*) FROM ${s}.repo r WHERE r.project_id = p.id AND r.dir IS NOT NULL)::text AS repos FROM ${s}.project p WHERE p.brand_id = $1 ORDER BY p.name`, [b.id])).rows;
      let items = 0;
      let retired = 0;
      let files = 0;
      const skipped: string[] = [];
      for (const p of ps) {
        if (!atLeast(p.access, "read") || p.repos === "0") {
          skipped.push(p.name);
          continue;
        }
        const r = await d.madeOf.readDesign(p.id);
        items += r.items;
        retired += r.retired;
        files += r.files.length;
      }
      return { items, retired, files, skipped };
    },

    /**
     * add_to_library (a task run, at design and build): the picked direction of one of the task's
     * boards, and single items, as the project's own library items (origin keeper, by the agent),
     * so read_design_system gives the builders the picked design. The same item again (its board
     * and place, or its section and title) is brought up to date, not doubled. Logged as the agent's.
     */
    async fromTeam(projectId: string, agentId: string, o: { board?: { ref: string; frames: Frames | null; flow: Flow | null } | null; direction?: string | null; items?: TeamItem[] }): Promise<{ added: number; updated: number }> {
      if (!UUID.test(projectId) || !UUID.test(agentId)) throw new LibraryError("not_found");
      const all = [
        ...(o.board ? boardItems(o.board, o.direction ?? null).map((x) => ({ ...x, key: `board:${o.board!.ref}:${x.key}` })) : []),
        ...(o.items ?? []).map((x) => ({ ...x, key: `team:${x.section}:${x.title.toLowerCase()}` })),
      ].slice(0, MAX_TEAM_ITEMS);
      if (!all.length) throw new LibraryError("bad_input", "Nothing to add: name a board with a look or screens, or items.");
      return tx(async (c) => {
        let added = 0;
        let updated = 0;
        for (const x of all) {
          const r = await c.query<{ fresh: boolean }>(
            `INSERT INTO ${s}.design_item (project_id, section, kind, title, about, facts, state, origin, source_key, by_agent_id)
             VALUES ($1, $2, $3, $4, $5, $6, 'real', 'keeper', $7, $8)
             ON CONFLICT (project_id, source_key) WHERE project_id IS NOT NULL AND source_key IS NOT NULL
             DO UPDATE SET title = EXCLUDED.title, about = EXCLUDED.about, facts = EXCLUDED.facts, state = 'real', by_agent_id = EXCLUDED.by_agent_id, updated_at = now()
             RETURNING (xmax = 0) AS fresh`,
            [projectId, x.section, x.section === "screens" ? "screen" : x.section, clip(x.title, 300), x.about ? clip(x.about, 4000) : null, JSON.stringify(x.facts.slice(0, 20)), clip(x.key, 500), agentId],
          );
          if (r.rows[0]?.fresh) added++;
          else updated++;
        }
        const name = (await c.query<{ name: string }>(`SELECT name FROM ${s}.agent WHERE id = $1`, [agentId])).rows[0]?.name ?? "A Weemuu";
        await appendInTransaction(c, [{ ...entry("library.team_added", "project", projectId, `${name} added ${added} and updated ${updated} items in the project's design library${o.board ? ` from ${o.board.ref}${o.direction ? ` (${o.direction})` : ""}` : ""}`, { projectId, added, updated, board: o.board?.ref ?? null, direction: o.direction ?? null }), actorType: "agent", actorId: agentId, agentId }]);
        return { added, updated };
      });
    },

    /** "Start from Weemuu's library": copies what the brand lacks; creatures and sound stay Weemuu's own. */
    async copyTemplate(brandId: string): Promise<{ copied: number }> {
      const b = await brand(brandId);
      if (b.builtin) throw new LibraryError("read_only", "Weemuu's own library can't be changed.");
      return tx(async (c) => {
        let copied = 0;
        for (const [n, t] of templateItems().entries()) {
          if (WEEMUU_ONLY.has(t.section)) continue;
          const r = await c.query(
            `INSERT INTO ${s}.design_item (brand_id, section, kind, title, about, facts, preview, state, origin, source_key, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'real', 'template', $8, $9) ON CONFLICT DO NOTHING`,
            [b.id, t.section, t.slot, t.title, t.note || null, JSON.stringify(t.facts), JSON.stringify(t.preview), `template:${t.slot}`, new Date(now() + n)],
          );
          copied += r.rowCount ?? 0;
        }
        if (copied) await appendInTransaction(c, [entry("library.template_copied", "brand", b.id, `The owner started ${b.name}'s design library from Weemuu's library: ${copied} items`, { brandId: b.id, copied })]);
        return { copied };
      });
    },

    async picture(itemId: string, who: Who = OWNER): Promise<{ type: string; bytes: Buffer }> {
      if (!UUID.test(itemId)) throw new LibraryError("not_found");
      const args: unknown[] = [itemId];
      // A project item's picture goes by its project; a brand item's by any project of its brand.
      const on =
        who.role === "owner"
          ? "true"
          : `EXISTS (SELECT 1 FROM ${s}.design_item d JOIN ${s}.project p ON p.id = d.project_id OR (d.project_id IS NULL AND p.brand_id = d.brand_id) WHERE d.id = pic.item_id AND ${projectWhere(who, args, { schema: s, id: "p.id" })})`;
      const r = (await pool.query<{ type: string; bytes: Buffer }>(`SELECT pic.type, pic.bytes FROM ${s}.design_picture pic WHERE pic.item_id = $1 AND ${on}`, args)).rows[0];
      if (!r) throw new LibraryError("not_found");
      return r;
    },

    /** Make it the real one: the owner's press is the yes, so it is real at once; what it replaces retires. */
    async makeReal(itemId: string): Promise<{ state: "real" }> {
      const it = await item(itemId);
      await tx(async (c) => {
        await c.query(`UPDATE ${s}.design_item SET state = 'real', approved_at = $2, updated_at = now() WHERE id = $1`, [it.id, new Date(now())]);
        if (it.overrides) await c.query(`UPDATE ${s}.design_item SET state = 'retired', updated_at = now() WHERE id = $1 AND project_id IS NOT NULL`, [it.overrides]);
        await appendInTransaction(c, [entry("library.made_real", "design_item", it.id, `The owner made ${it.title} the real one`, { itemId: it.id, brandId: it.brand_id, projectId: it.project_id })]);
      });
      return { state: "real" };
    },

    async comments(itemId: string) {
      const it = await item(itemId);
      const rows = (await pool.query<{ id: string; body: string; created_at: Date; mentions: string[]; done: { action: string; at: string }[] }>(`SELECT id, body, created_at, mentions, done FROM ${s}.comment WHERE item_id = $1 ORDER BY created_at, id`, [it.id])).rows;
      const ids = [...new Set(rows.flatMap((r) => r.mentions))];
      const names = new Map((await pool.query<{ id: string; name: string }>(`SELECT id, name FROM ${s}.agent WHERE id = ANY($1::uuid[])`, [ids])).rows.map((a) => [a.id, a.name]));
      return {
        comments: rows.map((r) => {
          const back = (Array.isArray(r.done) ? r.done : []).filter((x) => x.action === "send_back").at(-1) as { itemId?: string } | undefined;
          return { id: r.id, body: r.body, at: r.created_at.toISOString(), mentions: r.mentions.filter((m) => names.has(m)).map((m) => ({ id: m, name: names.get(m)! })), done: back?.itemId ? { sentBack: back.itemId } : {} };
        }),
        // Send back goes to the Weemuu who made it (part 6, a comment item); Make it a task comes with Work (part 7).
        sendBack: it.by_id && d.items ? { taskName: it.by_name ?? "its maker", title: it.title } : null,
        lead: null,
      };
    },

    async comment(itemId: string, raw: unknown): Promise<{ id: string }> {
      const it = await item(itemId);
      const b = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : null;
      const body = typeof b?.body === "string" ? b.body.trim() : "";
      if (!body || body.length > MAX_COMMENT) throw new LibraryError("bad_input", "body");
      const mentions = b?.mentions === undefined ? [] : b.mentions;
      if (!Array.isArray(mentions) || mentions.length > 10 || mentions.some((m) => typeof m !== "string" || !UUID.test(m))) throw new LibraryError("bad_input", "mentions");
      return tx(async (c) => {
        const known = (await c.query<{ id: string }>(`SELECT id FROM ${s}.agent WHERE id = ANY($1::uuid[]) AND stage <> 'gone'`, [mentions])).rows.map((r) => r.id);
        const id = (await c.query<{ id: string }>(`INSERT INTO ${s}.comment (item_id, body, mentions) VALUES ($1, $2, $3) RETURNING id`, [it.id, body, known])).rows[0]!.id;
        await appendInTransaction(c, [entry("library.comment", "design_item", it.id, `The owner commented on ${it.title}`, { itemId: it.id, commentId: id, mentions: known })]);
        return { id };
      });
    },

    /**
     * Send back: the comment goes to the Weemuu who made the design, as a comment item (Needs
     * you's one table) the owner can undo. Make it a task comes with Work (part 7).
     */
    async commentAction(commentId: string, action: "send-back" | "task"): Promise<{ itemId: string }> {
      const c = UUID.test(commentId) ? (await pool.query<{ id: string; item_id: string; body: string }>(`SELECT id, item_id, body FROM ${s}.comment WHERE id = $1`, [commentId])).rows[0] : undefined;
      if (!c) throw new LibraryError("not_found");
      if (action === "task") throw new LibraryError("not_yet", "Making a comment a task comes with Work (part 7).");
      const it = await item(c.item_id);
      if (!it.by_id || !d.items) throw new LibraryError("read_only", "No Weemuu made this design, so there's no one to send it back to.");
      const sent = await d.items.raise({ kind: "comment", agentId: it.by_id, projectId: it.project_id, title: `Sent back: ${it.title}`, why: c.body, payload: { commentId: c.id, designItemId: it.id }, answered: true });
      await pool.query(`UPDATE ${s}.comment SET done = done || $2::jsonb WHERE id = $1`, [c.id, JSON.stringify([{ action: "send_back", at: new Date(now()).toISOString(), itemId: sent.id }])]);
      return { itemId: sent.id };
    },
  };
}

export type Library = ReturnType<typeof createLibrary>;
