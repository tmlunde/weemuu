// Weemuu, the example project (weemuu itself, with its design library and
// its weemuus, as a project that shows best practice; the old version's spaces/defaults.ts, PR #111/#119).
// Once per install, as soon as it is claimed (the claim, and every start for an install claimed
// before this existed), Weemuu adds:
//   - a brand "Weemuu" (brand.builtin 'weemuu'): its design library is Weemuu's own, from code
//     (lean/library.ts weemuuLibrary), with the Weemuus (faces, roles, states), read only
//   - a project "Weemuu" (project.example): no repo, Off, its Design library that library
//   - a Show description in the Tech Lead's template, written here, said to be Weemuu's
//   - one done example task (WEE-1) with its brief, a plan of steps and a hand-in with how to
//     check it, and its closed thread, each saying it is an example that nobody ran
// Idempotent: one transaction under an advisory lock; owner.example_at is set once, so a project
// the owner renamed or deleted is never made again. A "Weemuu" project with no repo already there
// (the old default, imported) is adopted instead of making a second. No agent runs, nothing is
// spent, nothing waits for the owner. Members see it only once they are put on it (who-may.ts).
import type pg from "pg";
import { TEMPLATE_LIBRARY } from "@workforce/shared/template-library";
import type { DescriptionText } from "../describe/template.ts";
import { appendInTransaction } from "../tasklog/store.ts";

export const EXAMPLE = {
  brand: { name: "Weemuu", shared: TEMPLATE_LIBRARY.sentence },
  project: {
    name: "Weemuu",
    keys: ["WEE", "WMU", "WEEM", "WEEMU", "WEEX", "EXA"],
    about: "An example project: Weemuu's own look, its design library and the Weemuus, set up the way a project works best. No repo, so nobody reads or changes anything here.",
  },
  description: {
    what: "Weemuu's own look, kept as an example project. It shows how a project, its design library and its team are set up.",
    who: "Anyone starting a project here who wants to see what a well set up project looks like.",
    how: [
      "The design library holds the logo, colours, type, icons, voice and components, each with its file.",
      "The Weemuus section shows each face of the team, its role and its states.",
      "Work goes brief, plan, build, check and hand-in, and nothing ships without your yes.",
    ],
    parts: {},
    words: [
      { word: "Design library", means: "The one place that says how a project looks, so every screen matches." },
      { word: "Hand-in", means: "What a Weemuu gives back at the end: what changed and how to check it." },
    ],
  } satisfies DescriptionText,
  task: {
    title: "Example: Add the surprised face to Weemuu's library",
    goal: [
      "This is an example task, written by Weemuu to show a good brief. Nobody ran it and nothing was spent.",
      "",
      "Brief: the faces can look surprised in code, but the library's States card doesn't show it.",
      "Goal: the States card lists surprised, and picking it shows the live face surprised, with a still pose under reduced motion.",
      "Not in scope: new faces or colours.",
      "Done when: the card shows it at desktop and phone width, and the checks pass.",
    ].join("\n"),
    plan: "Add surprised to the face states and to the library's States card, then check it live, with reduced motion, at desktop and phone width.",
    steps: [
      "Read packages/ui/src/face.ts and the States card in the template library.",
      "Add surprised to FaceState and FACE_STATES, with its still pose.",
      "Add surprised to the States card in the template library.",
      "Check it live and with reduced motion, at desktop and phone width, with screenshots.",
      "Hand in: what changed, how to check it, and the screenshots.",
    ],
    report: {
      changed: "Example hand-in: the faces can look surprised, and the States card in Weemuu's library shows it.",
      howToCheck: "Open Weemuu's library, go to the Weemuus, pick States and choose surprised. Turn on reduced motion and it holds still.",
    },
  },
  thread: [
    { author: "weemuu", body: "This is an example thread. Weemuu wrote it to show how a task goes from a brief to a hand-in. No Weemuu ran it and nothing was spent." },
    { author: "owner", body: "The faces can look surprised now, but the library doesn't show it. Can we add it to the States card?" },
    { author: "weemuu", body: "A Tech Lead answers with a plan first: five steps, from reading face.ts to the hand-in, and waits for your OK before anything starts. The plan is on WEE-1." },
    { author: "owner", body: "OK, go ahead." },
    { author: "weemuu", body: "At the end comes the hand-in: what changed and how to check it, with screenshots. Nothing ships without your yes. This task is done, so the thread is closed." },
  ] as const,
} as const;

