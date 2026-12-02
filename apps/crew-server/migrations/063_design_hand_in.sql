-- The design hand-in (plan "One fixed process", step 5): the Designer's journeys, states and
-- list of changes for one revision of a work item, the files it handed in (HTML, SVG or
-- pictures, kept in Weemuu's data folder), Weemuu's own renders of them, and its reference check.
--
--   design_hand_in  one per work item and revision. files: [{n, path, kind, journey, state,
--                   scripts, bytes, renders: [{width, theme, name}]}]. render_note says plainly
--                   why there are no renders (a Mac, no see kit). refs were all checked at
--                   refs_commit before the hand-in was taken: a bad one refuses it.
--   design_change   the changes, numbered from 1, each answered Yes or No on the
--                   design-and-plan card (step 6).
CREATE TABLE design_hand_in (
  work_item_id     uuid NOT NULL REFERENCES work_item (id) ON DELETE CASCADE,
  revision         integer NOT NULL CHECK (revision >= 1),
  company_id       text NOT NULL,
  agent_id         text NOT NULL CHECK (length(agent_id) BETWEEN 1 AND 100),
  "commit"         text NOT NULL CHECK ("commit" ~ '^[0-9a-f]{40}$'),
  journeys         jsonb NOT NULL CHECK (jsonb_typeof(journeys) = 'array' AND jsonb_array_length(journeys) BETWEEN 1 AND 6),
  files            jsonb NOT NULL CHECK (jsonb_typeof(files) = 'array' AND jsonb_array_length(files) BETWEEN 1 AND 12),
  render_note      text CHECK (length(render_note) BETWEEN 1 AND 500),
  refs             jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(refs) = 'array'),
  refs_commit      text CHECK (refs_commit ~ '^[0-9a-f]{40}$'),
  refs_checked_at  timestamptz NOT NULL,
  at               timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (work_item_id, revision)
);

CREATE TABLE design_change (
  work_item_id  uuid NOT NULL,
  revision      integer NOT NULL,
  n             smallint NOT NULL CHECK (n BETWEEN 1 AND 6),
  text          text NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  answer        text CHECK (answer IN ('yes', 'no')),
  answered_at   timestamptz,
  PRIMARY KEY (work_item_id, revision, n),
  FOREIGN KEY (work_item_id, revision) REFERENCES design_hand_in (work_item_id, revision) ON DELETE CASCADE,
  CHECK ((answer IS NULL) = (answered_at IS NULL))
);
