-- Weemuu without Paperclip, part 1 (every page: sign-in, nav, Home; lean spec §2): the tables
-- GET /api/shell and GET /api/home read, in the lean schema beside 088's. Columns as the spec
-- has them, so later parts add to them instead of rewriting them. Nothing is seeded.
--   brand    a main project (Photon): its name and the line its projects share
--   project  a project, in a brand or in none ("Other"), with the owner's access level
--            off | read | work | ship (default read: the access plan's "never more than today")
--   item     one thing that needs the owner (Needs you), of any kind, with real foreign keys
--            to the agent and project; task, plan and chat come with their parts (keys then)
-- Same schema rule as 088 (runs/schema.ts): "lean" on a real install, "<schema>_lean" in a test.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE brand (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  shared text CHECK (length(shared) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id uuid REFERENCES brand (id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  -- PHO: its records are PHO-12. Unique, in capitals.
  key text UNIQUE CHECK (key ~ '^[A-Z][A-Z0-9]{1,5}$'),
  about text CHECK (length(about) <= 300),
  access text NOT NULL DEFAULT 'read' CHECK (access IN ('off', 'read', 'work', 'ship')),
  access_at timestamptz,
  access_by text CHECK (length(access_by) BETWEEN 1 AND 100),
  -- The roles that may push here once access is work or ship.
  push_roles text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX project_brand ON project (brand_id);

CREATE TABLE item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind ~ '^[a-z_]{1,40}$'),
  agent_id uuid REFERENCES agent (id),
  task_id uuid,
  plan_id uuid,
  chat_id uuid,
  project_id uuid REFERENCES project (id),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  why text NOT NULL DEFAULT '' CHECK (length(why) <= 4000),
  -- What is asked (options, the recommended one, the commands), what was answered, and what the
  -- asking run needs to go on.
  ask jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(ask) = 'object'),
  answer jsonb CHECK (answer IS NULL OR jsonb_typeof(answer) = 'object'),
  resume jsonb CHECK (resume IS NULL OR jsonb_typeof(resume) = 'object'),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'sent_back', 'dropped', 'withdrawn')),
  decided_at timestamptz,
  decided_by text CHECK (decided_by IN ('owner', 'lead')),
  note text CHECK (length(note) <= 4000),
  undo_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT item_decided CHECK ((status = 'waiting') = (decided_at IS NULL)),
  CONSTRAINT item_decided_by CHECK (status IN ('waiting', 'withdrawn') OR decided_by IS NOT NULL)
);
CREATE INDEX item_waiting ON item (created_at) WHERE status = 'waiting';
CREATE INDEX item_project ON item (project_id);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
