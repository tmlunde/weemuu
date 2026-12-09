# The development process, for real: tasks start, move through steps, and branch

(EAR-1 "Fresh look for the earnest.io main app", made from a coffee chat): "we made it a task,
but Nuvi does not start working automatically. When they get a task they should, and they should
coordinate internally. They should follow the development process." Then: "What is missing is a tracker
to show where a task belongs in the work process pipeline … like Linear, only better", and "the task
should evolve into different stages, and be able to branch into sub tasks." Design (approved, "match the
designs for this flow"): https://claude.ai/artifact/1xmfjBitSmsENti5bo8smK (Main: the pipeline; Record;
Handoff; Phone; Lanes: by Weemuu; Branch: a task branches at Plan and ships once).

## Decisions

- One task, one outcome. It evolves through six steps and keeps its number, thread and history:
  brief, design, plan, build, verify, ship. A small task (path small) skips design and plan.
- Each step has an owner by role, and moves on when its exit check holds; nobody drags a card. The task's
  `agent_id` is who has it now; the step's owner gets its turn in the task's one thread and copy (the copy is
  the task's: `<data>/tasks/<ref>`, so the tester sees the builder's commits).
- Step owners: brief and plan the Tech Lead; design the designer; build the task's maker (engineer,
  builder, else the lead); verify the tester (else the lead); ship the keeper's look, then the owner.
  With one Weemuu, it does every step.
- The owner is asked only where they are today: a design pick, a plan OK in Plan mode, and Ship.
- Parts: only when work splits (side by side, its own outcome, another owner at the same step), proposed
  by the lead at plan. One level. A part is `EAR-1.1`, inherits project, brief and pick, has its own owner
  and checks, shares the parent's thread. The parent sits at its slowest part and ships once.
- Links: part of (parent_id), waits for (waits_for_id: starts when that one is handed in), came from
  (came_from: a coffee chat, a proposal, a check). What a task makes belongs to it ("EAR-1 · design v2").
- Tasks start when given: a proposal's yes and the owner's New task start at once when the step's owner is
  free; else they wait in that Weemuu's line and start when the one before is handed in.

## Build (each a result the owner can check; gate and tool parts are safety commits)

W1 · Data and model. Migration 131: task.step, task.path, task.step_at, task.parent_id, task.waits_for_id,
task.came_from; part refs (`EAR-1.1`) in every ref check. work.ts: TaskView gains them; setStep (logged as
task.step, with a handoff note in the thread); parts; GET /api/work carries step, path, parts and the line.

W2 · The gate moves tasks (safety). Start on give (proposal yes, New task), the line per Weemuu (next on
hand-in, close or drop), advance(ref, step): the step's owner joins the thread and gets its turn with the
step's words and exit checks. Agent tools (safety: who gets a tool): `hand_over` {note} for the step's
owner (the gate picks the next step and owner), `split_task` {parts} for the lead at plan. hand_in at
build goes to verify, not to the owner; verify's hand_over goes to ship (keeper's look, then the owner).

W3 · Work, the pipeline (web). Pipeline, List and By Weemuu views over GET /api/work; the record's step
strip with owners and exit checks, parts and links; the thread's handoff notes; the phone's step tabs.

Tests first for each; the safety suite's Approval gate and Tools rows.

## Splitting after the design

"I was not entirely happy with the way it suggested to create tasks. This should be made proper after
we have made designs" (Nuvi had proposed four build tasks from the design step; the owner asked for
"tasks for the different designs, api integrations with user stories and test criteria").

- Design (the designer) shows the designs and asks for the pick. It proposes no build tasks.
- Plan (the Tech Lead) starts from the picked board and splits it: one part per screen or flow, each
  with a user story, the design it builds (the board and its screens), the APIs and data it needs
  (what exists, what is missing), and test criteria (one check per line). It goes as submit_plan with
  `parts`: one OK from the owner, which makes the parts (EAR-1.1 …, up to 10), each in the line for
  its builder. One piece: a plan with steps, as before.
- Each part keeps its spec (migration 135, task.spec): its builder gets it in its turn, its tester
  checks the test criteria one by one at Verify, and its record shows "What it builds".

## All the repos a task may use

"They should be able to read and write to all repos they have access to, because many of the front
end services share components and APIs. If they do not have access, they should request it and
point me to where to change settings."

- A task has a copy of every repo of its project: its own folder (the first) and one beside it per
  other repo (`<data>/tasks/<task>-repos/<repo>`), each written and committed in like its own
  (hire/runconfig.ts `works`). Every other project at Read or more is read: Weemuu's plain copies
  (`<data>/work/files`, runconfig `shared`). Its system prompt lists them all, with paths.
- `hand_in` names the repo when it isn't its folder's: one hand-in is one repo, its own push and
  pull request; work across repos is one part per repo. A push follows that repo's project level.
- `request_repo` (any Weemuu, from a task): one question in Needs you with a link to the project's
  page. A repo in no project: add it there. A project that is Off: give it Read there. Another
  project's repo: Yes gives the task (and its parts) a copy to work in from its next turn; pushing it
  takes that project's Work or Ship (lean/repo-requests.ts).

## For you: parts the owner does (8 Dec)

EAR-1 starts over as a new app in a new repo at app.earnest.io, and the owner wants to step in four
times: OK the brief, pick a design, do their own setup, Ship. Making the repo, connecting Amplify and
pointing the domain are the owner's: a Weemuu can't, and shouldn't hold those keys.

- A plan's part may say who "owner", with steps (1 to 10) and a check: repo_ready (the GitHub App
  sees owner/name) or site_up (an https address answers 2xx or 3xx). after: n makes a part wait for
  an earlier one.
- The owner's part (task.for_owner, 144) has no Weemuu and never a run. Its card is kind for_you:
  steps, the check in words, Done and I can't. Done runs the check on the server first
  (lean/owner-checks.ts); not ok, the card stays open with what's missing (not_yet, 409). The lead
  never answers it; Done can't be undone.
- Done finishes the part (work.ownerDid) and the parts after it start at the next tick; I can't
  (with why) resumes the planner.

Success: gate-steps "a part for the owner…", items "a For you card…", owner-checks.test.ts.