export type ExampleResult = { did: "made" | "adopted" | "done" | "not_claimed"; projectId: string | null };

export function createExample(d: { pool: pg.Pool; schema: string; claimedByEnv?: boolean; now?: () => number }) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;

  async function brandFor(c: pg.PoolClient, existing: string | null): Promise<string> {
    const builtin = (await c.query<{ id: string }>(`SELECT id FROM ${s}.brand WHERE builtin = 'weemuu'`)).rows[0];
    if (builtin) return builtin.id;
    if (existing) {
      const b = (await c.query<{ name: string }>(`SELECT name FROM ${s}.brand WHERE id = $1`, [existing])).rows[0];
      if (b && b.name.toLowerCase() === "weemuu") {
        await c.query(`UPDATE ${s}.brand SET builtin = 'weemuu', shared = coalesce(shared, $2) WHERE id = $1`, [existing, EXAMPLE.brand.shared]);
        return existing;
      }
    }
    return (await c.query<{ id: string }>(`INSERT INTO ${s}.brand (name, shared, builtin) VALUES ($1, $2, 'weemuu') RETURNING id`, [EXAMPLE.brand.name, EXAMPLE.brand.shared])).rows[0]!.id;
  }

  async function describe(c: pg.PoolClient, projectId: string, at: Date): Promise<void> {
    await c.query(
      `INSERT INTO ${s}.project_description (project_id, text, written_at) VALUES ($1, $2, $3) ON CONFLICT (project_id) DO NOTHING`,
      [projectId, JSON.stringify(EXAMPLE.description), at],
    );
  }

  /** The done example task, its plan, steps and hand-in, and its closed thread. Skipped with no free key. */
  async function exampleTask(c: pg.PoolClient, projectId: string, key: string, at: Date): Promise<void> {
    const ref = `${key}-1`;
    const t = EXAMPLE.task;
    const ms = (n: number) => new Date(at.getTime() + n);
    const chatId = (
      await c.query<{ id: string }>(
        `INSERT INTO ${s}.chat (title, titled, project_id, task_ref, closed_at, seen_at, created_at, last_activity_at) VALUES ($1, true, $2, $3, $4, $4, $4, $4) RETURNING id`,
        [`${ref} · ${t.title}`.slice(0, 120), projectId, ref, at],
      )
    ).rows[0]!.id;
    for (const [i, m] of EXAMPLE.thread.entries()) {
      await c.query(`INSERT INTO ${s}.message (chat_id, author, body, created_at) VALUES ($1, $2, $3, $4)`, [chatId, m.author, m.body.replace("WEE-1", ref), ms(i)]);
    }
    const taskId = (
      await c.query<{ id: string }>(
        `INSERT INTO ${s}.task (ref, project_id, n, title, goal, state, chat_id, created_at, updated_at, ended_at) VALUES ($1, $2, 1, $3, $4, 'done', $5, $6, $6, $6) RETURNING id`,
        [ref, projectId, t.title, t.goal, chatId, at],
      )
    ).rows[0]!.id;
    const planId = (await c.query<{ id: string }>(`INSERT INTO ${s}.plan (task_id, revision, summary, created_at) VALUES ($1, 1, $2, $3) RETURNING id`, [taskId, t.plan, at])).rows[0]!.id;
    for (const [i, step] of t.steps.entries()) await c.query(`INSERT INTO ${s}.step (plan_id, n, title) VALUES ($1, $2, $3)`, [planId, i + 1, step]);
    await c.query(`INSERT INTO ${s}.hand_in (task_id, report, created_at) VALUES ($1, $2, $3)`, [taskId, JSON.stringify(t.report), at]);
  }

  return {
    /** Makes the example once per claimed install; what it did, and the project's id. */
    async ensure(): Promise<ExampleResult> {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT pg_advisory_xact_lock(hashtext('crew.lean.example'))");
        const o = (await c.query<{ password_hash: string | null; example_at: Date | null }>(`SELECT password_hash, example_at FROM ${s}.owner FOR UPDATE`)).rows[0];
        if (o?.example_at) {
          await c.query("COMMIT");
          return { did: "done", projectId: null };
        }
        if (!o?.password_hash && !d.claimedByEnv) {
          await c.query("COMMIT");
          return { did: "not_claimed", projectId: null };
        }
        const at = new Date(now());
        // The old default Weemuu project (imported): no repo, named Weemuu. Adopt it, never a second.
        const old = (
          await c.query<{ id: string; brand_id: string | null }>(
            `SELECT p.id, p.brand_id FROM ${s}.project p WHERE lower(p.name) = 'weemuu' AND NOT EXISTS (SELECT 1 FROM ${s}.repo r WHERE r.project_id = p.id) ORDER BY p.created_at LIMIT 1 FOR UPDATE`,
          )
        ).rows[0];
        let projectId: string;
        let did: ExampleResult["did"];
        if (old) {
          const brandId = await brandFor(c, old.brand_id);
          await c.query(`UPDATE ${s}.project SET example = true, brand_id = $2 WHERE id = $1`, [old.id, brandId]);
          await c.query(`INSERT INTO ${s}.view (project_id, kind) VALUES ($1, 'designs') ON CONFLICT DO NOTHING`, [old.id]);
          await describe(c, old.id, at);
          projectId = old.id;
          did = "adopted";
        } else {
          const brandId = await brandFor(c, null);
          const taken = new Set((await c.query<{ key: string }>(`SELECT key FROM ${s}.project WHERE key IS NOT NULL`)).rows.map((r) => r.key));
          const key = EXAMPLE.project.keys.find((k) => !taken.has(k)) ?? null;
          projectId = (
            await c.query<{ id: string }>(
              `INSERT INTO ${s}.project (brand_id, name, key, about, access, access_at, access_by, example, created_at) VALUES ($1, $2, $3, $4, 'off', $5, 'weemuu', true, $5) RETURNING id`,
              [brandId, EXAMPLE.project.name, key, EXAMPLE.project.about, at],
            )
          ).rows[0]!.id;
          await c.query(`INSERT INTO ${s}.view (project_id, kind) VALUES ($1, 'designs')`, [projectId]);
          await describe(c, projectId, at);
          if (key) await exampleTask(c, projectId, key, at);
          did = "made";
        }
        await c.query(`INSERT INTO ${s}.owner (id, example_at) VALUES (true, $1) ON CONFLICT (id) DO UPDATE SET example_at = EXCLUDED.example_at`, [at]);
        await appendInTransaction(c, [
          {
            at: at.toISOString(),
            actorType: "system",
            actorId: "crew",
            agentId: null,
            runId: null,
            taskId: null,
            action: "project.example",
            targetType: "project",
            targetId: projectId,
            summary: did === "made" ? "Weemuu added its example project: Weemuu's own look, its design library and the Weemuus" : "Weemuu made the Weemuu project its example project, with Weemuu's own design library",
            details: { projectId, did },
            decision: null,
            source: "crew",
            sourceId: null,
          },
        ]);
        await c.query("COMMIT");
        return { did, projectId };
      } catch (e) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },
  };
}

export type Example = ReturnType<typeof createExample>;
