-- The project chat's reply bar (plan "One fixed process", step 12; board section 10): a message
-- the owner sends while the thread shows one task is about that task, and the Tech Lead's reply
-- to it is too. The tray's filter shows a task's messages by this column, never by their text.
--   chat_message.work_item_id  the task the message is about; null for the rest of the chat.
ALTER TABLE chat_message ADD COLUMN work_item_id uuid REFERENCES work_item (id);
CREATE INDEX chat_message_work ON chat_message (work_item_id) WHERE work_item_id IS NOT NULL;
