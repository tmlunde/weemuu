-- An agent's question can come with answers to pick from (ask_owner options), one of them
-- recommended. The owner's pick goes back in the decision's note.
--   options      2 to 4 answers, in order; null for an ordinary item
--   recommended  the index (from 0) of the recommended answer, or null
ALTER TABLE inbox_item
  ADD COLUMN options     jsonb CHECK (options IS NULL OR (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 4)),
  ADD COLUMN recommended integer CHECK (recommended IS NULL OR (options IS NOT NULL AND recommended >= 0 AND recommended < jsonb_array_length(options)));
