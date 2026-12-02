-- The watchdog reads the task log in seq order and acts on breaks it finds there.
-- watchdog_cursor holds the last seq it has handled (one row).
CREATE TABLE watchdog_cursor (
  id        boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_seq  bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO watchdog_cursor DEFAULT VALUES;

-- At most 2 proposals per agent per week (plan section 2, proposal_allowance). A task an
-- agent creates itself is cancelled and, while the agent has proposals left, turned into
-- one. One row per proposal, keyed by the Paperclip event, so handling an event twice
-- (after a crash) can't use up two.
CREATE TABLE proposal_allowance (
  event_id    text PRIMARY KEY,
  agent_id    text NOT NULL,
  week        date NOT NULL, -- Monday of the ISO week, UTC
  issue_id    text NOT NULL,
  claimed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX proposal_allowance_agent_week ON proposal_allowance (agent_id, week);
