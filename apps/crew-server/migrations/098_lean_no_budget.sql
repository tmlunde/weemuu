-- Weemuu without Paperclip, part 8: no budgets (caps got in the way more than they helped). The
-- per-Weemuu monthly cap goes, and so does the budget warning ask. What a Weemuu spent this
-- month is SUM(run.cost_usd), which every run still records. Claude's own usage limit is not a
-- budget: it stays a stop line in the thread. Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE agent DROP COLUMN monthly_cap_usd;

UPDATE item SET payload = payload || jsonb_build_object('oldKind', kind), kind = 'always_ask' WHERE kind = 'budget_warning';
ALTER TABLE item DROP CONSTRAINT item_kind;
ALTER TABLE item ADD CONSTRAINT item_kind CHECK (kind IN ('access', 'plan', 'design_pick', 'question', 'comment', 'proposal', 'result_to_review', 'ship', 'lesson', 'stuck', 'hire', 'always_ask', 'change', 'design_plan', 'view'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
