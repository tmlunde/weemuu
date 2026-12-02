-- Plan "Fewer approvals", 1: an agent's question on its task goes to the Tech Lead first
-- (flow/lead-answers.ts). One row per question the Tech Lead looked at, so it is looked at
-- once: answered (the queue item is decided with the Tech Lead's note) or left to the owner.
CREATE TABLE lead_answer (
  source_id      text PRIMARY KEY,
  company_id     text NOT NULL,
  task_id        text NOT NULL,
  lead_agent_id  text NOT NULL,
  outcome        text NOT NULL CHECK (outcome IN ('thinking', 'answered', 'owner', 'failed')),
  note           text,
  reason         text,
  at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lead_answer_task ON lead_answer (task_id);
