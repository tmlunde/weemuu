-- Project chats with the Tech Lead (plan "Chat with the Tech Lead", step 1). A message with a
-- project_id belongs to that project's chat; one without is the agent's own chat, as before.
-- lead_session keeps the claude session the project chat continues (--resume), so the Tech
-- Lead remembers the conversation and what it read. One per project and agent.
ALTER TABLE chat_message ADD COLUMN project_id text;

CREATE INDEX chat_message_project_thread ON chat_message (company_id, project_id, agent_id, created_at DESC) WHERE project_id IS NOT NULL;

CREATE TABLE lead_session (
  company_id  text NOT NULL,
  project_id  text NOT NULL,
  agent_id    text NOT NULL,
  session_id  uuid NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  used_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, project_id, agent_id)
);
