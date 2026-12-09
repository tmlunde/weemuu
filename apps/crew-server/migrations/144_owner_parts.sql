-- A part for the owner (docs/plans/process.md §For you): a plan may name a part the owner does
-- (make the repo, connect the host), with its steps and a check Weemuu runs on Done. It never
-- starts a run; its card is item kind 'for_you', one open per part. task.for_owner marks it; its
-- steps and check are in its spec (135). Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE task ADD COLUMN for_owner boolean NOT NULL DEFAULT false;
ALTER TABLE task ADD CONSTRAINT task_for_owner CHECK (NOT for_owner OR (agent_id IS NULL AND parent_id IS NOT NULL));
ALTER TABLE item DROP CONSTRAINT item_kind;
ALTER TABLE item ADD CONSTRAINT item_kind CHECK (kind IN ('access', 'plan', 'design_pick', 'question', 'comment', 'proposal', 'result_to_review', 'ship', 'lesson', 'stuck', 'hire', 'always_ask', 'change', 'design_plan', 'view', 'tool', 'git', 'for_you'));
CREATE UNIQUE INDEX item_one_for_you ON item (task_ref) WHERE kind = 'for_you' AND state IN ('open', 'undone');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
