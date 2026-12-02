-- Two design library sections: "rules" (the owner's Never rules, Selected, Simple,
-- Yellow) and "space" (spacing, corners, touch targets, focus, motion). Weemuu's own library is
-- served from code (packages/shared template-library.ts) and needs no rows; this only lets
-- "Start from Weemuu's library" (lean/library.ts copyTemplate) copy those sections into a brand's
-- library, which adds what the brand lacks, so pressing it again brings an older copy up to date.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE design_item DROP CONSTRAINT design_item_section_check;
ALTER TABLE design_item ADD CONSTRAINT design_item_section_check
  CHECK (section IN ('rules', 'logo', 'creatures', 'colour', 'type', 'space', 'icons', 'voice', 'components', 'screens'));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
