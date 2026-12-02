-- Queue decisions move tasks (plan section 3). The owner's decision on a proposal, a
-- result or a stuck task changes the contract's stage in the same transaction as the
-- decision; the worker then brings Paperclip's issue in line.
--   send_backs    results sent back so far; the second one marks the task stuck
--   stuck_reason  why it is stuck (sendBacks for now)
--   owner_note    the owner's last reason, passed on to the agent
--   synced_stage  the stage Paperclip's issue was last brought in line with
ALTER TABLE task_contract
  ADD COLUMN send_backs   integer NOT NULL DEFAULT 0 CHECK (send_backs >= 0),
  ADD COLUMN stuck_reason text,
  ADD COLUMN owner_note   text,
  ADD COLUMN synced_stage text;

-- Contracts from before this point are already where they should be in Paperclip.
UPDATE task_contract SET synced_stage = stage;
