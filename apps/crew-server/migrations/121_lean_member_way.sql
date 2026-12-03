-- People on Team: each
-- person's own way of thinking, the same four as agent.way and owner.way (114). Null until they
-- say; set by the person themselves (PUT /api/team/you). The owner's stays on owner.way.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE member ADD COLUMN way text CHECK (way IN ('explorer', 'maker', 'finisher', 'skeptic'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
