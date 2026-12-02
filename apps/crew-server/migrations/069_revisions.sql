-- A change to a running task (plan "One fixed process", step 11; S5, the owner's yes at merge):
--   work_change            the Tech Lead's change to a task that is past its plan (or a short task
--                          that needs the full path, or a failed check that says the design missed
--                          a case). Each approved part is listed on the card with whether it
--                          changes (parts). Its yes raises the task's revision; one waits at a time.
--   task_contract.superseded_by
--                          a running (or done) step whose own text the change replaced: the id of
--                          the step that starts again under the new text. Not a new stage: the
--                          gate reads stage, and a superseded step is dropped (or stays done)
--                          there; its plan carries on.
--   inbox_item.replaced_by the revision that withdrew a waiting item (status withdrawn): a press
--                          on it says "This was replaced by revision 2 of PHO-21".
--   inbox_item.paperclip_closed_at
--                          when Weemuu rejected a withdrawn item's Paperclip approval, so a late
--                          decision there finds it closed (and changes nothing either way).
CREATE TABLE work_change (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id     text NOT NULL,
  work_item_id   uuid NOT NULL REFERENCES work_item (id),
  -- The revision it was proposed against; its yes makes revision + 1.
  revision       integer NOT NULL CHECK (revision >= 1),
  lead_agent_id  text NOT NULL CHECK (length(lead_agent_id) BETWEEN 1 AND 100),
  -- Who asked: the Tech Lead (from the owner's words), the builder of a short task, a failed check.
  origin         text NOT NULL CHECK (origin IN ('lead', 'builder', 'check')),
  why            text NOT NULL CHECK (length(why) BETWEEN 1 AND 1000),
  new_result     text CHECK (length(new_result) BETWEEN 1 AND 300),
  design_how     text CHECK (length(design_how) BETWEEN 1 AND 1000),
  new_done_when  jsonb CHECK (jsonb_typeof(new_done_when) = 'array'),
  -- [{id, title, goal, doneWhen}]: the plan's steps whose text changes.
  new_steps      jsonb CHECK (jsonb_typeof(new_steps) = 'array'),
  new_cap_usd    numeric(8, 2) CHECK (new_cap_usd > 0 AND new_cap_usd <= 100),
  design_cap_usd numeric(8, 2) CHECK (design_cap_usd > 0 AND design_cap_usd <= 10),
  new_path       text CHECK (new_path = 'full'),
  reentry        text NOT NULL CHECK (reentry IN ('design', 'plan')),
  parts          jsonb NOT NULL CHECK (jsonb_typeof(parts) = 'array'),
  plan_id        uuid REFERENCES plan (id),
  status         text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'dropped', 'withdrawn')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  decided_at     timestamptz,
  CHECK ((status = 'waiting') = (decided_at IS NULL)),
  CHECK ((reentry = 'design') = (design_cap_usd IS NOT NULL))
);
CREATE UNIQUE INDEX work_change_waiting ON work_change (work_item_id) WHERE status = 'waiting';

ALTER TABLE task_contract ADD COLUMN superseded_by text CHECK (superseded_by ~ '^s[0-9]{1,3}$');

ALTER TABLE inbox_item
  ADD COLUMN replaced_by integer CHECK (replaced_by >= 2),
  ADD COLUMN paperclip_closed_at timestamptz,
  ADD CONSTRAINT inbox_item_withdrawn_check CHECK ((status = 'withdrawn') = (replaced_by IS NOT NULL));
