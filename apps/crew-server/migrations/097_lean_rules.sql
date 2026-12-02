-- Weemuu without Paperclip, part 8 (Rules: tools.html, lessons.html; lean spec §2 tool,
-- tool_grant, lesson). The watchdog's rules are fixed in code (lean/watchdog.ts): no page sets
-- them any more, so there is no watchdog_rule table here.
--   tool        what the owner can give a Weemuu beyond the built-ins every run has (ssh,
--               ask_agent and the task tools): one of Weemuu's own agent tools (kind agent, its
--               name from agent-tools names.ts LEAN_GRANTABLE_TOOLS), or an MCP server the owner
--               added (kind mcp: the command and its arguments; no secrets, they'd sit in the run)
--   tool_grant  one Weemuu may use one tool, from its next run (per agent, not per role)
--   lesson      something the team learned: written by the owner (active at once) or proposed
--               by a Weemuu (propose_lesson: a lesson item the owner answers on Lessons or in
--               Needs you). Active lessons go into the system prompt of runs, for one project or
--               for every project (project_id null). Retired lessons stay as history.
-- Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE tool (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('agent', 'mcp')),
  -- agent: the tool's name (propose_lesson); mcp: the server's name in the run's MCP config.
  name text NOT NULL UNIQUE CHECK (name ~ '^[a-z][a-z0-9_-]{1,39}$' AND name <> 'crew'),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  about text NOT NULL DEFAULT '' CHECK (length(about) <= 300),
  command text CHECK (length(command) BETWEEN 1 AND 300),
  args jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(args) = 'array' AND jsonb_array_length(args) <= 30),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CONSTRAINT tool_command CHECK ((kind = 'mcp') = (command IS NOT NULL))
);

CREATE TABLE tool_grant (
  tool_id uuid NOT NULL REFERENCES tool (id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES agent (id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tool_id, agent_id)
);
CREATE INDEX tool_grant_agent ON tool_grant (agent_id);

-- Weemuu's own grantable agent tools, offered to nobody until the owner turns one on.
INSERT INTO tool (kind, name, label, about) VALUES
  ('agent', 'propose_lesson', 'Propose a lesson', 'Proposes something the team learned. It counts only after your yes on Lessons.');

CREATE TABLE lesson (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  why text NOT NULL DEFAULT '' CHECK (length(why) <= 600),
  -- Null: every project.
  project_id uuid REFERENCES project (id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('proposed', 'active', 'declined', 'retired')),
  -- Who wrote it: the owner, or the Weemuu that proposed it (and from which task).
  agent_id uuid REFERENCES agent (id),
  task_ref text CHECK (task_ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}$'),
  item_id uuid REFERENCES item (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  retired_at timestamptz,
  CONSTRAINT lesson_active CHECK ((state IN ('active', 'retired')) = (activated_at IS NOT NULL)),
  CONSTRAINT lesson_retired CHECK ((state = 'retired') = (retired_at IS NOT NULL)),
  CONSTRAINT lesson_proposed CHECK (agent_id IS NOT NULL OR item_id IS NULL)
);
CREATE INDEX lesson_active ON lesson (project_id, activated_at) WHERE state = 'active';
CREATE UNIQUE INDEX lesson_item ON lesson (item_id) WHERE item_id IS NOT NULL;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
