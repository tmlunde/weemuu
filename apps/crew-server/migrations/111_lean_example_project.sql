-- Weemuu, the example project (weemuu itself, with its design library and
-- its weemuus, as a project that shows best practice, as the old version had). Same
-- schema rule as 088 (runs/schema.ts). The rows are made in code, once per install, once it is
-- claimed (lean/example.ts), not here: they need the template's words.
--   brand.builtin     'weemuu': this brand's design library is Weemuu's own, served from code
--                     (packages/shared template-library.ts, lean/library.ts weemuuLibrary), read only.
--   project.example   Weemuu's example project: no repo, Off, and not one of the owner's projects
--                     where counting it would mislead (Home's "No projects yet", Work's picker).
--   owner.example_at  when the example was made. Set once, so a project the owner deleted or
--                     renamed is never made again.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE brand ADD COLUMN builtin text UNIQUE CHECK (builtin IN ('weemuu'));
ALTER TABLE project ADD COLUMN example boolean NOT NULL DEFAULT false;
ALTER TABLE owner ADD COLUMN example_at timestamptz;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
