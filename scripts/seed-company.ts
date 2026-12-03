// Dev only: seeds a realistic two months of work into a SCRATCH copy of Weemuu's database, so
// Company's numbers (apps/crew-server/src/lean/company-numbers.ts) can be clicked through and
// checked by hand. It refuses unless it is given the database explicitly (--db) and that
// database's name ends in _scratch; it never reads .env, and it refuses under NODE_ENV=production.
//   node scripts/seed-company.ts --db postgres://localhost:5432/crew_company_scratch
// It adds one project (SEED), and uses the live team (adding Weemuus for the four ways it lacks):
// about 22 tasks shipped in the last 28 days and 15 in the 28 before, plans in steps, asks at
// work hours and a few on evenings and weekends, hand-ins (some sent back), two fix-ups, ask_agent
// threads to the Skeptic, design picks with options. Deterministic (a fixed seed).
import pg from "pg";

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const url = arg("--db");
if (process.env.NODE_ENV === "production") throw new Error("seed-company is for development only.");
if (!url || !/_scratch$/.test(new URL(url).pathname)) throw new Error("Give --db postgres://…/<name>_scratch: a scratch copy, never a real database.");

let seed = 7;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
const DAY = 86_400_000;
const HOUR = 3_600_000;
const now = Date.now();
/** A work-hours moment `days` ago (10:00–15:00 UTC), or an evening/weekend one when `late`. */
const when = (days: number, late = false) => {
  const d = new Date(now - days * DAY);
  d.setUTCHours(late ? 20 : 9 + Math.floor(rnd() * 6), Math.floor(rnd() * 60), 0, 0);
  while (!late && (d.getUTCDay() === 0 || d.getUTCDay() === 6)) d.setTime(d.getTime() - DAY);
  return d;
};

const pool = new pg.Pool({ connectionString: url });
const s = "lean";
const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await pool.query<T>(sql, args)).rows;

const WANT = [
  { role: "tech_lead", name: "Duuni", way: "finisher" },
  { role: "designer", name: "Feeni", way: "explorer" },
  { role: "engineer", name: "Formi", way: "maker" },
  { role: "tester", name: "Kooti", way: "skeptic" },
];
const team: Record<string, string> = {};
for (const w of WANT) {
  const have = (await q<{ id: string }>(`SELECT id FROM ${s}.agent WHERE stage <> 'gone' AND way = $1 ORDER BY created_at LIMIT 1`, [w.way]))[0];
  team[w.way] = have?.id ?? (await q<{ id: string }>(`INSERT INTO ${s}.agent (role, name, way, stage) VALUES ($1, $2, $3, 'live') RETURNING id`, [w.role, `${w.name} (seed)`, w.way]))[0]!.id;
}
const project = (await q<{ id: string }>(`INSERT INTO ${s}.project (name, key) VALUES ('Seed month', 'SEED') RETURNING id`))[0]!.id;

