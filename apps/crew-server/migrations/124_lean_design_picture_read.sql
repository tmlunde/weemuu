-- The design library read from a repo (spaces/design-read.ts) keeps more than a pasted picture:
-- a page's share image (a photo, up to 4 MB) and the font file a type item is drawn in, so the
-- library shows it in the repo's own font (woff2, woff, ttf, otf; checked by their first bytes in
-- spaces/pictures.ts readType). A pasted picture is still capped at 60 KB, in code.
-- Same schema rule as 088 (runs/schema.ts).
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE design_picture DROP CONSTRAINT design_picture_type_check;
ALTER TABLE design_picture DROP CONSTRAINT design_picture_bytes_check;
ALTER TABLE design_picture ADD CONSTRAINT design_picture_type_check CHECK (type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'font/woff2', 'font/woff', 'font/ttf', 'font/otf'));
ALTER TABLE design_picture ADD CONSTRAINT design_picture_bytes_check CHECK (octet_length(bytes) <= 4194304);

SELECT set_config('search_path', current_setting('crew.home_path'), true);
