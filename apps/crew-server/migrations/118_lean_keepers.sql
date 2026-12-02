-- Weemuus keep things (docs/plans/keepers.md; lean/keeps.ts, lean/keeper-review.ts): one keeper
-- per design system and per codebase, and the keeper's review of a hand-in that touches what it
-- keeps. Same schema rule as 088 (runs/schema.ts).
--   brand.keeper_id         who keeps the brand's design system (its library); null: no one
--   repo.keeper_id          who keeps the codebase; null: no one
--   hand_in.keeper_review   [{keeperId, name, what, state looking|pass|send_back|couldnt, line, at, done_at}]
--   run kind 'review'       a keeper's no-tools review run, its cost recorded like every run's
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE brand ADD COLUMN keeper_id uuid REFERENCES agent (id) ON DELETE SET NULL;
ALTER TABLE repo ADD COLUMN keeper_id uuid REFERENCES agent (id) ON DELETE SET NULL;
ALTER TABLE hand_in ADD COLUMN keeper_review jsonb CHECK (keeper_review IS NULL OR jsonb_typeof(keeper_review) = 'array');

ALTER TABLE run DROP CONSTRAINT IF EXISTS run_kind_check;
ALTER TABLE run ADD CONSTRAINT run_kind_check CHECK (kind IN ('task', 'chat', 'trial', 'describe', 'map', 'lead_answer', 'ask_agent', 'draft', 'review'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