const TITLES = ["Export the scan as CSV", "Lens count chart", "Site list paging", "Dark map tiles", "Faster tide fetch", "Sign-in copy", "Vessel track colours", "Harbour search", "Weekly report email", "Offline sheet upload", "Map legend", "Count sheet OCR retry"];
const item = async (o: { kind: string; agent: string; chat?: string | null; ref?: string | null; created: Date; answered?: Date | null; state?: string; by?: string; payload?: unknown }) =>
  (
    await q<{ id: string }>(
      `INSERT INTO ${s}.item (kind, title, agent_id, chat_id, project_id, task_ref, payload, state, answer, answered_at, answered_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [o.kind, `${o.kind} (seed)`, o.agent, o.chat ?? null, project, o.ref ?? null, JSON.stringify(o.payload ?? {}), o.answered ? (o.state ?? "yes") : "open", o.answered ? JSON.stringify({ choice: o.state ?? "yes" }) : null, o.answered ?? null, o.answered ? (o.by ?? "owner") : null, o.created],
    )
  )[0]!.id;

let n = 0;
const ways = ["finisher", "explorer", "maker", "maker", "finisher", "explorer"];
const shipped: { ref: string; ended: Date }[] = [];
// Ends spread over the last 56 days: 22 in the last 28, 15 in the 28 before.
const ends = [...Array.from({ length: 22 }, () => 0.3 + rnd() * 27.5), ...Array.from({ length: 15 }, () => 28.5 + rnd() * 27)].sort((a, b) => b - a);
for (const endDays of ends) {
  n += 1;
  const ref = `SEED-${n}`;
  const way = pick(ways);
  const agent = team[way]!;
  const recent = endDays < 28;
  const length = 0.5 + rnd() * 4;
  const created = when(endDays + length);
  const ended = new Date(when(endDays).getTime());
  const chat = (await q<{ id: string }>(`INSERT INTO ${s}.chat (title, project_id, task_ref, created_at) VALUES ($1, $2, $3, $4) RETURNING id`, [`${ref} thread`, project, ref, created]))[0]!.id;
  const title = n === 30 || n === 33 ? `Fix ${shipped[shipped.length - 3]!.ref} after ship` : `${pick(TITLES)} (${n})`;
  const id = (await q<{ id: string }>(`INSERT INTO ${s}.task (ref, project_id, n, title, goal, agent_id, state, chat_id, created_at, updated_at, ended_at) VALUES ($1, $2, $3, $4, '', $5, 'done', $6, $7, $8, $8) RETURNING id`, [ref, project, n, title, agent, chat, created, ended]))[0]!.id;
  await q(`INSERT INTO ${s}.run (agent_id, kind, task_id, chat_id, started_at, ended_at, status) VALUES ($1, 'task', $2, $3, $4, $5, 'done')`, [agent, id, chat, new Date(created.getTime() + 2 * HOUR), new Date(ended.getTime() - HOUR)]);
  // A plan in steps for Finishers and Makers; the first one OK'd most of the time.
  if (way === "finisher" || way === "maker") {
    const firstNo = rnd() < (recent ? 0.15 : 0.35);
    for (const rev of firstNo ? [1, 2] : [1]) {
      const at = new Date(created.getTime() + rev * HOUR);
      const it = await item({ kind: "plan", agent, chat, ref, created: at, answered: new Date(at.getTime() + HOUR), state: rev === 1 && firstNo ? "no" : "yes" });
      const plan = (await q<{ id: string }>(`INSERT INTO ${s}.plan (task_id, revision, summary, agent_id, item_id, created_at) VALUES ($1, $2, 'Plan (seed)', $3, $4, $5) RETURNING id`, [id, rev, agent, it, at]))[0]!.id;
      await q(`INSERT INTO ${s}.step (plan_id, n, title) VALUES ($1, 1, 'Read the code'), ($1, 2, 'Build'), ($1, 3, 'Check')`, [plan]);
    }
  }
  // Design picks for Explorers.
  if (way === "explorer") {
    const opts = 2 + Math.floor(rnd() * 3);
    const at = new Date(created.getTime() + 3 * HOUR);
    await item({ kind: "design_pick", agent, chat, ref, created: at, answered: new Date(at.getTime() + HOUR), payload: { options: Array.from({ length: opts }, (_, k) => ({ id: `o${k}`, title: `Option ${k + 1}` })) } });
  }
  // Questions and access asks: fewer per task lately; some outside hours.
  const extra = recent ? (rnd() < 0.5 ? 0 : 1) : 1 + (rnd() < 0.5 ? 1 : 0);
  for (let k = 0; k < extra; k++) {
    const late = rnd() < (recent ? 0.08 : 0.15);
    const at = late ? when(endDays + length / 2, true) : new Date(created.getTime() + (4 + k) * HOUR);
    await item({ kind: rnd() < 0.7 ? "question" : "access", agent, chat, ref, created: at, answered: new Date(at.getTime() + 0.5 * HOUR), by: rnd() < 0.15 ? "lead" : "owner" });
  }
  // The Skeptic was asked on some tasks before the hand-in.
  const handIn = new Date(ended.getTime() - 2 * HOUR);
  if (way !== "skeptic" && rnd() < 0.45) await q(`INSERT INTO ${s}.chat (title, parent_chat_id, peer_agent_id, created_at) VALUES ('Check this (seed)', $1, $2, $3)`, [chat, team.skeptic, new Date(handIn.getTime() - 3 * HOUR)]);
  // Hand-ins: a few sent back first.
  if (rnd() < (recent ? 0.12 : 0.08)) await item({ kind: "ship", agent, chat, ref, created: new Date(handIn.getTime() - 6 * HOUR), answered: new Date(handIn.getTime() - 5 * HOUR), state: "no" });
  await item({ kind: "ship", agent, chat, ref, created: handIn, answered: ended });
  shipped.push({ ref, ended });
}
// Work in hand: one doing, two to do.
for (const [state, way] of [["doing", "maker"], ["todo", "explorer"], ["todo", "finisher"]] as const) {
  n += 1;
  await q(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`, [`SEED-${n}`, project, n, `${pick(TITLES)} (${n})`, team[way], state, when(1)]);
}
await q(`UPDATE ${s}.owner SET culture = '{learning,results}' WHERE cardinality(culture) = 0`);
console.log(`Seeded ${n} tasks (SEED-1…SEED-${n}) into ${new URL(url).pathname.slice(1)}.`);
await pool.end();
