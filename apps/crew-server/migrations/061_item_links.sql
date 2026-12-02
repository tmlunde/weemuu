-- What each part of the architecture view connects to (plan doc, "step 13"). Weemuu reads the
-- links from the repo on each scan (spaces/architecture.ts) and stores them with the item, so
-- they persist across scans like its facts. Each is {to, how, why[, outside]}: `to` is the
-- other part's source_key, or "outside:<name>" for an end outside the repo; `how` is needs,
-- sends or uses; `why` is the "<file>:<line>" that says so.
--
-- Only items read from the repo have links: a keeper's report can't write them (report_view
-- has no links field), and this CHECK keeps it that way.
ALTER TABLE view_item
  ADD COLUMN links jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(links) = 'array' AND jsonb_array_length(links) <= 40);

ALTER TABLE view_item ADD CONSTRAINT view_item_links_from_repo CHECK (links = '[]'::jsonb OR (source_key IS NOT NULL AND view_kind = 'architecture'));
