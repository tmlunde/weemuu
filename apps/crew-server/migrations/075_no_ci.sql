-- "This repo runs no CI" (security read M-1): the owner's own word, per repo row of a GitHub app
-- connection, beside the merge switch. Off by default. Without it, no CI on a pushed commit is
-- never taken as passed: the merge waits, and says how to go on.
ALTER TABLE connection_repo ADD COLUMN no_ci_at timestamptz, ADD COLUMN no_ci_by text;
ALTER TABLE connection_repo ADD CONSTRAINT connection_repo_no_ci_together CHECK ((no_ci_at IS NULL) = (no_ci_by IS NULL));
