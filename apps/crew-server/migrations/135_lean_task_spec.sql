-- A part made from the picked design. The Tech Lead splits at Plan, one part per screen or flow of the picked board; each
-- part carries its spec: the user story, the design it builds (a board and its screens), the APIs
-- and data it needs, and the test criteria the tester checks at Verify (lean/work.ts readParts).
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE task ADD COLUMN spec jsonb CHECK (spec IS NULL OR (jsonb_typeof(spec) = 'object' AND jsonb_typeof(spec -> 'tests') = 'array'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
