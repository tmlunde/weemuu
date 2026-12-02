-- Names checked in chat (plan "@ mentions", step 2; mentions choices 4, 6, 12, 39). The server
-- checks every name in an owner's message again when it is sent (names/check.ts) and keeps the
-- result with the message, so Weemuu's own cards and a brief's "What I read" come from what
-- Weemuu checked, never from an answer's words.
--   chat_message.names         the check made at send for an owner row; for an agent row, the
--                              union checked again at reply time (step 4)
--   chat_message.speaker       the agent id of a guest who wrote this row (step 7); null is the
--                              thread's own Weemuu
--   chat_message.addressed_to  the guest an owner row addressed (step 7)
--   chat_message.quoted_from   the owner message a Connect answer quotes (step 5)
--   sender 'weemuu'            rows Weemuu writes itself (the pointer after Connect, step 5)
--   an empty text              only with attachments (step 8; the Telegram plan's step 3 too)
--   chat_connect               a Connect waiting for its project's scan, so the answer after it
--                              survives a restart and comes once (step 5)
--   inbox_item.note_names      the names checked in the owner's note on an item (step 7b)
ALTER TABLE chat_message
  ADD COLUMN names jsonb CHECK (names IS NULL OR (jsonb_typeof(names) = 'array' AND jsonb_array_length(names) <= 50)),
  ADD COLUMN speaker text CHECK (length(speaker) BETWEEN 1 AND 100),
  ADD COLUMN addressed_to text CHECK (length(addressed_to) BETWEEN 1 AND 100),
  ADD COLUMN quoted_from uuid REFERENCES chat_message (id);

ALTER TABLE chat_message DROP CONSTRAINT chat_message_sender_check;
ALTER TABLE chat_message ADD CONSTRAINT chat_message_sender_check CHECK (sender IN ('owner', 'agent', 'weemuu'));
ALTER TABLE chat_message DROP CONSTRAINT chat_message_text_check;
ALTER TABLE chat_message ADD CONSTRAINT chat_message_text_check
  CHECK (length(text) <= 4000 AND (length(text) >= 1 OR jsonb_array_length(attachments) > 0));
-- A guest writes agent rows only, and only the owner addresses one.
ALTER TABLE chat_message ADD CONSTRAINT chat_message_speaker_agent CHECK (speaker IS NULL OR sender = 'agent');
ALTER TABLE chat_message ADD CONSTRAINT chat_message_addressed_owner CHECK (addressed_to IS NULL OR sender = 'owner');

CREATE TABLE chat_connect (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       text NOT NULL,
  project_id       text NOT NULL,
  from_message_id  uuid NOT NULL REFERENCES chat_message (id),
  from_agent_id    text NOT NULL CHECK (length(from_agent_id) BETWEEN 1 AND 100),
  created_at       timestamptz NOT NULL DEFAULT now(),
  answered_at      timestamptz,
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);
CREATE INDEX chat_connect_open ON chat_connect (company_id, project_id) WHERE answered_at IS NULL;

ALTER TABLE inbox_item
  ADD COLUMN note_names jsonb CHECK (note_names IS NULL OR (jsonb_typeof(note_names) = 'array' AND jsonb_array_length(note_names) <= 50));
