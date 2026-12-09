-- Work a task's folders hold that isn't the task's (9 Dec: EGW-3's folder held EAR-1's app work it
-- started from): its Ship holder left it out, and Ship's sweep for work not handed in doesn't send
-- the task back for it again. Each: {repo, commit, why, at}. Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE task ADD COLUMN ship_left jsonb NOT NULL DEFAULT '[]';
ALTER TABLE task ADD CONSTRAINT task_ship_left CHECK (jsonb_typeof(ship_left) = 'array');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
