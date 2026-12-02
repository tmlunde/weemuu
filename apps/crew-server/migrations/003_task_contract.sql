-- Crew's side of each task: the contract the owner approves before any work starts.
-- One row per Paperclip issue. Stages follow @workforce/tasks (session 7). The approval
-- gate lets a run go ahead only while its issue's contract is approved, working or in review.

CREATE TABLE task_contract (
  issue_id     text PRIMARY KEY,
  company_id   text NOT NULL,
  agent_id     text,
  goal         text NOT NULL CHECK (length(trim(goal)) > 0),
  done_when    jsonb NOT NULL CHECK (
                 jsonb_typeof(done_when) = 'array' AND jsonb_array_length(done_when) BETWEEN 1 AND 3
               ),
  stage        text NOT NULL DEFAULT 'proposed'
                 CHECK (stage IN ('proposed', 'approved', 'working', 'review', 'stuck', 'done', 'dropped')),
  approved_at  timestamptz,
  approved_by  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  -- Past "proposed", a contract must have been approved (except when dropped unapproved).
  CHECK (stage IN ('proposed', 'dropped') OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);

CREATE INDEX task_contract_company_stage ON task_contract (company_id, stage);
