-- The coffee machine on Home (docs/plans/coffee.md, C1): once a morning, one or two lines from the
-- Weemuus about what happened yesterday, made from facts Weemuu already has (lean/coffee.ts). One
-- row per day in the owner's time zone; no row on a quiet day. lines: [{agentId, text, at, ref,
-- projectId, plain}], at most two, each at most 280 characters. run_id: the run that wrote them,
-- null when they are the plain fact lines (no Claude, or two bad answers).
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE coffee_day (
  day date PRIMARY KEY,
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 2),
  run_id uuid,
  made_at timestamptz NOT NULL DEFAULT now()
);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
