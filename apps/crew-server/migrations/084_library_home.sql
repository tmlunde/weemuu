-- The design library is where design lives.
-- L1: a library item that comes from a task's hand-in points at it, so its picture is Weemuu's own
-- render of that hand-in and "Open full size" opens the task. {src: 'design', workItemId, name,
-- revision, n} or {src: 'pages', issueId, name, commit, n}. Only Weemuu writes it (spaces.ts).
ALTER TABLE view_item ADD COLUMN design_ref jsonb CHECK (design_ref IS NULL OR jsonb_typeof(design_ref) = 'object');

-- L2: the owner cleared a view's keeper on purpose, so Weemuu doesn't put the Designer back.
ALTER TABLE project_view ADD COLUMN keeper_cleared_at timestamptz;

-- L3: the owner's comments on a library item. The words as written; shown as text only.
CREATE TABLE view_item_comment (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  text NOT NULL,
  item_id     uuid NOT NULL REFERENCES view_item (id) ON DELETE CASCADE,
  body        text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  -- The Weemuus it @mentions, by agent id, checked against the company's names when written.
  mentions    text[] NOT NULL DEFAULT '{}',
  -- What was done with it: {sentBack: '<inbox item id>'} or {proposed: '<source id>'}.
  done        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX view_item_comment_item ON view_item_comment (item_id, created_at);
