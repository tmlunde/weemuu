-- Weemuu without Paperclip: the mode a run runs in, on the run itself, so the SSH
-- broker can hold a plan-mode run to reads whatever its agent's grant. Null: a run with no agent
-- mode (the map's proposal, Show's description); the broker reads only for those too.
-- A write grant may later carry a task scope (part 6's Allow card); nothing here blocks that.
-- Same schema rule as 088 (runs/schema.ts): "lean" on a real install, "<schema>_lean" in a test.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE run ADD COLUMN mode text CHECK (mode IN ('plan', 'design', 'manual', 'accept_edits', 'auto'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
