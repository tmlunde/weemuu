-- Stop lines gain not_installed and team_not_installed (docs/plans/models.md P0): a run whose
-- claude isn't there, as Weemuu's own user or as the agent user (CREW_AGENT_USER). The thread says
-- "Claude Code isn't installed for <user>. Set it up in Setup → Claude." Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE message DROP CONSTRAINT message_stop;
ALTER TABLE message ADD CONSTRAINT message_stop CHECK (kind <> 'stop' OR (author = 'weemuu' AND body IN ('signed_out', 'team_signed_out', 'not_installed', 'team_not_installed', 'usage_limit', 'paused', 'stuck', 'looping', 'failed')));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
