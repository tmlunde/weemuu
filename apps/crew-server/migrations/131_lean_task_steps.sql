-- The development process, for real (docs/plans/process.md W1; design
-- https://claude.ai/artifact/1xmfjBitSmsENti5bo8smK). One task evolves through six steps and keeps its
-- number, thread and copy; it branches into parts only where the work splits.
--   task.step         brief, design, plan, build, verify, ship (the state still says todo, doing,
--                     review, done, dropped: whether it runs; the step says where it is in the process)
--   task.path         full (all six) or small (skips design and plan); the brief sets it
--   task.step_at      when it came into its step (Work's "3 h in Design")
--   task.parent_id    a part of that task (one level: a part has no parts of its own, lean/work.ts)
--   task.part_n       a part's own number under its parent: EAR-1.1 is EAR-1's part 1
--   task.waits_for_id starts when that task is handed in (its Weemuu's line)
--   task.came_from    {kind: coffee | proposal | check | owner | part, chatId?, itemId?}
--   task.turn_due     the gate owes it a turn (lean/gate.ts tick): todo, it is in its Weemuu's line;
--                     doing, the step's new holder gets its turn once free
-- A part has its own thread (one reply runs in a thread at a time, and parts run side by side) and
-- works in its whole task's copy, so the whole task ships once.
-- A part's ref is its parent's and its own number: every ref check takes an optional .n.
-- Existing tasks: the path small, the step from their state.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE task ADD COLUMN step text NOT NULL DEFAULT 'brief' CHECK (step IN ('brief', 'design', 'plan', 'build', 'verify', 'ship'));
ALTER TABLE task ADD COLUMN path text NOT NULL DEFAULT 'full' CHECK (path IN ('full', 'small'));
ALTER TABLE task ADD COLUMN step_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE task ADD COLUMN parent_id uuid REFERENCES task (id) ON DELETE CASCADE;
ALTER TABLE task ADD COLUMN part_n integer CHECK (part_n BETWEEN 1 AND 99);
ALTER TABLE task ADD COLUMN waits_for_id uuid REFERENCES task (id) ON DELETE SET NULL;
ALTER TABLE task ADD COLUMN came_from jsonb CHECK (came_from IS NULL OR jsonb_typeof(came_from) = 'object');
ALTER TABLE task ADD COLUMN turn_due boolean NOT NULL DEFAULT false;
ALTER TABLE task ADD CONSTRAINT task_part CHECK ((parent_id IS NULL) = (part_n IS NULL) AND (waits_for_id IS NULL OR waits_for_id <> id));
CREATE INDEX task_parent ON task (parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX task_due ON task (created_at) WHERE turn_due;

UPDATE task SET path = 'small', step = CASE state WHEN 'todo' THEN 'brief' WHEN 'doing' THEN 'build' ELSE 'ship' END, step_at = updated_at;

-- A part shares its parent's number (EAR-1.1 is n 1, part 1): the number is unique among whole tasks.
DROP INDEX task_number;
CREATE UNIQUE INDEX task_number ON task (coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), n) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX task_part_number ON task (parent_id, part_n) WHERE parent_id IS NOT NULL;

ALTER TABLE task DROP CONSTRAINT task_ref_check;
ALTER TABLE task ADD CONSTRAINT task_ref_check CHECK (ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$');
ALTER TABLE chat DROP CONSTRAINT chat_task_ref_check;
ALTER TABLE chat ADD CONSTRAINT chat_task_ref_check CHECK (task_ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$');
ALTER TABLE item DROP CONSTRAINT item_task_ref_check;
ALTER TABLE item ADD CONSTRAINT item_task_ref_check CHECK (task_ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$');
ALTER TABLE lesson DROP CONSTRAINT lesson_task_ref_check;
ALTER TABLE lesson ADD CONSTRAINT lesson_task_ref_check CHECK (task_ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$');
ALTER TABLE "grant" DROP CONSTRAINT grant_scope_check;
ALTER TABLE "grant" ADD CONSTRAINT grant_scope_check CHECK (scope ~ '^([A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?|chat:[0-9a-f-]{36}|run:[0-9a-f-]{36})$');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
