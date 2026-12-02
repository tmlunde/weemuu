-- Weemuu without Paperclip, part 3 (projects and the library; lean spec §2): the tables New
-- project, Organise, Made of, Show and the library use, in the lean schema beside 088–090's.
-- project (089) already has key, about, access off|read|work|ship with access_at/access_by, and
-- push_roles; this adds that a level set by someone says who and when.
--   project_member       who keeps a project's views, and its lead
--   project_onboarding   New project's steps (clone, scan, servers, server map) and how far each got
--   project_description  Show's About: the Tech Lead's text and a fingerprint of the facts it was
--                        written from (not the facts themselves)
--   view                 a project's architecture, data or designs view: its keeper, last read, sources
--   part, part_link      architecture and data parts read from the repo, and what each connects to
--   flag                 "differs from the picture" sentences, from the repo or the keeper
--   design_item          a library item, of a brand or of one project, addressed by its id alone
--   design_picture       a small picture kept with an item
--   comment              the owner's comments on an item, with what was done about each
-- Same schema rule as 088 (runs/schema.ts): "lean" on a real install, "<schema>_lean" in a test.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

-- A level set by someone says who and when; the default 'read' a project is made with has neither.
ALTER TABLE project ADD CONSTRAINT project_access_who CHECK ((access_at IS NULL) = (access_by IS NULL));

CREATE TABLE project_member (
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES agent (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('keeper', 'lead')),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, agent_id, role)
);

CREATE TABLE project_onboarding (
  project_id uuid PRIMARY KEY REFERENCES project (id) ON DELETE CASCADE,
  -- { clone: {state, reason, at}, scan: {...} }: the steps Weemuu runs itself.
  steps jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(steps) = 'object'),
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project_description (
  project_id uuid PRIMARY KEY REFERENCES project (id) ON DELETE CASCADE,
  text jsonb CHECK (text IS NULL OR jsonb_typeof(text) = 'object'),
  -- sha256 of the facts it was written from: enough to tell a new read from an old one.
  fingerprint text CHECK (fingerprint ~ '^[0-9a-f]{16,64}$'),
  written_at timestamptz,
  read_at timestamptz,
  writer_id uuid REFERENCES agent (id) ON DELETE SET NULL,
  model text CHECK (length(model) <= 100),
  trigger text CHECK (trigger IN ('owner', 'read')),
  run_id uuid REFERENCES run (id) ON DELETE SET NULL,
  writing boolean NOT NULL DEFAULT false,
  error text CHECK (length(error) <= 500),
  CONSTRAINT description_written CHECK ((text IS NULL) = (written_at IS NULL))
);

CREATE TABLE view (
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('architecture', 'data', 'designs')),
  keeper_id uuid REFERENCES agent (id) ON DELETE SET NULL,
  checked_at timestamptz,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources) = 'array'),
  partial boolean NOT NULL DEFAULT false,
  synced_at timestamptz,
  synced_after text CHECK (length(synced_after) <= 80),
  PRIMARY KEY (project_id, kind)
);

CREATE TABLE part (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  view text NOT NULL CHECK (view IN ('architecture', 'data')),
  kind text NOT NULL CHECK (kind ~ '^[a-z_]{1,40}$'),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  about text CHECK (length(about) <= 4000),
  facts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(facts) = 'array'),
  state text NOT NULL DEFAULT 'real' CHECK (state IN ('real', 'progress', 'retired')),
  -- Stable across reads of the repo: what the part is and the file it comes from. Null: a keeper's.
  source_key text CHECK (length(source_key) <= 500),
  by_agent_id uuid REFERENCES agent (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX part_source ON part (project_id, view, source_key) WHERE source_key IS NOT NULL;

CREATE TABLE part_link (
  id bigserial PRIMARY KEY,
  from_id uuid NOT NULL REFERENCES part (id) ON DELETE CASCADE,
  -- The other part, or null for an end outside the repo (then `outside` names it).
  to_id uuid REFERENCES part (id) ON DELETE CASCADE,
  outside text CHECK (length(outside) BETWEEN 1 AND 200),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  how text NOT NULL CHECK (how IN ('needs', 'sends', 'uses')),
  why text NOT NULL CHECK (length(why) <= 300),
  position smallint NOT NULL DEFAULT 0,
  CONSTRAINT part_link_end CHECK ((to_id IS NULL) <> (outside IS NULL))
);
CREATE INDEX part_link_from ON part_link (from_id, position);

CREATE TABLE design_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- A brand's item or one project's, never both.
  brand_id uuid REFERENCES brand (id) ON DELETE CASCADE,
  project_id uuid REFERENCES project (id) ON DELETE CASCADE,
  section text CHECK (section IN ('logo', 'creatures', 'colour', 'type', 'icons', 'voice', 'components', 'screens')),
  kind text NOT NULL CHECK (kind ~ '^[a-z0-9_-]{1,40}$'),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  about text CHECK (length(about) <= 4000),
  facts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(facts) = 'array'),
  preview jsonb CHECK (preview IS NULL OR jsonb_typeof(preview) = 'object'),
  state text NOT NULL DEFAULT 'real' CHECK (state IN ('real', 'progress', 'retired')),
  origin text NOT NULL CHECK (origin IN ('read', 'template', 'keeper', 'owner')),
  overrides uuid REFERENCES design_item (id) ON DELETE SET NULL,
  unknown text[] NOT NULL DEFAULT '{}',
  source_key text CHECK (length(source_key) <= 500),
  by_agent_id uuid REFERENCES agent (id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT design_item_owner CHECK ((brand_id IS NULL) <> (project_id IS NULL))
);
CREATE UNIQUE INDEX design_item_brand_source ON design_item (brand_id, source_key) WHERE brand_id IS NOT NULL AND source_key IS NOT NULL;
CREATE UNIQUE INDEX design_item_project_source ON design_item (project_id, source_key) WHERE project_id IS NOT NULL AND source_key IS NOT NULL;

CREATE TABLE design_picture (
  item_id uuid PRIMARY KEY REFERENCES design_item (id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) <= 61440),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE flag (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES project (id) ON DELETE CASCADE,
  view text NOT NULL CHECK (view IN ('architecture', 'data', 'designs')),
  part_id uuid REFERENCES part (id) ON DELETE CASCADE,
  design_item_id uuid REFERENCES design_item (id) ON DELETE CASCADE,
  sentence text NOT NULL CHECK (length(sentence) BETWEEN 1 AND 500),
  source text NOT NULL CHECK (source IN ('repo', 'keeper')),
  raised_at timestamptz NOT NULL DEFAULT now(),
  cleared_at timestamptz,
  CONSTRAINT flag_one_item CHECK (part_id IS NULL OR design_item_id IS NULL)
);
CREATE INDEX flag_open ON flag (project_id, view) WHERE cleared_at IS NULL;

CREATE TABLE comment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES design_item (id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  mentions uuid[] NOT NULL DEFAULT '{}',
  -- What was done about it: [{action: 'send_back' | 'task', at, itemId}].
  done jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(done) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comment_item ON comment (item_id, created_at);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
