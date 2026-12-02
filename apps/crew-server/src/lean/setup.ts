// First run (lean spec §1 setup, §2 owner): everything setup keeps is on the one
// lean.owner row (migration 088 + 090), never the settings table and never a Paperclip company.
//   state     GET /api/setup/state's shape (setup/first-run.ts), steps from owner.onboarding
//   address   the public address and the address step (setup/address.ts checks it, as before)
//   profile   You: the owner's name and what they do
//   company   Name your Weemuu: the team's name, its line and up to 3 goals (owner.goals)
//   plan      the share of the Claude plan the team may use (owner.plan; budgets move in part 8)
//   lead      the first Tech Lead joins as a lean.agent row (stage live, no trial), once Claude
//             is signed in; one there is already stays as it is
// Nothing here restarts the server: the restart was only for Paperclip's company id.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { roleById } from "../roles.ts";
import { wayFor } from "./culture.ts";

/** Onboarding's steps, in order (setup/first-run.ts ONBOARDING_STEPS). */
export const LEAN_STEPS = ["account", "name", "you", "claude", "github", "servers", "telegram"] as const;
type Step = (typeof LEAN_STEPS)[number];
/** The steps the page marks done itself (POST /api/setup/progress); the rest are the server's. */
const PAGE_STEPS = new Set(["address", "claude", "hires", "github", "servers", "telegram"]);
const PLANS = ["light", "normal", "heavy"] as const;
type Plan = (typeof PLANS)[number];
const MAX_GOALS = 3;

type Done = { doneAt: string; value?: string };
type OwnerRow = {
  name: string | null;
  role: string | null;
  public_url: string | null;
  goals: { id: string; title: string }[];
  onboarding: Record<string, Done>;
  team_name: string | null;
  team_about: string | null;
  plan: Plan | null;
};

export class LeanSetupError extends Error {
  readonly code: "bad_input" | "no_database" | "claude_signed_out" | "on_trial" | "not_first";
  constructor(code: LeanSetupError["code"], message?: string) {
    super(message ?? code);
    this.name = "LeanSetupError";
    this.code = code;
  }
}

const LEAD_WORDS: Record<"claude_signed_out" | "on_trial" | "not_first", string> = {
  claude_signed_out: "Claude isn't signed in yet.",
  on_trial: "Your Tech Lead is on a trial. Finish it in Hire.",
  not_first: "You had a Tech Lead before, so a new one starts with a trial. Hire one in Hire.",
};

/** One line of the owner's own words: trimmed, no line breaks, 1 to `max` characters (or empty when `empty`). */
function oneLine(v: unknown, max: number, empty = false): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  if (!s && !empty) return null;
  return s.length <= max && !/\p{Cc}/u.test(s) ? s : null;
}

export interface ClaudeState {
  installed: boolean;
  signedIn: boolean;
  ranOut?: boolean;
}

export interface LeanSetupDeps {
  pool: pg.Pool;
  schema: string;
  config: { publicUrl: string | null; setInEnv: { publicUrl: boolean; ownerPassword: boolean } };
  restart: { mode: "supervised" | "manual" };
  checkClaude: () => Promise<ClaudeState>;
  claudeTooOld?: () => Promise<{ version: string; needs: string } | null>;
  /** The shares of the plan as the page shows them (setup/plan-shares.ts). */
  plans: readonly unknown[];
  now?: () => number;
}

const CLAUDE_CACHE_MS = 30_000;

