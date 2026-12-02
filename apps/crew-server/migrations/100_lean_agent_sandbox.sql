-- The sandbox switch per Weemuu (weemuus work the way Claude Code does:
-- not in a sandbox by default; the sandbox is an option). Off by default: a run starts as Weemuu's agent OS user
-- (CREW_AGENT_USER, runs/agent-user.ts), which can't read Weemuu's keys. On: Claude Code's OS
-- sandbox (bwrap, seatbelt) with only its work folder, as before. Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE agent ADD COLUMN sandbox boolean NOT NULL DEFAULT false;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
