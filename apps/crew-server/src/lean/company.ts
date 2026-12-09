// The Company page over lean.owner's culture and way (114), and what
// every run reads of it (runs/runner.ts company). Owner only, like every route not named in
// who-may.ts; each change is one transaction with its task-log line, before and after.
//   page       the owner's 0–2 styles, their own way, and the words (lean/culture.ts)
//   setCulture {styles: [..≤2]} of the eight
//   setYou     {way} of the four, or null
//   forRun     an agent's way, the culture, what it keeps, and its project's design system summary
// A Weemuu's own way changes through the team's one PATCH (lean/team.ts).
import type pg from "pg";
import { appendInTransaction } from "../tasklog/store.ts";
import { isStyle, isWay, MAX_STYLES, STYLE_WORDS, STYLES, tidyStyles, WAY_WORDS, WAYS, type Style, type Way } from "./culture.ts";
import { keptBy } from "./keeps.ts";
import { roleById } from "../roles.ts";
import { designSummary, type Library } from "./library.ts";
import { architectureSummary, type Explained } from "./architecture-note.ts";
import type { SiteRow } from "./made-of.ts";

export class CompanyError extends Error {
  readonly code: "bad_input";
  readonly field: string | null;
  constructor(code: CompanyError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "CompanyError";
    this.code = code;
    this.field = field;
  }
}

export interface CompanyPage {
  styles: Style[];
  you: Way | null;
  words: { styles: (typeof STYLE_WORDS)[Style][]; ways: (typeof WAY_WORDS)[Way][]; max: number };
}

/** What a run reads: lean/culture.ts and lean/library.ts make the prompt's words of it. */
export interface RunCompany {
  way: Way | null;
  culture: Style[];
  design: string | null;
  /** What the agent keeps (lean/keeps.ts), for its prompt's "You keep: …". */
  keeps: string[];
  /** How the project runs: the read's publishing, the owner's note and the keeper's explanation (lean/architecture-note.ts). */
  architecture?: string | null;
  /** What it keeps about the owner from coffee chats (lean/notes.ts forRun; C3). */
  ownerNotes?: string[];
  /** The team now: every live Weemuu, by name and role (runs/skills.ts teamPrompt). */
  team?: { name: string; role: string; me: boolean }[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createCompany(d: { pool: pg.Pool; schema: string; library?: Pick<Library, "designSystem"> | null; now?: () => number; notes?: ((agentId: string, projectId: string | null) => Promise<string[]>) | null }) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;

  async function read(c: Pick<pg.Pool, "query"> = pool): Promise<{ culture: Style[]; way: Way | null }> {
    const r = (await c.query<{ culture: string[]; way: string | null }>(`SELECT culture, way FROM ${s}.owner`)).rows[0];
    return { culture: tidyStyles(r?.culture ?? []), way: isWay(r?.way) ? r.way : null };
  }

  async function page(): Promise<CompanyPage> {
    const o = await read();
    return { styles: o.culture, you: o.way, words: { styles: STYLES.map((x) => STYLE_WORDS[x]), ways: WAYS.map((x) => WAY_WORDS[x]), max: MAX_STYLES } };
  }

  /** One column on the one owner row (made if missing), with its task-log line. */
  async function save(col: "culture" | "way", value: unknown, action: string, summary: string): Promise<CompanyPage> {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`INSERT INTO ${s}.owner (id) VALUES (true) ON CONFLICT (id) DO NOTHING`);
      const before = (await c.query<{ v: unknown }>(`SELECT ${col} AS v FROM ${s}.owner FOR UPDATE`)).rows[0]?.v ?? null;
      await c.query(`UPDATE ${s}.owner SET ${col} = $1, updated_at = $2`, [value, new Date(now())]);
      await appendInTransaction(c, [
        { at: new Date(now()).toISOString(), actorType: "owner", actorId: null, agentId: null, runId: null, taskId: null, action, targetType: "owner", targetId: "owner", summary: summary.slice(0, 300), details: { before, after: value }, decision: null, source: "crew", sourceId: null },
      ]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
    return page();
  }

  return {
    page,

    async setCulture(raw: unknown): Promise<CompanyPage> {
      const v = isObj(raw) ? raw.styles : undefined;
      if (!Array.isArray(v) || v.length > MAX_STYLES || !v.every(isStyle) || new Set(v).size !== v.length) throw new CompanyError("bad_input", "styles", `Pick at most ${MAX_STYLES} of the eight styles.`);
      const styles = v as Style[];
      const names = styles.map((x) => STYLE_WORDS[x].name).join(" and ");
      return save("culture", styles, "company.culture", styles.length ? `The owner made ${names} the culture` : "The owner cleared the culture");
    },

    async setYou(raw: unknown): Promise<CompanyPage> {
      const v = isObj(raw) ? raw.way : undefined;
      if (v !== null && !isWay(v)) throw new CompanyError("bad_input", "way", "A way is explorer, maker, finisher or skeptic.");
      return save("way", v, "company.you", v ? `The owner said they think like a ${WAY_WORDS[v].name}` : "The owner cleared their way of thinking");
    },

    /** For a run: its agent's way, the culture, and its project's design system (cut short). A failed part is left out. */
    async forRun(agentId: string, projectId: string | null): Promise<RunCompany> {
      const [o, a, ds, kept, arch, notes, live] = await Promise.all([
        read().catch(() => ({ culture: [] as Style[], way: null })),
        UUID.test(agentId) ? pool.query<{ way: string | null }>(`SELECT way FROM ${s}.agent WHERE id = $1`, [agentId]).then((r) => r.rows[0]?.way ?? null).catch(() => null) : Promise.resolve(null),
        projectId && d.library ? d.library.designSystem(projectId).catch(() => null) : Promise.resolve(null),
        keptBy(pool, s, agentId).catch(() => []),
        projectId && UUID.test(projectId)
          ? pool
              .query<{ site: SiteRow | null; owner_note: string | null; explained: Explained | null; branch: string | null }>(
                `SELECT v.site, v.owner_note, v.explained, (SELECT default_branch FROM ${s}.repo WHERE project_id = v.project_id ORDER BY position LIMIT 1) AS branch FROM ${s}.view v WHERE v.project_id = $1 AND v.kind = 'architecture'`,
                [projectId],
              )
              .then((r) => (r.rows[0] ? architectureSummary({ ...r.rows[0], branch: r.rows[0].site?.hosting?.branch ?? r.rows[0].branch }) : null))
              .catch(() => null)
          : Promise.resolve(null),
        // What it keeps about the owner (C3): a failed read adds none.
        d.notes ? d.notes(agentId, projectId).catch(() => [] as string[]) : Promise.resolve([] as string[]),
        pool.query<{ id: string; name: string; role: string }>(`SELECT id, name, role FROM ${s}.agent WHERE stage = 'live' ORDER BY created_at, id`).then((r) => r.rows).catch(() => []),
      ]);
      return { way: isWay(a) ? a : null, culture: o.culture, design: ds && ds.items.length ? designSummary(ds) : null, keeps: kept.map((k) => k.name), ...(arch ? { architecture: arch } : {}), ...(notes.length ? { ownerNotes: notes } : {}), ...(live.length ? { team: live.map((x) => ({ name: x.name, role: roleById(x.role)?.label ?? x.role, me: x.id === agentId })) } : {}) };
    },
  };
}

export type Company = ReturnType<typeof createCompany>;
