-- Chats (plan section 1 and the data model's chat_message): the owner talks to an agent.
-- A chat can never start work. The agent's reply may raise one item in the owner's queue
-- (propose_task or ask_owner); that item is linked on the agent's message.
--   sender       owner or agent
--   attachments  reserved for files the owner adds (none yet)
--   inbox_item   the queue item the reply raised, if any
CREATE TABLE chat_message (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   text NOT NULL,
  agent_id     text NOT NULL,
  sender       text NOT NULL CHECK (sender IN ('owner', 'agent')),
  text         text NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  attachments  jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(attachments) = 'array'),
  inbox_item   uuid REFERENCES inbox_item (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (inbox_item IS NULL OR sender = 'agent')
);

CREATE INDEX chat_message_thread ON chat_message (company_id, agent_id, created_at DESC);
