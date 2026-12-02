-- Culture and ways of thinking (words in lean/culture.ts). Same schema rule as 088
-- (runs/schema.ts).
--   agent.way      how this Weemuu thinks: explorer, maker, finisher or skeptic; null for none.
--                  Backfilled from the role, as lean/culture.ts wayFor gives new hires.
--   owner.culture  the 0 to 2 culture styles the owner picked to lead, from the eight.
--   owner.way      how the owner thinks, the same four; null until they say.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE agent ADD COLUMN way text CHECK (way IN ('explorer', 'maker', 'finisher', 'skeptic'));
ALTER TABLE owner ADD COLUMN way text CHECK (way IN ('explorer', 'maker', 'finisher', 'skeptic'));
ALTER TABLE owner ADD COLUMN culture text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(culture) <= 2
         AND culture <@ ARRAY['learning', 'purpose', 'enjoyment', 'caring', 'results', 'order', 'authority', 'safety']::text[]
         AND (cardinality(culture) < 2 OR culture[1] <> culture[2]));

UPDATE agent SET way = CASE role
  WHEN 'designer' THEN 'explorer' WHEN 'industrial_designer' THEN 'explorer'
  WHEN 'engineer' THEN 'maker' WHEN 'builder' THEN 'maker'
  WHEN 'tech_lead' THEN 'finisher' WHEN 'ops' THEN 'finisher'
  WHEN 'tester' THEN 'skeptic' WHEN 'qa' THEN 'skeptic'
END;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
