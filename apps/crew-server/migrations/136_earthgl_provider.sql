-- earth.gl's light and weather (coffee C5) is provider 'earthgl' again. Builds from 0.2.0-rc.47 to
-- rc.50 called it 'earnestio' and asked a host that doesn't exist, so a key saved then is moved over
-- and tested again (status 'untested'), with its label. Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

UPDATE connection
   SET provider = 'earthgl',
       label = CASE WHEN label = 'earnest.io' THEN 'earth.gl' ELSE label END,
       status = 'untested',
       status_reason = NULL
 WHERE kind = 'api_key' AND provider = 'earnestio';

SELECT set_config('search_path', current_setting('crew.home_path'), true);
