-- Lessons (plan "One fixed process", step 14; choices 3 and 10; S10, the owner's yes at merge): a
-- memory note of the company, read by every Weemuu before it starts a stage. A retro proposes one;
-- only the owner's yes makes it active, and only an active lesson adds an exit check ("Lesson: …")
-- to its stage. Retiring one is the owner's too. A lesson is read as a note: it never grants anything.
--   memory_note.scope 'company'  a lesson; scope_id is the company id
--   stage         the stage whose checks it tightens
--   caught_by     what caught the miss ("Verify, the PHO-21 wrap at 390 px")
--   why           the retro's why line, shown on the proposed card
--   status        proposed (waits for the owner), active (a check of its stage), retired (no
--                 longer: its check is gone from tasks that hadn't ticked it), sent_back (Change
--                 it: back to the lead with the owner's note), dropped (Not a lesson)
--   work_item_id  the task whose retro proposed it; null for the ten the owner said yes to in the design
--   n             its number in the company: its check's key is lesson_<n>
--   when_text     the "when" the page shows ("design v1 · 26 Nov", "PHO-21 retro · 27 Nov")
--   activated_at  the owner's yes. A stage run that started before it isn't held by its check.
--   owner_note    the owner's note on Change it
--   round         raised again after an Undo: the queue item is lesson:<id>:<round>
-- lesson_seed: the company got its ten lessons once; a retired one is never brought back.
ALTER TABLE memory_note DROP CONSTRAINT IF EXISTS memory_note_scope_check;
ALTER TABLE memory_note ADD CONSTRAINT memory_note_scope_check CHECK (scope IN ('project', 'agent', 'company'));
ALTER TABLE memory_note
  ADD COLUMN stage text CHECK (stage IN ('brief', 'design', 'review', 'plan', 'build', 'verify', 'use', 'ship')),
  ADD COLUMN caught_by text CHECK (length(caught_by) BETWEEN 1 AND 200),
  ADD COLUMN why text CHECK (length(why) BETWEEN 1 AND 300),
  ADD COLUMN status text CHECK (status IN ('proposed', 'active', 'retired', 'sent_back', 'dropped')),
  ADD COLUMN work_item_id uuid REFERENCES work_item (id),
  ADD COLUMN n integer CHECK (n >= 1),
  ADD COLUMN when_text text CHECK (length(when_text) BETWEEN 1 AND 80),
  ADD COLUMN activated_at timestamptz,
  ADD COLUMN retired_at timestamptz,
  ADD COLUMN owner_note text CHECK (length(owner_note) <= 2000),
  ADD COLUMN round integer NOT NULL DEFAULT 1 CHECK (round >= 1),
  ADD CONSTRAINT memory_note_lesson_check CHECK ((scope = 'company') = (stage IS NOT NULL AND status IS NOT NULL AND n IS NOT NULL AND caught_by IS NOT NULL)),
  ADD CONSTRAINT memory_note_active_check CHECK (status IS NULL OR (status = 'active') <= (activated_at IS NOT NULL)),
  ADD CONSTRAINT memory_note_retired_check CHECK (status IS NULL OR (status = 'retired') = (retired_at IS NOT NULL));
CREATE UNIQUE INDEX memory_note_lesson_n ON memory_note (company_id, n) WHERE scope = 'company';
CREATE INDEX memory_note_lesson_stage ON memory_note (company_id, stage, status) WHERE scope = 'company';

CREATE TABLE lesson_seed (
  company_id text PRIMARY KEY CHECK (length(company_id) BETWEEN 1 AND 100),
  at         timestamptz NOT NULL DEFAULT now()
);
