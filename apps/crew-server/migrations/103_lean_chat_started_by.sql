-- Who sees which thread (part 8b, owner 1 Dec). Same schema rule as 088 (runs/schema.ts).
--   chat.started_by: the member who started the thread (lean.member). Null: the owner's, from
--   before members, or Weemuu's own (a task's thread). An ask_agent thread takes its parent's,
--   so it is seen by whoever sees the thread it was asked from (lean/who-may.ts threadWhere).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE chat ADD COLUMN started_by uuid REFERENCES member (id);
CREATE INDEX chat_started_by ON chat (started_by) WHERE started_by IS NOT NULL;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
