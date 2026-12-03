-- What they may bring up (docs/plans/coffee.md, C2): the owner's say over the coffee machine,
-- lean/coffee-settings.ts. owner.coffee: {topics: {done, outside, city, starter}, city: {name, lat,
-- lon} | null, industries: [..≤6], sources: [{url, host}..≤10], chattiness: morning | few | off};
-- '{}' means the defaults. coffee_day gains its slot: the morning's lines, and with "a few times a
-- day" one more line after lunch.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE owner ADD COLUMN coffee jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(coffee) = 'object');

ALTER TABLE coffee_day ADD COLUMN slot text NOT NULL DEFAULT 'morning' CHECK (slot IN ('morning', 'afternoon'));
ALTER TABLE coffee_day DROP CONSTRAINT coffee_day_pkey;
ALTER TABLE coffee_day ADD PRIMARY KEY (day, slot);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
