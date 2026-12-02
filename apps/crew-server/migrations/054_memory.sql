-- Memory (plan "Picking up where we left off", 26 Nov): short written notes a Weemuu reads
-- first, like a Claude Code session's memory files. Per project ("deploys go through ops") or per
-- Weemuu ("the owner wants answers in Norwegian"). The Tech Lead saves them (remember, with
-- Undo); the owner sees, edits and removes them. Notes are data, never permissions: the prompts
-- say a note can't grant access, add a tool or skip the owner's yes.
CREATE TABLE memory_note (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  text NOT NULL,
  scope       text NOT NULL CHECK (scope IN ('project', 'agent')),
  scope_id    text NOT NULL CHECK (length(scope_id) BETWEEN 1 AND 100),
  text        text NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  state       text NOT NULL DEFAULT 'kept' CHECK (state IN ('kept', 'removed')),
  by_type     text NOT NULL CHECK (by_type IN ('owner', 'lead')),
  by_id       text NOT NULL,
  -- The chat it was said in (a project id, or '' for a Weemuu's own chat), for the line with Undo.
  chat        text,
  at          timestamptz NOT NULL DEFAULT now(),
  removed_at  timestamptz,
  CHECK ((state = 'removed') = (removed_at IS NOT NULL))
);
CREATE INDEX memory_note_scope ON memory_note (company_id, scope, scope_id, state);

-- A Weemuu's own chat resumes its claude session too: its row uses project_id '' (no project).
COMMENT ON TABLE lead_session IS 'The claude session a chat resumes: a project chat (project_id) or a Weemuu''s own chat (project_id = '''').';
