-- A design library section for sound: Weemuu's voices, each one's own sound, the signature and the
-- music (packages/ui/src/sound.ts). Like the creatures it is Weemuu's own and served from code
-- (packages/shared template-library.ts), so it needs no rows; this only keeps the section's name
-- allowed everywhere a section is checked, as 119 did for rules and space.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE design_item DROP CONSTRAINT design_item_section_check;
ALTER TABLE design_item ADD CONSTRAINT design_item_section_check
  CHECK (section IN ('rules', 'logo', 'creatures', 'sound', 'colour', 'type', 'space', 'icons', 'voice', 'components', 'screens'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
