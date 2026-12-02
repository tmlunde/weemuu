-- Weemuu without Paperclip, part 5 (Chat: chat.html, one thread service; lean spec §2): one
-- thread table and one message table replace chat_message, chat_connect and lead_session, for a
-- Weemuu's own threads, project and task threads and Weemuu↔Weemuu threads alike.
--   chat         a thread: its title, its context (a project, a task by name; the task table
--                comes in part 7, so task_ref has no foreign key yet), its own mode (null: each
--                member's), pinned, closed (a done task's threads: read-only, out of Recent),
--                when the owner last read it
--                A Weemuu↔Weemuu thread (ask_agent) has parent_chat_id (the thread it was asked
--                from) and peer_agent_id (the Weemuu asked); the owner reads it, never writes.
--   chat_member  the Weemuus in a thread, in the order they joined (the first answers unless
--                another is named), each with its claude session in this thread
--   message      one line: the owner's, a Weemuu's, or Weemuu's own (a stop line); a reply's
--                run, its tool calls folded (calls, seconds, what it looked at), and an ask
--                card's peer thread
-- No company_id (one install, one team). Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE chat (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT 'New conversation' CHECK (length(title) BETWEEN 1 AND 120),
  -- Set once the owner renames it; until then the first message names it.
  titled boolean NOT NULL DEFAULT false,
  project_id uuid REFERENCES project (id) ON DELETE SET NULL,
  task_ref text CHECK (task_ref ~ '^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}$'),
  mode text CHECK (mode IN ('plan', 'design', 'manual', 'accept_edits', 'auto')),
  pinned boolean NOT NULL DEFAULT false,
  closed_at timestamptz,
  seen_at timestamptz,
  parent_chat_id uuid REFERENCES chat (id) ON DELETE CASCADE,
  peer_agent_id uuid REFERENCES agent (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_peer CHECK ((parent_chat_id IS NULL) = (peer_agent_id IS NULL))
);
CREATE INDEX chat_recent ON chat (last_activity_at DESC);
CREATE INDEX chat_project ON chat (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX chat_task ON chat (task_ref) WHERE task_ref IS NOT NULL;
CREATE INDEX chat_parent ON chat (parent_chat_id) WHERE parent_chat_id IS NOT NULL;

CREATE TABLE chat_member (
  chat_id uuid NOT NULL REFERENCES chat (id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES agent (id),
  position integer NOT NULL CHECK (position >= 0),
  session_id uuid,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, agent_id)
);
CREATE INDEX chat_member_agent ON chat_member (agent_id);

CREATE TABLE message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES chat (id) ON DELETE CASCADE,
  author text NOT NULL CHECK (author IN ('owner', 'agent', 'weemuu')),
  agent_id uuid REFERENCES agent (id),
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'ask', 'stop')),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  run_id uuid REFERENCES run (id),
  -- { calls, seconds, what, steps: [..] }: the reply's tool calls, folded like Claude Code's.
  tools jsonb CHECK (tools IS NULL OR jsonb_typeof(tools) = 'object'),
  ask_chat_id uuid REFERENCES chat (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT message_agent CHECK ((author = 'agent') = (agent_id IS NOT NULL)),
  CONSTRAINT message_ask CHECK (kind = 'ask' OR ask_chat_id IS NULL),
  -- A stop line is Weemuu's own: signed_out, usage_limit, paused or failed.
  CONSTRAINT message_stop CHECK (kind <> 'stop' OR (author = 'weemuu' AND body IN ('signed_out', 'usage_limit', 'paused', 'failed')))
);
CREATE INDEX message_chat ON message (chat_id, created_at);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