export function createLeanSetup(d: LeanSetupDeps) {
  const now = d.now ?? Date.now;
  const s = d.schema;
  let claude: { at: number; status: ClaudeState; tooOld: { version: string; needs: string } | null } | null = null;

  async function owner(): Promise<OwnerRow> {
    try {
      const r = await d.pool.query<OwnerRow>(`SELECT name, role, public_url, goals, onboarding, team_name, team_about, plan FROM ${s}.owner`);
      return r.rows[0] ?? { name: null, role: null, public_url: null, goals: [], onboarding: {}, team_name: null, team_about: null, plan: null };
    } catch {
      throw new LeanSetupError("no_database");
    }
  }

  /** Sets columns and marks steps done, on the one row (made if missing). */
  async function save(cols: Record<string, unknown>, steps: Record<string, Done> = {}): Promise<OwnerRow> {
    const names = Object.keys(cols);
    const args = [JSON.stringify(steps), new Date(now()), ...names.map((k) => cols[k])];
    const insertCols = ["id", "onboarding", "updated_at", ...names].join(", ");
    const insertVals = ["true", "$1::jsonb", "$2", ...names.map((_, i) => `$${i + 3}`)].join(", ");
    const sets = ["onboarding = owner.onboarding || $1::jsonb", "updated_at = $2", ...names.map((k, i) => `${k} = $${i + 3}`)].join(", ");
    await d.pool.query(`INSERT INTO ${s}.owner (${insertCols}) VALUES (${insertVals}) ON CONFLICT (id) DO UPDATE SET ${sets}`, args);
    return owner();
  }

  const done = (value?: string): Done => (value ? { doneAt: new Date(now()).toISOString(), value } : { doneAt: new Date(now()).toISOString() });
  const steps = (o: OwnerRow) => Object.fromEntries(LEAN_STEPS.map((k) => [k, o.onboarding[k] ?? null])) as Record<Step, Done | null>;

  async function claudeNow(fresh = false) {
    if (fresh || !claude || now() - claude.at >= CLAUDE_CACHE_MS) {
      const [status, tooOld] = await Promise.all([d.checkClaude(), d.claudeTooOld?.() ?? Promise.resolve(null)]);
      claude = { at: now(), status, tooOld };
    }
    return claude;
  }

  /** Normal until the owner picks a share: the page reads null as "the limits are broken". */
  const planOf = (o: OwnerRow): Plan => o.plan ?? "normal";

  function companyView(o: OwnerRow) {
    return {
      company: o.team_name ? { id: "team", name: o.team_name, description: o.team_about ?? "" } : null,
      goals: o.goals,
      plan: planOf(o),
      plans: d.plans,
    };
  }

  type Lead = { lead: { id: string; name: string; stage: string; agentId: string } | null };
  async function leadState(): Promise<Lead> {
    const r = await d.pool.query<{ id: string; name: string; stage: string }>(`SELECT id, name, stage FROM ${s}.agent WHERE role = 'tech_lead' AND stage <> 'gone' ORDER BY created_at LIMIT 1`);
    const l = r.rows[0];
    return { lead: l ? { id: l.id, name: l.name, stage: l.stage, agentId: l.id } : null };
  }

  return {
    /** Claude's state, checked at most every 30 s unless `fresh`. */
    async claude(fresh = false): Promise<ClaudeState> {
      return (await claudeNow(fresh)).status;
    },

    /** Throws no_database when Postgres can't be reached. */
    async ping(): Promise<void> {
      await owner();
    },

    async state(signedIn: boolean) {
      const o = await owner();
      const base = { claimed: true as const, signedIn, restart: d.restart.mode };
      if (!signedIn) return base;
      const c = await claudeNow();
      const st = steps(o);
      return {
        ...base,
        ownerName: o.name,
        steps: st,
        next: LEAN_STEPS.find((k) => !st[k]) ?? null,
        address: o.onboarding.address ?? null,
        setInEnv: { companyId: false, publicUrl: d.config.setInEnv.publicUrl, ownerPassword: d.config.setInEnv.ownerPassword },
        publicUrl: d.config.publicUrl ?? o.public_url,
        companyId: null,
        claude: { installed: c.status.installed, signedIn: c.status.signedIn, ranOut: c.status.ranOut === true, tooOld: c.tooOld },
      };
    },

    async markDone(body: unknown, value?: string) {
      const step = (body as { step?: unknown } | null)?.step;
      if (typeof step !== "string" || !PAGE_STEPS.has(step) || (body as { done?: unknown }).done !== true) throw new LeanSetupError("bad_input");
      const o = await save({}, { [step]: done(value) });
      return { steps: steps(o), address: o.onboarding.address ?? null };
    },

    async profile(): Promise<{ name: string | null; role: string | null }> {
      const o = await owner();
      return { name: o.name, role: o.role };
    },

    /** You: {name, role}. The name is needed (1 to 80 characters), the role may be empty. */
    async saveProfile(body: unknown): Promise<{ name: string; role: string | null }> {
      const b = (body ?? {}) as { name?: unknown; role?: unknown };
      const name = oneLine(b.name, 80);
      const role = b.role === undefined || b.role === null ? "" : oneLine(b.role, 80, true);
      if (!name || role === null) throw new LeanSetupError("bad_input");
      const o = await save({ name, role: role || null }, { you: done() });
      return { name: o.name!, role: o.role };
    },

    /** The address step with a domain: saved as the public address, applied by a restart. */
    async savePublicUrl(publicUrl: string): Promise<void> {
      await save({ public_url: publicUrl }, { address: done(publicUrl) });
    },

    /** There is no Paperclip company to adopt: never a restart. */
    async companySaved(): Promise<boolean> {
      return false;
    },

    async company() {
      return companyView(await owner());
    },

    /** Name your Weemuu (and Setup › Company): {name, description?, goals?, plan?}. */
    async saveCompany(body: unknown) {
      const b = (body ?? {}) as { name?: unknown; description?: unknown; goals?: unknown; plan?: unknown };
      const name = oneLine(b.name, 100);
      if (!name) throw new LeanSetupError("bad_input", "Give the team a name.");
      const cols: Record<string, unknown> = { team_name: name };
      if (b.description !== undefined) {
        if (typeof b.description !== "string" || b.description.length > 2000) throw new LeanSetupError("bad_input", "Say what the team does in up to 2000 characters.");
        cols.team_about = b.description.trim() || null;
      }
      if (b.goals !== undefined) {
        if (!Array.isArray(b.goals) || b.goals.length > MAX_GOALS) throw new LeanSetupError("bad_input", `Up to ${MAX_GOALS} goals.`);
        const goals = [];
        for (const g of b.goals as unknown[]) {
          const x = (g ?? {}) as { id?: unknown; title?: unknown };
          const title = oneLine(x.title, 200);
          if (!title) throw new LeanSetupError("bad_input", "Each goal needs a few words.");
          goals.push({ id: typeof x.id === "string" && /^[0-9a-f-]{36}$/.test(x.id) ? x.id : randomUUID(), title });
        }
        cols.goals = JSON.stringify(goals);
      }
      if (b.plan !== undefined && b.plan !== null && b.plan !== "custom") {
        if (!(PLANS as readonly unknown[]).includes(b.plan)) throw new LeanSetupError("bad_input", `Pick how much of your Claude plan the team may use: ${PLANS.join(", ")}`);
        cols.plan = b.plan;
      }
      return companyView(await save(cols, { name: done() }));
    },

    /** Claude's step: the team's share of the plan alone. */
    async savePlan(body: unknown) {
      const plan = (body as { plan?: unknown } | null)?.plan;
      if (!(PLANS as readonly unknown[]).includes(plan)) throw new LeanSetupError("bad_input", `Pick how much of your Claude plan the team may use: ${PLANS.join(", ")}`);
      const o = await save({ plan });
      return { plan: planOf(o), plans: d.plans };
    },

    lead: leadState,

    /** The first Tech Lead: a live lean.agent, no trial. One there is stays. */
    async joinLead(): Promise<Lead> {
      if (!(await claudeNow(true)).status.signedIn) throw new LeanSetupError("claude_signed_out", LEAD_WORDS.claude_signed_out);
      const all = (await d.pool.query<{ id: string; name: string; stage: string }>(`SELECT id, name, stage FROM ${s}.agent WHERE role = 'tech_lead' ORDER BY created_at`)).rows;
      const current = all.find((a) => a.stage !== "gone");
      if (current?.stage === "live") return { lead: { ...current, agentId: current.id } };
      if (current) throw new LeanSetupError("on_trial", LEAD_WORDS.on_trial);
      if (all.length) throw new LeanSetupError("not_first", LEAD_WORDS.not_first);
      const role = roleById("tech_lead")!;
      const name = "name" in role && typeof role.name === "string" ? role.name : "Duuni";
      const personality = ("personality" in role && typeof role.personality === "string" ? role.personality : "").replaceAll("{name}", name);
      const r = await d.pool.query<{ id: string; name: string; stage: string }>(
        `INSERT INTO ${s}.agent (role, name, personality, way, stage) VALUES ('tech_lead', $1, $2, $3, 'live') RETURNING id, name, stage`,
        [name, personality, wayFor("tech_lead")],
      );
      return { lead: { ...r.rows[0]!, agentId: r.rows[0]!.id } };
    },
  };
}

export type LeanSetup = ReturnType<typeof createLeanSetup>;
