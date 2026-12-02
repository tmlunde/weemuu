-- Weemuu without Paperclip, part 6 (Needs you; lean spec §2 item, §4.3 "one ask path"): 089's
-- item becomes the one table for every ask, answered through one route and undone through one.
--   item   kind      access (a write on a server, once per task), plan (one OK), design_pick,
--                    question (a Weemuu's real question), comment (a design comment sent back),
--                    and the old pending kinds the pages still show (proposal, result_to_review,
--                    lesson, stuck, budget_warning, hire, always_ask, change, design_plan, view)
--          task_ref  the task it is about (PHS-41), as chat.task_ref; the task table is part 7
--          payload   what is asked (was ask): the commands and server, the options, the plan
--          state     open, yes, no, or undone (answered, then undone: open again for a new answer)
--          answer    what was answered ({choice, text, before}), answered_at, answered_by
--          resume    what goes on after the answer (the thread and Weemuu to resume)
--   grant  a write grant may carry a task scope (PHS-41, or chat:<id> for a thread with no task):
--          an Allow for this task. It ends when the task is done or the owner undoes the Allow.
-- Nothing in lean.item was written by a release yet (CREW_LEAN=1 is off on every install), so
-- 089's states map straight across. Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE item DROP CONSTRAINT item_decided;
ALTER TABLE item DROP CONSTRAINT item_decided_by;
ALTER TABLE item DROP CONSTRAINT item_status_check;
DROP INDEX item_waiting;
ALTER TABLE item RENAME COLUMN ask TO payload;
ALTER TABLE item RENAME COLUMN status TO state;
ALTER TABLE item RENAME COLUMN decided_at TO answered_at;
ALTER TABLE item RENAME COLUMN decided_by TO answered_by;
UPDATE item SET state = CASE state WHEN 'waiting' THEN 'open' WHEN 'approved' THEN 'yes' WHEN 'withdrawn' THEN 'no' ELSE 'no' END;
UPDATE item SET answered_by = 'owner' WHERE state <> 'open' AND answered_by IS NULL;
UPDATE item SET answered_at = now() WHERE state <> 'open' AND answered_at IS NULL;
-- Kinds earlier parts' click-throughs wrote: a question was ask_owner, a design pick was pick;
-- anything else is kept as a yes/no ask, its old kind in the payload.
UPDATE item SET kind = 'question' WHERE kind IN ('ask_owner', 'ask');
UPDATE item SET kind = 'design_pick' WHERE kind = 'pick';
UPDATE item SET payload = payload || jsonb_build_object('oldKind', kind), kind = 'always_ask'
 WHERE kind NOT IN ('access', 'plan', 'design_pick', 'question', 'comment', 'proposal', 'result_to_review', 'lesson', 'stuck', 'budget_warning', 'hire', 'always_ask', 'change', 'design_plan', 'view');
ALTER TABLE item ALTER COLUMN state SET DEFAULT 'open';
ALTER TABLE item ADD CONSTRAINT item_state CHECK (state IN ('open', 'yes', 'no', 'undone'));
ALTER TABLE item ADD CONSTRAINT item_kind CHECK (kind IN ('access', 'plan', 'design_pick', 'question', 'comment', 'proposal', 'result_to_review', 'lesson', 'stuck', 'budget_warning', 'hire', 'always_ask', 'change', 'design_plan', 'view'));
-- Answered: when and by whom. Open and undone are waiting (an undone answer is asked again).
ALTER TABLE item ADD CONSTRAINT item_answered CHECK ((state IN ('yes', 'no')) = (answered_at IS NOT NULL AND answered_by IS NOT NULL));
ALTER TABLE item ADD COLUMN task_ref text CHECK (task_ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}$');
ALTER TABLE item ADD COLUMN undone_at timestamptz;
CREATE INDEX item_open ON item (created_at) WHERE state IN ('open', 'undone');
CREATE INDEX item_chat ON item (chat_id) WHERE chat_id IS NOT NULL;
-- One open access ask per Weemuu, server and task scope: a second write while it waits joins it.
CREATE UNIQUE INDEX item_one_access ON item (agent_id, (payload ->> 'serverId'), (payload ->> 'scope')) WHERE kind = 'access' AND state IN ('open', 'undone');

ALTER TABLE "grant" ADD COLUMN scope text CHECK (scope ~ '^([A-Z][A-Z0-9]{1,5}-[0-9]{1,6}|chat:[0-9a-f-]{36}|run:[0-9a-f-]{36})$');
ALTER TABLE "grant" ADD COLUMN item_id uuid REFERENCES item (id);
ALTER TABLE "grant" ADD COLUMN ended_at timestamptz;
-- A task-scoped grant is always one agent's write on one server.
ALTER TABLE "grant" ADD CONSTRAINT grant_scope CHECK (scope IS NULL OR (agent_id IS NOT NULL AND level = 'write'));
DROP INDEX grant_agent;
CREATE UNIQUE INDEX grant_agent ON "grant" (connection_id, agent_id, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE agent_id IS NOT NULL AND scope IS NULL;
CREATE UNIQUE INDEX grant_task ON "grant" (connection_id, agent_id, scope) WHERE scope IS NOT NULL AND ended_at IS NULL;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
