-- The queue for one fixed process (plan "One fixed process", step 6):
--   kinds        design_plan (the design and the build plan, one card, step 6), change (a change
--                to a running task, step 11) and lesson (a retro's lesson, step 14). None of them
--                is ever answered with one press: Telegram and the pill give Open only (S6).
--   withdrawn    an item a newer revision replaced (step 11); decided_at is set, so
--                (status = 'waiting') = (decided_at IS NULL) still holds.
--   work_item_id the task the item is about, and the revision it was raised for: an answer to an
--   revision     older revision is refused.
--   answers      a multi-answer card's answers ({"changes": {"1": "yes"}, "plan": "approve"}).
ALTER TABLE inbox_item DROP CONSTRAINT IF EXISTS inbox_item_kind_check;
ALTER TABLE inbox_item ADD CONSTRAINT inbox_item_kind_check CHECK (kind IN
  ('proposal', 'result_to_review', 'access', 'always_ask', 'stuck', 'budget_warning', 'hire', 'plan', 'view', 'design_plan', 'change', 'lesson'));
ALTER TABLE inbox_item DROP CONSTRAINT IF EXISTS inbox_item_status_check;
ALTER TABLE inbox_item ADD CONSTRAINT inbox_item_status_check CHECK (status IN ('waiting', 'approved', 'sent_back', 'dropped', 'withdrawn'));
ALTER TABLE inbox_item
  ADD COLUMN work_item_id uuid REFERENCES work_item (id),
  ADD COLUMN revision integer CHECK (revision >= 1),
  ADD COLUMN answers jsonb CHECK (answers IS NULL OR jsonb_typeof(answers) = 'object'),
  ADD CONSTRAINT inbox_item_work_revision_check CHECK ((work_item_id IS NULL) = (revision IS NULL));
CREATE INDEX inbox_item_work ON inbox_item (work_item_id) WHERE work_item_id IS NOT NULL;
