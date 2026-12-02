-- Who may push is the project's access level alone (Work or Ship and a live Weemuu,
-- whatever its role; lean/access.ts mayPush). project.push_roles was written but never decided
-- anything, so it goes. Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE project DROP COLUMN push_roles;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
