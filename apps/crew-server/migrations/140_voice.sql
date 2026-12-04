-- Weemuus speak (sound in chat): a Weemuu's voice, as the owner picked it when hiring it
-- (agent.voice: pitch, throat, tilt, breath, rattle, chirp; null = its own from its way and id), and
-- how each reply is said (message.voice: its sentences, each with a mood and its weighted words,
-- from the tags the Weemuu writes; the stored body never holds them). Only adds: same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE agent ADD COLUMN IF NOT EXISTS voice jsonb;
ALTER TABLE message ADD COLUMN IF NOT EXISTS voice jsonb;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
