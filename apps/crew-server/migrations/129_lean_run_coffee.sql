-- The coffee chat's run (docs/plans/coffee.md C3): its own kind, so its cost is recorded like
-- every run's and nothing else treats it as work. A coffee run is Haiku, no tools, one turn.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE run DROP CONSTRAINT IF EXISTS run_kind_check;
ALTER TABLE run ADD CONSTRAINT run_kind_check CHECK (kind IN ('task', 'chat', 'trial', 'describe', 'map', 'lead_answer', 'ask_agent', 'draft', 'review', 'coffee'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
