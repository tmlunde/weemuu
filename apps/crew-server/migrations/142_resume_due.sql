-- An answer is never lost, and no task stalls in silence (docs/plans/stuck-work.md §1). Only adds.
-- Same schema rule as 088 (runs/schema.ts).
--   item.resume_due    the answer still has to reach the Weemuu that asked: set when lean/chats.ts
--                      resume takes it, cleared when its turn really starts; the gate's tick
--                      retries it when the Weemuu is free (a restart keeps it)
--   item.resume_tries  turns that failed to start for it; at MAX_RESUME_TRIES it is given up, said
--                      in the thread
--   task.nudges        turns given to a doing task that stalled (nothing running, asked or due);
--                      back to 0 when the step moves; at MAX_NUDGES the owner is asked instead
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE item ADD COLUMN resume_due boolean NOT NULL DEFAULT false;
ALTER TABLE item ADD COLUMN resume_tries smallint NOT NULL DEFAULT 0 CHECK (resume_tries >= 0);
CREATE INDEX item_resume_due ON item (answered_at) WHERE resume_due;
ALTER TABLE task ADD COLUMN nudges smallint NOT NULL DEFAULT 0 CHECK (nudges >= 0);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
