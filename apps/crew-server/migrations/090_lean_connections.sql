-- Weemuu without Paperclip, part 2 (setup, connections, servers; lean spec §2): the tables setup,
-- Connections, Servers and Map my servers use, in the lean schema beside 088's and 089's.
--   owner          + what setup keeps besides 088's columns: the team's name and line (the old
--                  Paperclip company), and the share of the Claude plan the team may use
--   connection     one secret Weemuu holds: a GitHub App or token, an API key, a server's ssh key,
--                  a Telegram bot. Sealed by the vault (connections/vault.ts); no answer carries it
--   grant          who may use a connection: a role (GitHub, API keys) or one agent (servers: the
--                  owner gives each Weemuu read or write per server), optionally for one project.
--                  The SSH broker (src/broker/) checks it for every command
--   spend          a paid call's cost on a connection (an API key's monthly cap)
--   server_check   one read of a server: a check (snapshot) or a survey (folders, sites), merged
--   map_proposal   Map my servers: the Tech Lead's proposal and what the owner created from it
--   repo           a repo of a project, on a GitHub connection (its clone comes with part 3)
--   project_server a server a project runs on: its checks and the folders it deploys to
-- Same schema rule as 088 (runs/schema.ts): "lean" on a real install, "<schema>_lean" in a test.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE owner
  ADD COLUMN team_name text CHECK (length(team_name) BETWEEN 1 AND 100),
  ADD COLUMN team_about text CHECK (length(team_about) <= 2000),
  ADD COLUMN plan text CHECK (plan IN ('light', 'normal', 'heavy'));

CREATE TABLE connection (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('github_app', 'github_token', 'api_key', 'server', 'telegram')),
  -- Which service an API key is for ("gemini"); "ssh" for a server, "telegram" for a bot.
  provider text NOT NULL CHECK (provider ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  sealed_secret text NOT NULL CHECK (sealed_secret ~ '^v1\.[0-9a-f]{12}\.'),
  -- The last 4 characters of a long key or token; never for a private key.
  hint text CHECK (length(hint) <= 8),
  -- What the page may show: login, host, user, model, cap, pinned host key. Never a secret.
  config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  status text NOT NULL DEFAULT 'untested' CHECK (status IN ('untested', 'ok', 'failed', 'expired')),
  status_reason text CHECK (length(status_reason) <= 200),
  tested_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- One Telegram bot per install.
CREATE UNIQUE INDEX connection_one_telegram ON connection (kind) WHERE kind = 'telegram';

CREATE TABLE "grant" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  agent_id uuid REFERENCES agent (id) ON DELETE CASCADE,
  role text CHECK (role ~ '^[a-z][a-z_]{0,39}$'),
  project_id uuid REFERENCES project (id) ON DELETE CASCADE,
  level text NOT NULL CHECK (level IN ('read', 'use', 'write')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  -- An agent or a role, never both.
  CONSTRAINT grant_who CHECK ((agent_id IS NULL) <> (role IS NULL))
);
CREATE UNIQUE INDEX grant_agent ON "grant" (connection_id, agent_id, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE agent_id IS NOT NULL;
CREATE UNIQUE INDEX grant_role ON "grant" (connection_id, role, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE role IS NOT NULL;

CREATE TABLE spend (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid REFERENCES connection (id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  usd numeric(12, 6) NOT NULL CHECK (usd >= 0),
  purpose text NOT NULL CHECK (length(purpose) BETWEEN 1 AND 80),
  agent_id uuid REFERENCES agent (id),
  run_id uuid REFERENCES run (id),
  role text,
  -- False while it is the estimate reserved before the call; the real cost settles it.
  settled boolean NOT NULL DEFAULT false
);
CREATE INDEX spend_month ON spend (connection_id, at);

CREATE TABLE server_check (
  id bigserial PRIMARY KEY,
  server_id uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  at timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('check', 'survey')),
  ok boolean NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('owner', 'test', 'schedule', 'map')),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object')
);
CREATE INDEX server_check_recent ON server_check (server_id, kind, at DESC);

CREATE TABLE map_proposal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  brands jsonb NOT NULL CHECK (jsonb_typeof(brands) = 'array'),
  note text CHECK (length(note) <= 1000),
  proposal jsonb NOT NULL CHECK (jsonb_typeof(proposal) = 'object'),
  created jsonb CHECK (created IS NULL OR jsonb_typeof(created) = 'array'),
  created_at timestamptz
);
CREATE INDEX map_proposal_recent ON map_proposal (at DESC);

CREATE TABLE repo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 4),
  connection_id uuid REFERENCES connection (id) ON DELETE SET NULL,
  -- owner/name as GitHub writes it.
  full_name text NOT NULL CHECK (full_name ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'),
  default_branch text CHECK (length(default_branch) BETWEEN 1 AND 255),
  dir text,
  cloned_at timestamptz,
  no_ci_at timestamptz,
  UNIQUE (project_id, position)
);
-- A repo is in one project at most.
CREATE UNIQUE INDEX repo_once ON repo (lower(full_name));

CREATE TABLE project_server (
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  server_id uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  checks boolean NOT NULL DEFAULT true,
  deploy_dirs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(deploy_dirs) = 'array'),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, server_id)
);
CREATE INDEX project_server_server ON project_server (server_id);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
