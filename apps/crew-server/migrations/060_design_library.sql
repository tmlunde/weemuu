-- The design library (design spec D1, review 2 "lib" and "lib-item"). A designs item can name
-- the library section it belongs to; a project's item can override one of its brand's items
-- (it sits next to it in the project's library, and the brand's item stays as it is for every
-- other project); and a value the keeper doesn't know is never shown as a [placeholder]: its
-- label is kept in `unknown` and asked of the owner once in Needs you (spaces.ts report).
ALTER TABLE view_item
  ADD COLUMN section   text CHECK (section IN ('logo', 'colour', 'type', 'icons', 'voice', 'components', 'screens')),
  ADD COLUMN overrides uuid REFERENCES view_item (id) ON DELETE SET NULL,
  ADD COLUMN unknown   text[] NOT NULL DEFAULT '{}' CHECK (cardinality(unknown) <= 12);

ALTER TABLE view_item ADD CONSTRAINT view_item_section_designs CHECK (section IS NULL OR view_kind = 'designs');
-- Screens belong to a project, never to a whole brand.
ALTER TABLE view_item ADD CONSTRAINT view_item_screens_project CHECK (section IS DISTINCT FROM 'screens' OR project_id IS NOT NULL);
-- Only a project's item overrides, and never itself.
ALTER TABLE view_item ADD CONSTRAINT view_item_overrides_project CHECK (overrides IS NULL OR (project_id IS NOT NULL AND overrides <> id));
