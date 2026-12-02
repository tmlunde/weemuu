-- "Give it another round" (plan "@ mentions" 9g, the owner's WEE-16 case, 28 Nov): a task the
-- owner sent back SEND_BACKS_LIMIT (2) times stops; each press of "Give it another round" on its
-- Stuck item allows exactly one more round. The limit a send-back is checked against is
-- SEND_BACKS_LIMIT + extra_rounds; the default limit stays 2, and only the owner's decision on
-- the Stuck item raises extra_rounds (flow.ts), by one.
ALTER TABLE task_contract
  ADD COLUMN extra_rounds integer NOT NULL DEFAULT 0 CHECK (extra_rounds >= 0);
