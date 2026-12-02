-- The design library from the prototype (docs/plans/design-library.md, section 3). Each library
-- item can carry a structured preview, says where it came from, and has its own slot:
--   preview      {kind, ...params}: a few safe parameters per kind, drawn by the page; never markup
--   origin       read (Weemuu read it from the repo), template (Weemuu's own library), keeper (a
--                Weemuu reported it) or owner (the owner made or changed it); null before 085
--   source_key   now also on a brand's rows, so template rows update in place
--   item_kind    for library rows it holds the item's slot (colour-darkroom), so making one colour
--                real retires only an earlier version of that colour, never the brand's other colours
-- Items read from the repo or copied from the template are real without the owner's Approve
-- (decision 2): they describe merged code or Weemuu's own look. A Weemuu's
-- proposals stay drafts until approved.
ALTER TABLE view_item
  ADD COLUMN preview jsonb CHECK (
    preview IS NULL OR (
      jsonb_typeof(preview) = 'object'
      AND preview->>'kind' IN ('swatch', 'ramp', 'logo', 'logo-reversed', 'mark', 'favicon', 'type', 'icon', 'voice', 'screen', 'button', 'input', 'card', 'chip', 'states', 'creature', 'picture')
      AND octet_length(preview::text) <= 4000
    )
  ),
  ADD COLUMN origin text CHECK (origin IN ('read', 'template', 'keeper', 'owner'));

ALTER TABLE view_item ADD CONSTRAINT view_item_preview_designs CHECK (preview IS NULL OR view_kind = 'designs');

-- source_key on brand rows: drop 019's "only a project's rows" rule, found by what it says.
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'view_item'::regclass AND contype = 'c'
     AND pg_get_constraintdef(oid) ~ 'source_key IS NULL\) OR \(project_id IS NOT NULL';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE view_item DROP CONSTRAINT %I', c); END IF;
END $$;
CREATE UNIQUE INDEX view_item_source_brand ON view_item (company_id, brand_id, view_kind, source_key) WHERE source_key IS NOT NULL AND brand_id IS NOT NULL;

-- Real without Approve: only what Weemuu read from the repo or copied from its template.
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid = 'view_item'::regclass AND contype = 'c'
     AND pg_get_constraintdef(oid) ~ 'approved_at IS NOT NULL';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE view_item DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE view_item ADD CONSTRAINT view_item_real_approved CHECK (state <> 'real' OR approved_at IS NOT NULL OR view_kind <> 'designs' OR origin IN ('read', 'template'));

-- "Last synced after PR #n · date": when Weemuu last read the library from the repo, and the
-- merge that read followed (a PR's name such as "PR #12", or null for a first import).
ALTER TABLE project_view
  ADD COLUMN synced_at    timestamptz,
  ADD COLUMN synced_after text CHECK (length(synced_after) BETWEEN 1 AND 80);

-- Weemuu's own library has one more section, its creatures (between Logo and Colour).
ALTER TABLE view_item DROP CONSTRAINT view_item_section_check;
ALTER TABLE view_item ADD CONSTRAINT view_item_section_check CHECK (section IN ('logo', 'creatures', 'colour', 'type', 'icons', 'voice', 'components', 'screens'));
