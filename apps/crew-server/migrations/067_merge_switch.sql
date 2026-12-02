-- Merge at Ship (plan "One fixed process", step 9; S8, the owner's yes at merge).
--   connection_repo   the merge switch, per repo of a GitHub connection: off (null) until the
--                     owner turns it on with a confirm on Connections; who and when, shown there.
--   plan              a task's build (or short) plan:
--     verified_commit   the commit the owner's Ship yes ships: the one Verify checked
--     merge_state       the last merge try or wait: {code, reason, at, tries, ci}
--     merged_commit, merged_at   once GitHub says the pull request is merged (by Weemuu or by you)
ALTER TABLE connection_repo
  ADD COLUMN merge_allowed_at timestamptz,
  ADD COLUMN merge_allowed_by text CHECK (length(merge_allowed_by) BETWEEN 1 AND 200),
  ADD CONSTRAINT connection_repo_merge_who CHECK ((merge_allowed_at IS NULL) = (merge_allowed_by IS NULL));

ALTER TABLE plan
  ADD COLUMN verified_commit text CHECK (verified_commit ~ '^[0-9a-f]{40}$'),
  ADD COLUMN merge_state jsonb CHECK (jsonb_typeof(merge_state) = 'object'),
  ADD COLUMN merged_commit text CHECK (merged_commit ~ '^[0-9a-f]{40}$'),
  ADD COLUMN merged_at timestamptz,
  ADD CONSTRAINT plan_merged_together CHECK ((merged_commit IS NULL) = (merged_at IS NULL));
