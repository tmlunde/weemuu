-- Project spaces (plan doc, "Project spaces: one view per role", planned 18 Nov). A brand
-- groups projects; a project has a team and keeps one view per role (designs, architecture,
-- data, docs), each kept true by one agent, its keeper.
--   brand.shared                 what its projects share, in the owner's words
--   project.paperclip_project_id a Paperclip project it matches, for reference only: Crew
--                                never puts a task into a Paperclip project, because the
--                                gate refuses those (the project would choose where the
--                                agent works). Tasks are linked here, in view_item.task_ids.
--   project.repo_dir             a local folder Crew reads (never writes) to build the
--                                architecture view; null until the owner sets one
--   project_view.refresh_plan_id the running refresh: a one-step plan the owner started,
--                                under the plan's cost cap and through the gate
--   project_view.sources         the files the last scan of the repo read; partial when a
--                                limit stopped it early
--   view_item                    one thing a view holds; a brand's items (brand_id set) show
--                                in every project of the brand. Designs: one "real" per kind
--                                per project, and per brand, made real by the owner. Other
--                                views: "real" is what the sources say now (source_key names
--                                the scanned thing, so a rescan updates it), "retired" is gone.
--   view_flag                    where the view and reality disagree, one plain sentence
--                                each; cleared, not deleted, when its source reports again
--                                (the keeper's report_view, or Crew's scan of the repo)
CREATE TABLE brand (
  company_id  text NOT NULL,
  id          text NOT NULL CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  shared      text CHECK (length(shared) BETWEEN 1 AND 300),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id)
);

CREATE TABLE project (
  company_id            text NOT NULL,
  id                    text NOT NULL CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  brand_id              text,
  name                  text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  about                 text CHECK (length(about) BETWEEN 1 AND 300),
  paperclip_project_id  text CHECK (length(paperclip_project_id) BETWEEN 1 AND 100),
  repo_dir              text CHECK (length(repo_dir) BETWEEN 1 AND 1000),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, brand_id) REFERENCES brand (company_id, id)
);

CREATE TABLE project_member (
  company_id  text NOT NULL,
  project_id  text NOT NULL,
  agent_id    text NOT NULL CHECK (length(agent_id) BETWEEN 1 AND 100),
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, project_id, agent_id),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);

CREATE TABLE project_view (
  company_id       text NOT NULL,
  project_id       text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('designs', 'architecture', 'data', 'docs')),
  keeper_agent_id  text CHECK (length(keeper_agent_id) BETWEEN 1 AND 100),
  checked_at       timestamptz,
  refresh_plan_id  uuid REFERENCES plan (id),
  sources          jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(sources) = 'array'),
  partial          boolean NOT NULL DEFAULT false,
  PRIMARY KEY (company_id, project_id, kind),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);

CREATE TABLE view_item (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         text NOT NULL,
  project_id         text,
  brand_id           text,
  view_kind          text NOT NULL CHECK (view_kind IN ('designs', 'architecture', 'data', 'docs')),
  item_kind          text NOT NULL CHECK (item_kind ~ '^[a-z][a-z0-9-]{0,39}$'),
  title              text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  about              text CHECK (length(about) BETWEEN 1 AND 1000),
  url                text CHECK (url ~ '^https://' AND length(url) <= 2000),
  state              text NOT NULL DEFAULT 'progress' CHECK (state IN ('real', 'progress', 'retired')),
  by_agent_id        text,
  task_ids           text[] NOT NULL DEFAULT '{}' CHECK (cardinality(task_ids) <= 20),
  replaces           uuid REFERENCES view_item (id),
  facts              jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(facts) = 'array' AND jsonb_array_length(facts) <= 12),
  versions           jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(versions) = 'array' AND jsonb_array_length(versions) <= 50),
  approved_at        timestamptz,
  waiting_for_owner  boolean NOT NULL DEFAULT false,
  source_key         text CHECK (length(source_key) BETWEEN 1 AND 500),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK ((project_id IS NULL) <> (brand_id IS NULL)),
  CHECK (state <> 'real' OR approved_at IS NOT NULL OR view_kind <> 'designs'),
  CHECK (source_key IS NULL OR project_id IS NOT NULL),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, brand_id) REFERENCES brand (company_id, id) ON DELETE CASCADE
);

CREATE INDEX view_item_project ON view_item (company_id, project_id, view_kind);
CREATE INDEX view_item_brand ON view_item (company_id, brand_id, view_kind);
CREATE UNIQUE INDEX view_item_one_real_project ON view_item (company_id, project_id, view_kind, item_kind) WHERE state = 'real' AND project_id IS NOT NULL AND view_kind = 'designs';
CREATE UNIQUE INDEX view_item_one_real_brand ON view_item (company_id, brand_id, view_kind, item_kind) WHERE state = 'real' AND brand_id IS NOT NULL AND view_kind = 'designs';
CREATE UNIQUE INDEX view_item_source ON view_item (company_id, project_id, view_kind, source_key) WHERE source_key IS NOT NULL;

CREATE TABLE view_flag (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  text NOT NULL,
  project_id  text NOT NULL,
  view_kind   text NOT NULL,
  item_id     uuid REFERENCES view_item (id) ON DELETE CASCADE,
  sentence    text NOT NULL CHECK (length(sentence) BETWEEN 1 AND 300),
  source      text NOT NULL DEFAULT 'keeper' CHECK (source IN ('keeper', 'repo')),
  raised_at   timestamptz NOT NULL DEFAULT now(),
  cleared_at  timestamptz,
  FOREIGN KEY (company_id, project_id, view_kind) REFERENCES project_view (company_id, project_id, kind) ON DELETE CASCADE
);

CREATE INDEX view_flag_open ON view_flag (company_id, project_id, view_kind) WHERE cleared_at IS NULL;

-- A refresh is a one-step plan the owner started from a view: under its cost cap and through
-- the gate like any plan, but it ends without a "plan done" item; the view shows the result.
ALTER TABLE plan ADD COLUMN purpose text NOT NULL DEFAULT 'work' CHECK (purpose IN ('work', 'view_refresh'));

-- Making a design "the real one" for a whole brand is the owner's decision, in the queue.
ALTER TABLE inbox_item DROP CONSTRAINT inbox_item_kind_check;
ALTER TABLE inbox_item ADD CONSTRAINT inbox_item_kind_check CHECK (kind IN
  ('proposal', 'result_to_review', 'access', 'always_ask', 'stuck', 'budget_warning', 'hire', 'plan', 'view'));
