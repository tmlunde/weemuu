-- Watch the work in SolidCraft (lean/solidcraft-view.ts): the owner's switch on Tools › SolidCraft.
-- On, each stage a Weemuu with the solidcraft kit saves (.sc in its folder) is copied to Weemuu's own
-- folder and shown in a read-only SolidCraft window on this Mac, which Weemuu drives, never the
-- Weemuu. Off by default. Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE owner ADD COLUMN solidcraft_view boolean NOT NULL DEFAULT false;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
