-- A Writer thinks like a Finisher (H1, owner 2 Dec; lean/culture.ts wayFor). 114 backfilled every
-- other role's way; Writers it left without one get it now. A way the owner set stays.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

UPDATE agent SET way = 'finisher' WHERE role = 'writer' AND way IS NULL;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
