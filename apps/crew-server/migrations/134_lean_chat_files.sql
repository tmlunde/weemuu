-- Attachments in every chat (docs/plans/attachments.md; ). A file
-- is uploaded to its thread first (chat_file, message_id null), then sent with a message, which
-- keeps the sent files' shape in message.attachments. The bytes live under
-- <data>/chat-files/<chat id>/<file id>/<name>, written by crew-server only. A message may be only
-- files. Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE chat_file (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES chat (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '^[A-Za-z0-9][A-Za-z0-9._ ()-]{0,99}$'),
  type text NOT NULL CHECK (length(type) BETWEEN 3 AND 100),
  size integer NOT NULL CHECK (size BETWEEN 1 AND 26214400),
  -- How it is shown and read: image, video, pdf, text, office, file (lean/chat-files.ts).
  show text NOT NULL CHECK (show IN ('image', 'video', 'pdf', 'text', 'office', 'file')),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  member_id uuid REFERENCES member (id) ON DELETE SET NULL,
  message_id uuid REFERENCES message (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_file_chat ON chat_file (chat_id, created_at);
CREATE INDEX chat_file_message ON chat_file (message_id) WHERE message_id IS NOT NULL;

ALTER TABLE message ADD COLUMN attachments jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(attachments) = 'array' AND jsonb_array_length(attachments) <= 10);
ALTER TABLE message DROP CONSTRAINT message_body_check;
ALTER TABLE message ADD CONSTRAINT message_body_check CHECK (length(body) <= 20000 AND (length(body) >= 1 OR jsonb_array_length(attachments) > 0));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
