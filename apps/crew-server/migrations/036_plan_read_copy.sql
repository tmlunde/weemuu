-- What a view refresh's step works in (plan "Real use" (a), read-only copies). A refresh
-- of a project the owner let its keepers read (project.read_allowed_at) works in a read-only
-- copy of that project's clone; any other refresh in a fresh copy of crew-sandbox. Either way
-- it hands in no commits: the gate refuses a give-back whose copy moved off copy_base.
--   copy_source      'project' or 'sandbox'; null until the step's copy is made
--   copy_project_id  the project whose clone was copied ('project' only)
--   copy_base        the commit the copy started at
ALTER TABLE plan
  ADD COLUMN copy_source text CHECK (copy_source IN ('project', 'sandbox')),
  ADD COLUMN copy_project_id text CHECK (copy_project_id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  ADD COLUMN copy_base text CHECK (copy_base ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'),
  ADD CONSTRAINT plan_copy_check CHECK (
    (copy_source IS NULL) = (copy_base IS NULL)
    AND (copy_source IS NOT DISTINCT FROM 'project') = (copy_project_id IS NOT NULL)
    AND (copy_source IS NULL OR purpose = 'view_refresh')
  );
