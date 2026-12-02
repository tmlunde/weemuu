-- Push at Verify (plan "One fixed process", step 9; S11, the owner's yes at merge). A task's
-- build (or short) plan goes to GitHub when Verify starts, and again after each repair:
--   verify_commit     the plan branch's tip when Verify last started (or, when the owner
--                     verifies, when Ship was raised): what Weemuu pushes, and what Verify checks
--   github_repo, pushed_branch, pushed_commit, pr_number, pr_url
--                     where Weemuu pushed it (a weemuu/ branch, never the default branch, never
--                     force) and the pull request it opened
--   push_failed       the last push that didn't work: {code, reason, at, tries}
ALTER TABLE plan
  ADD COLUMN verify_commit text CHECK (verify_commit ~ '^[0-9a-f]{40}$'),
  ADD COLUMN github_repo text CHECK (github_repo ~ '^[a-z0-9][a-z0-9-]{0,38}/[a-z0-9._-]{1,100}$'),
  ADD COLUMN pushed_branch text CHECK (pushed_branch ~ '^weemuu/[a-z0-9-]{1,30}/[A-Za-z0-9._/-]{1,120}$'),
  ADD COLUMN pushed_commit text CHECK (pushed_commit ~ '^[0-9a-f]{40}$'),
  ADD COLUMN pushed_at timestamptz,
  ADD COLUMN pr_number integer CHECK (pr_number > 0),
  ADD COLUMN pr_url text CHECK (pr_url ~ '^https://github\.com/[^/]+/[^/]+/pull/[0-9]+$'),
  ADD COLUMN push_failed jsonb CHECK (jsonb_typeof(push_failed) = 'object'),
  ADD CONSTRAINT plan_pushed_together CHECK ((pushed_commit IS NULL) = (pushed_branch IS NULL) AND (pushed_commit IS NULL) = (github_repo IS NULL) AND (pushed_commit IS NULL) = (pushed_at IS NULL)),
  ADD CONSTRAINT plan_pr_together CHECK ((pr_number IS NULL) = (pr_url IS NULL));
