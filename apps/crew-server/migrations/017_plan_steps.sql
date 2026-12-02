-- An approved plan's steps run as task contracts, one at a time, in order (plans/steps.ts).
--   task_contract.plan_id, plan_step  the plan and step ("s1"…) a contract carries out; its
--                                     approval is the plan's ("plan:<id>"), and only Crew
--                                     writes it
--   task_contract.plan_commit         the step's work as it came together on the plan's
--                                     branch; the next step starts only once it is set
--   plan.stopped                      why no further step starts until the owner decides
--   plan.stops                        how many times it stopped (each stop is its own item)
ALTER TABLE task_contract
  ADD COLUMN plan_id     uuid REFERENCES plan (id),
  ADD COLUMN plan_step   text,
  ADD COLUMN plan_commit text,
  ADD CHECK ((plan_id IS NULL) = (plan_step IS NULL)),
  ADD CHECK (plan_id IS NULL OR approved_by = 'plan:' || plan_id::text),
  ADD CHECK (approved_by IS NULL OR approved_by NOT LIKE 'plan:%' OR plan_id IS NOT NULL),
  ADD CHECK (plan_commit IS NULL OR (plan_id IS NOT NULL AND stage = 'done'));

CREATE UNIQUE INDEX task_contract_plan_step ON task_contract (plan_id, plan_step) WHERE plan_id IS NOT NULL;

ALTER TABLE plan
  ADD COLUMN stopped text CHECK (length(stopped) BETWEEN 1 AND 1000),
  ADD COLUMN stops   integer NOT NULL DEFAULT 0;

-- The owner may raise a stopped plan's cap past the lead's first estimate.
ALTER TABLE plan DROP CONSTRAINT plan_cost_cap_usd_check;
ALTER TABLE plan ADD CONSTRAINT plan_cost_cap_usd_check CHECK (cost_cap_usd > 0 AND cost_cap_usd <= 1000);

-- An approved plan can still be dropped (a step dropped, or the owner drops it when it
-- stops), so only approved and done need an approval, and proposed must have none.
ALTER TABLE plan DROP CONSTRAINT plan_check;
ALTER TABLE plan ADD CONSTRAINT plan_approval_check CHECK (
  (status NOT IN ('approved', 'done') OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
  AND (status <> 'proposed' OR (approved_at IS NULL AND approved_by IS NULL))
);
