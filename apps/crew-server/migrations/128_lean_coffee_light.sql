-- earnest.io's light on the coffee machine (docs/plans/coffee.md C5): when the light where the owner
-- is turns rare or rarer, one Weemuu says so, with where to look: at most once a week, kept as its
-- own coffee_day slot, 'light' (lean/coffee.ts). The weather itself is read live, never stored.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE coffee_day DROP CONSTRAINT coffee_day_slot_check;
ALTER TABLE coffee_day ADD CONSTRAINT coffee_day_slot_check CHECK (slot IN ('morning', 'afternoon', 'light'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
