-- Plan first (plan doc, "Plan first: how the owner approves work", decided 18 Nov). The
-- Tech Lead proposes one plan for a goal; the owner approves it once, and Crew then starts
-- its steps one at a time through the gate. A plan is approved as a whole.
--   steps            [{id: "s1", title, goal, agentId, doneWhen: [..], review: bool}], in order
--   owner_decisions  [{question, options: [..], recommended: <index into options>}]
--   done_when        the plan's own done-when lines
--   cost_cap_usd     the lead's estimate; the plan's runs must stay under it
--   branch           where the plan's work comes together in the shared sandbox copy
CREATE TABLE plan (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       text NOT NULL,
  lead_agent_id    text NOT NULL,
  goal             text NOT NULL CHECK (length(goal) BETWEEN 1 AND 1000),
  summary          text NOT NULL CHECK (length(summary) BETWEEN 1 AND 2000),
  steps            jsonb NOT NULL CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 8),
  owner_decisions  jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(owner_decisions) = 'array'),
  done_when        jsonb NOT NULL CHECK (jsonb_typeof(done_when) = 'array' AND jsonb_array_length(done_when) BETWEEN 1 AND 5),
  cost_cap_usd     numeric(8, 2) NOT NULL CHECK (cost_cap_usd > 0 AND cost_cap_usd <= 100),
  status           text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'done', 'dropped')),
  owner_note       text,
  approved_by      text,
  approved_at      timestamptz,
  branch           text NOT NULL UNIQUE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((status IN ('approved', 'done')) = (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);

CREATE INDEX plan_company ON plan (company_id, created_at DESC);

-- A plan goes to the owner as one queue item of its own kind.
ALTER TABLE inbox_item DROP CONSTRAINT inbox_item_kind_check;
ALTER TABLE inbox_item ADD CONSTRAINT inbox_item_kind_check CHECK (kind IN
  ('proposal', 'result_to_review', 'access', 'always_ask', 'stuck', 'budget_warning', 'hire', 'plan'));
