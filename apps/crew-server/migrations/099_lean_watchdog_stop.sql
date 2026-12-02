-- Weemuu without Paperclip, part 8: the lean watchdog (lean/watchdog.ts) stops a stuck or looping
-- run, and its thread says so in one stop line. Stop lines gain those two kinds. Same schema rule
-- as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE message DROP CONSTRAINT message_stop;
ALTER TABLE message ADD CONSTRAINT message_stop CHECK (kind <> 'stop' OR (author = 'weemuu' AND body IN ('signed_out', 'usage_limit', 'paused', 'stuck', 'looping', 'failed')));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
