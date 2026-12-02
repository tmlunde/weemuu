-- Sandbox switch follow-ups (part 8). Same schema rule as 088 (runs/schema.ts).
--   run.sandboxed: whether a run ran in the box. Claude keeps sessions per OS user, so a thread's
--   session made under the other setting can't be resumed: the runner starts it fresh instead.
--   Runs before this were all boxed (the switch came in 100, on the same branch), so they say true.
--   message kind 'note': Weemuu's own quiet line in a thread ("Olli started fresh (sandbox switched)").
--   Stop lines gain team_signed_out: the agent user's own Claude sign-in (CREW_AGENT_USER) ran out.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE run ADD COLUMN sandboxed boolean;
UPDATE run SET sandboxed = true;
CREATE INDEX run_session ON run (session_id, started_at DESC) WHERE session_id IS NOT NULL;

ALTER TABLE message DROP CONSTRAINT message_kind_check;
ALTER TABLE message ADD CONSTRAINT message_kind_check CHECK (kind IN ('text', 'ask', 'stop', 'note'));
ALTER TABLE message ADD CONSTRAINT message_note CHECK (kind <> 'note' OR author = 'weemuu');
ALTER TABLE message DROP CONSTRAINT message_stop;
ALTER TABLE message ADD CONSTRAINT message_stop CHECK (kind <> 'stop' OR (author = 'weemuu' AND body IN ('signed_out', 'team_signed_out', 'usage_limit', 'paused', 'stuck', 'looping', 'failed')));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
