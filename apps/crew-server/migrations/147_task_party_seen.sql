-- The release party (lean/party.ts): when the owner watched a live task's party. Needs you shows
-- the party once, until it is watched, on any device. Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE task ADD COLUMN party_seen_at timestamptz;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
