-- A project the owner hid in Organise (project.hidden_at): out of the nav, Home, search and the
-- chat pickers, kept whole, shown again from Organise's Hidden list. Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE project ADD COLUMN hidden_at timestamptz;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
