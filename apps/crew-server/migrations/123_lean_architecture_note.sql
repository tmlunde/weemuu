-- How a project runs when the repo can't say it all (Made of › Architecture; lean/architecture-note.ts):
--   view.site       what the architecture read found about publishing (spaces/static-site.ts):
--                   {hosting: {host, name, domain, branch, build, from, sure} | null, services: [{name, what}]}
--   view.owner_note the owner's own words on how it runs ("GitHub Pages", "a Raspberry Pi in the
--                   office"); the owner's truth, never overwritten by a Weemuu
--   view.note_at    when the owner wrote it
--   view.explained  the keeper's explanation of the note and the read, strict JSON checked by the
--                   server: {text, parts, links, runs, questions, by, at, runId, fallback}
-- The explanation is a no-tools run of kind describe, so its cost is recorded like every run's.
-- Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE view ADD COLUMN site jsonb CHECK (site IS NULL OR jsonb_typeof(site) = 'object');
ALTER TABLE view ADD COLUMN owner_note text CHECK (length(owner_note) BETWEEN 1 AND 500);
ALTER TABLE view ADD COLUMN note_at timestamptz;
ALTER TABLE view ADD COLUMN explained jsonb CHECK (explained IS NULL OR jsonb_typeof(explained) = 'object');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
