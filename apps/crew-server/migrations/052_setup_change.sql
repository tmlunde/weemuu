-- Weemuu's own setup, changed from the chat (weemuu should be
-- as flexible as a coding agent at fixing its own setup). The Tech Lead moves a project under a
-- main project, renames one, or starts a main project, when the owner asks for it; each change
-- is kept here with what it was before, so the owner can undo it from the chat. A permission
-- the Tech Lead asks for waits here ('waiting') until the owner gives it from the project chat.
CREATE TABLE setup_change (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  text NOT NULL,
  agent_id    text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('move', 'rename', 'give')),
  project_id  text NOT NULL,
  -- The chat it was asked in (a project's chat), or NULL for the Tech Lead's own chat.
  chat_project_id text,
  before      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(before) = 'object'),
  after       jsonb NOT NULL CHECK (jsonb_typeof(after) = 'object'),
  summary     text NOT NULL CHECK (length(summary) BETWEEN 1 AND 300),
  state       text NOT NULL CHECK (state IN ('done', 'undone', 'waiting')),
  at          timestamptz NOT NULL DEFAULT now(),
  undone_at   timestamptz,
  CHECK ((state = 'undone') = (undone_at IS NOT NULL)),
  CHECK ((kind = 'give') = (state = 'waiting'))
);
CREATE INDEX setup_change_chat ON setup_change (company_id, chat_project_id, at);
CREATE INDEX setup_change_project ON setup_change (company_id, project_id, state);
