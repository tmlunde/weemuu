-- Many tasks (plan "One fixed process", step 12; choices 18, 21): each Weemuu does one step at a
-- time, across all tasks, in the owner's order.
--   work_item.rank  the owner's order, given at the brief (the next number in the company) and
--                   moved with ↑↓ on Work. A move never stops a running step and never puts a
--                   task ahead of what it waits for (work_item_dep).
--   plan.touches    the files and screens a build plan (or a short task's plan) changes. When its
--                   first step is about to start, a task that changes one of them while another
--                   task's build is under way waits for it (work_item_dep, same_files).
ALTER TABLE plan ADD COLUMN touches jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(touches) = 'array' AND jsonb_array_length(touches) <= 30);

UPDATE work_item w SET rank = r.n
  FROM (SELECT id, row_number() OVER (PARTITION BY company_id ORDER BY created_at, id) AS n FROM work_item) r
 WHERE r.id = w.id AND w.rank IS NULL;
CREATE INDEX work_item_rank ON work_item (company_id, rank);
