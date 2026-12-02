-- One fixed process for every task (plan "One fixed process", step 2): a work item exists from
-- the brief on and carries the task's name (PHO-21). Its plans (the design plan, the build plan,
-- or a short task's plan) have no names of their own; their steps are PHO-21.d1 (design) and
-- PHO-21.1 (build or short). The gate never reads a work item: steps still run on "plan:<id>".
--
--   work_item         the task: its result, its path, the stage it is in, who does each stage
--   work_source       the brief's "What I read": each repo, project, file or design it rests on.
--                     A repo or project must resolve to a readable project, or the owner chose
--                     to go without it (without_at); the server checks this before the yes.
--   work_item_dep     one task waits for another (same files, or it uses the other's output)
--   work_tick         append-only: who ticked which exit check of which stage, and when
CREATE TABLE work_item (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         text NOT NULL,
  project_id         text CHECK (project_id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  lead_agent_id      text NOT NULL CHECK (length(lead_agent_id) BETWEEN 1 AND 100),
  title              text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  result             text NOT NULL CHECK (length(result) BETWEEN 1 AND 300),
  why                text NOT NULL CHECK (length(why) BETWEEN 1 AND 1000),
  path               text NOT NULL CHECK (path IN ('short', 'full')),
  phase              text NOT NULL DEFAULT 'brief' CHECK (phase IN ('brief', 'design', 'review', 'plan', 'build', 'verify', 'use', 'ship', 'retro', 'done', 'dropped')),
  revision           integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  origin             text NOT NULL CHECK (origin IN ('owner', 'lead')),
  -- The owner's chat message the brief answers (origin owner), or the proposal it used (lead).
  owner_message_id   uuid REFERENCES chat_message (id),
  proposal_source_id text UNIQUE CHECK (length(proposal_source_id) BETWEEN 1 AND 200),
  -- Who does each stage, decided at the brief ({"design": "agent:<id>", "verify": "owner", ...}).
  "cast"             jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof("cast") = 'object'),
  repair_counts      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(repair_counts) = 'object'),
  send_backs         integer NOT NULL DEFAULT 0 CHECK (send_backs BETWEEN 0 AND 2),
  stuck_reason       text CHECK (length(stuck_reason) BETWEEN 1 AND 1000),
  rank               integer,
  verifier           text CHECK (verifier = 'owner' OR verifier ~ '^agent:.{1,100}$'),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK ((origin = 'owner') = (owner_message_id IS NOT NULL)),
  CHECK ((origin = 'lead') = (proposal_source_id IS NOT NULL))
);
CREATE INDEX work_item_company ON work_item (company_id, created_at DESC);
CREATE INDEX work_item_message ON work_item (owner_message_id) WHERE owner_message_id IS NOT NULL;

CREATE TABLE work_source (
  work_item_id  uuid NOT NULL REFERENCES work_item (id) ON DELETE CASCADE,
  n             smallint NOT NULL CHECK (n BETWEEN 1 AND 8),
  kind          text NOT NULL CHECK (kind IN ('repo', 'project', 'file', 'design')),
  name          text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  -- A file or a design: the repo or project it is in, checked the same way.
  within        text CHECK (length(within) BETWEEN 1 AND 200),
  about         text CHECK (length(about) BETWEEN 1 AND 200),
  without_at    timestamptz,
  without_by    text CHECK (length(without_by) BETWEEN 1 AND 100),
  PRIMARY KEY (work_item_id, n),
  CHECK ((kind IN ('file', 'design')) = (within IS NOT NULL)),
  CHECK ((without_at IS NULL) = (without_by IS NULL))
);

CREATE TABLE work_item_dep (
  work_item_id  uuid NOT NULL REFERENCES work_item (id) ON DELETE CASCADE,
  waits_for_id  uuid NOT NULL REFERENCES work_item (id) ON DELETE CASCADE,
  reason        text NOT NULL CHECK (reason IN ('same_files', 'uses_output')),
  line          text NOT NULL CHECK (length(line) BETWEEN 1 AND 300),
  PRIMARY KEY (work_item_id, waits_for_id),
  CHECK (work_item_id <> waits_for_id)
);

-- A work item's name: exactly one of a plan, a task or a work item.
ALTER TABLE work_name ADD COLUMN work_item_id uuid UNIQUE REFERENCES work_item (id);
ALTER TABLE work_name DROP CONSTRAINT work_name_check;
ALTER TABLE work_name ADD CONSTRAINT work_name_one_check CHECK (num_nonnulls(plan_id, issue_id, work_item_id) = 1);

-- A plan of a work item, and its part in it. One live plan per role.
ALTER TABLE plan
  ADD COLUMN work_item_id uuid REFERENCES work_item (id),
  ADD COLUMN role text CHECK (role IN ('design', 'build', 'short')),
  ADD CONSTRAINT plan_work_role_check CHECK ((work_item_id IS NULL) = (role IS NULL));
CREATE UNIQUE INDEX plan_work_role ON plan (work_item_id, role) WHERE work_item_id IS NOT NULL AND status <> 'dropped';

CREATE TABLE work_tick (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id    text NOT NULL,
  work_item_id  uuid NOT NULL REFERENCES work_item (id),
  phase         text NOT NULL CHECK (phase IN ('brief', 'design', 'review', 'plan', 'build', 'verify', 'use', 'ship', 'retro')),
  revision      integer NOT NULL CHECK (revision >= 1),
  check_key     text NOT NULL CHECK (check_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  by_kind       text NOT NULL CHECK (by_kind IN ('machine', 'agent', 'owner')),
  by_id         text CHECK (length(by_id) BETWEEN 1 AND 100),
  ok            boolean NOT NULL,
  evidence      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(evidence) = 'object'),
  at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((by_kind = 'machine') = (by_id IS NULL))
);
CREATE INDEX work_tick_item ON work_tick (work_item_id, phase, check_key, at);

CREATE FUNCTION work_tick_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'work_tick is append-only';
END;
$$;
CREATE TRIGGER work_tick_append_only BEFORE UPDATE OR DELETE ON work_tick FOR EACH ROW EXECUTE FUNCTION work_tick_append_only();
