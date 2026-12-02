-- Weemuu without Paperclip, part 7 (Work: work.html and the record n.html; lean spec §2 task,
-- plan, step, hand_in): one task table replaces task_contract, work_item, work_name and the
-- Paperclip issue behind them.
--   task     one piece of work, named per project (PHS-41: the project's key and its own
--            number), with its title, goal, the Weemuu who does it, its state
--            todo | doing | review | done | dropped, its own mode (null: the Weemuu's own), and
--            its thread (chat). A trial (team-hiring-runs.md) is a task with trial = true and no
--            project: it runs before Go live, on crew-sandbox only.
--   plan     what the Weemuu submitted (submit_plan), one row per revision, with the item the
--            owner answers it through; step its numbered steps
--   hand_in  the work handed in (hand_in): branch, commit, files, report; then the weemuu/
--            branch pushed, the pull request, the push or merge failure, and the merge
-- chat.task_ref, item.task_ref and grant.scope keep the ref string (PHS-41): they were written
-- before this table, and a ref is what every page and the task log already say. A done or
-- dropped task closes its threads and ends its task-scoped grants (lean/tasks.ts setState).
-- Item kinds gain ship (the owner's Ship yes: Weemuu merges) and result_to_review stays the
-- hand-in's look. Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE task (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE CHECK (ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}$'),
  project_id uuid REFERENCES project (id),
  n integer NOT NULL CHECK (n >= 1),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  goal text NOT NULL DEFAULT '' CHECK (length(goal) <= 4000),
  agent_id uuid REFERENCES agent (id),
  state text NOT NULL DEFAULT 'todo' CHECK (state IN ('todo', 'doing', 'review', 'done', 'dropped')),
  mode text CHECK (mode IN ('plan', 'design', 'manual', 'accept_edits', 'auto')),
  trial boolean NOT NULL DEFAULT false,
  chat_id uuid REFERENCES chat (id) ON DELETE SET NULL,
  -- Why the owner sent it back, or why it stopped; the next run reads it.
  note text CHECK (length(note) <= 4000),
  created_by text NOT NULL DEFAULT 'owner' CHECK (created_by IN ('owner', 'agent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  CONSTRAINT task_ended CHECK ((state IN ('done', 'dropped')) = (ended_at IS NOT NULL)),
  CONSTRAINT task_trial CHECK (trial = (project_id IS NULL))
);
-- The ref's number is the project's own: PHS-1, PHS-2…; trials count on their own (TRY-1).
CREATE UNIQUE INDEX task_number ON task (coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), n);
CREATE INDEX task_agent ON task (agent_id) WHERE state IN ('todo', 'doing', 'review');
CREATE INDEX task_open ON task (updated_at DESC) WHERE state IN ('todo', 'doing', 'review');

CREATE TABLE plan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES task (id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  summary text NOT NULL CHECK (length(summary) BETWEEN 1 AND 4000),
  agent_id uuid REFERENCES agent (id),
  item_id uuid REFERENCES item (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, revision)
);

CREATE TABLE step (
  plan_id uuid NOT NULL REFERENCES plan (id) ON DELETE CASCADE,
  n integer NOT NULL CHECK (n BETWEEN 1 AND 20),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  PRIMARY KEY (plan_id, n)
);

CREATE TABLE hand_in (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES task (id) ON DELETE CASCADE,
  agent_id uuid REFERENCES agent (id),
  -- The Weemuu's branch and commit in its task copy; null for work with no code (close_task).
  branch text CHECK (length(branch) BETWEEN 1 AND 200),
  commit text CHECK (commit ~ '^[0-9a-f]{40}$'),
  repo text CHECK (repo ~ '^[A-Za-z0-9._-]{1,100}/[A-Za-z0-9._-]{1,100}$'),
  -- [{path, added, removed}] against the repo's main branch; more_files when it was cut.
  files jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(files) = 'array'),
  more_files boolean NOT NULL DEFAULT false,
  -- {changed, howToCheck}
  report jsonb NOT NULL CHECK (jsonb_typeof(report) = 'object'),
  pushed_branch text CHECK (pushed_branch ~ '^weemuu/'),
  pushed_commit text CHECK (pushed_commit ~ '^[0-9a-f]{40}$'),
  pr_number integer CHECK (pr_number >= 1),
  pr_url text CHECK (pr_url ~ '^https://github\.com/'),
  -- {code, reason, at, tries}: why the push, the pull request or the merge didn't happen.
  failed jsonb CHECK (failed IS NULL OR jsonb_typeof(failed) = 'object'),
  merged_at timestamptz,
  merge_commit text CHECK (merge_commit ~ '^[0-9a-f]{40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hand_in_code CHECK ((branch IS NULL) = (commit IS NULL))
);
CREATE INDEX hand_in_task ON hand_in (task_id, created_at DESC);

ALTER TABLE item DROP CONSTRAINT item_kind;
ALTER TABLE item ADD CONSTRAINT item_kind CHECK (kind IN ('access', 'plan', 'design_pick', 'question', 'comment', 'proposal', 'result_to_review', 'ship', 'lesson', 'stuck', 'budget_warning', 'hire', 'always_ask', 'change', 'design_plan', 'view'));
CREATE INDEX item_task ON item (task_ref) WHERE task_ref IS NOT NULL;

-- A run's task and step are real now.
ALTER TABLE run ADD CONSTRAINT run_task FOREIGN KEY (task_id) REFERENCES task (id) ON DELETE SET NULL;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
