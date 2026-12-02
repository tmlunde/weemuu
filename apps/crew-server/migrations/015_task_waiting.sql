-- An agent's question about its working task (ask_owner) pauses the task until the owner
-- answers. Crew sets the Paperclip issue to blocked, so Paperclip stops re-waking the agent,
-- and the gate refuses any run on the task that starts after the question.
--   waiting_item   the question's queue item (its source_id, ask_owner:<id>); one at a time
--   waiting_since  when it was asked: runs created after it are refused until the answer
ALTER TABLE task_contract
  ADD COLUMN waiting_item  text,
  ADD COLUMN waiting_since timestamptz,
  ADD CHECK ((waiting_item IS NULL) = (waiting_since IS NULL));
