-- AWS Amplify Hosting (the owner chose "Follow + ask", 9 Dec): a repo linked to its Amplify app,
-- and the build Weemuu follows after a task's merge. Same schema rule as 088.
--   repo.amplify  {connectionId, appId, appName, branch, defaultDomain}: the owner linked it on the
--                 project's page (lean/amplify.ts link). Null: not hosted on Amplify, as far as Weemuu knows.
--   task.amplify  the build of a merge Weemuu follows: {connectionId, appId, branch, repo, commit,
--                 jobId, status, site, logTail, at, checkedAt}; null when there is none.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE repo ADD COLUMN amplify jsonb;
ALTER TABLE repo ADD CONSTRAINT repo_amplify CHECK (amplify IS NULL OR (jsonb_typeof(amplify) = 'object' AND amplify ? 'appId' AND amplify ? 'branch' AND amplify ? 'connectionId'));
ALTER TABLE task ADD COLUMN amplify jsonb;
ALTER TABLE task ADD CONSTRAINT task_amplify CHECK (amplify IS NULL OR (jsonb_typeof(amplify) = 'object' AND parent_id IS NULL));

SELECT set_config('search_path', current_setting('crew.home_path'), true);
