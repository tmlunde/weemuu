-- A Weemuu's commands get an Allow card, and Allow sticks (docs/plans/stuck-work.md §3). Only adds.
-- Same schema rule as 088 (runs/schema.ts). lean/command-asks.ts reads and writes it.
--   command_grant   the owner's Allow on a command a run asked about (--permission-prompt-tool):
--                   for one scope (a task ref, chat:<id>) or every scope ('*', Always), an exact
--                   command or a prefix (npm ci …); ended by Undo, or when its task is done
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE command_grant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES agent (id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (length(scope) BETWEEN 1 AND 60),
  tool text NOT NULL CHECK (tool ~ '^[A-Za-z_][A-Za-z0-9_]{0,60}$'),
  kind text NOT NULL CHECK (kind IN ('exact', 'prefix')),
  pattern text NOT NULL CHECK (length(pattern) BETWEEN 1 AND 2000),
  item_id uuid REFERENCES item (id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX command_grant_live ON command_grant (agent_id, tool) WHERE ended_at IS NULL;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
