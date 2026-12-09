-- The setup in the brief (docs/plans/process.md §The setup in the brief): what the owner OK'd with
-- a task's brief (propose_setup), kept on the task: the new project and its repo, the repos it
-- reads, its site, the server changes it knows of; projectId once Weemuu made the project. Its OK
-- also put the task in Auto. Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE task ADD COLUMN setup jsonb;
ALTER TABLE task ADD CONSTRAINT task_setup CHECK (setup IS NULL OR (jsonb_typeof(setup) = 'object' AND parent_id IS NULL));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
