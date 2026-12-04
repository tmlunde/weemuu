-- How a codebase is checked before Weemuu merges it (lean/checks.ts; plan "Ship that actually
-- ships", part 3): GitHub's CI, a command Weemuu runs on this machine, or none. Only adds.
-- Same schema rule as 088 (runs/schema.ts).
--   repo.check_by    github (default): CI on GitHub must pass; machine: check_cmd must pass here,
--                    run by Weemuu as the agent user on exactly the handed-in commit; none: the
--                    owner says the repo has no checks (the old no_ci_at, which it replaces)
--   repo.check_cmd   the command for machine, one line, run with bash -c in a copy of the commit
--   hand_in.machine_check  {commit, command, state running|passed|failed|lost, startedAt,
--                    endedAt, code, tail}: the latest check of that hand-in
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE repo ADD COLUMN check_by text NOT NULL DEFAULT 'github' CHECK (check_by IN ('github', 'machine', 'none'));
ALTER TABLE repo ADD COLUMN check_cmd text CHECK (check_cmd IS NULL OR (length(check_cmd) BETWEEN 1 AND 500 AND check_cmd !~ '[\n\r]'));
ALTER TABLE repo ADD CONSTRAINT repo_machine_has_cmd CHECK (check_by <> 'machine' OR check_cmd IS NOT NULL);
UPDATE repo SET check_by = 'none' WHERE no_ci_at IS NOT NULL;
ALTER TABLE hand_in ADD COLUMN machine_check jsonb CHECK (machine_check IS NULL OR jsonb_typeof(machine_check) = 'object');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
