-- The coffee machine's rare surprises and From outside (docs/plans/coffee.md C6): coffee_day gains the
-- slots 'surprise' (at most one a week with the light: the first snow of the season, a repo's first
-- commit's anniversary, a palette from today's sky; lean/coffee.ts surpriseSlot) and 'outside' (one item
-- a morning from the owner's own sources). A surprise line carries its kind, and a palette its colours.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE coffee_day DROP CONSTRAINT coffee_day_slot_check;
ALTER TABLE coffee_day ADD CONSTRAINT coffee_day_slot_check CHECK (slot IN ('morning', 'afternoon', 'light', 'starter', 'surprise', 'outside'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
