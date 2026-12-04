-- The git tool's ask (docs/plans/acts.md 3): item kind 'git', one exact push or pull request a
-- Weemuu wants weemuu to make. Its payload.git says what (repo, branch, commit, the tip the owner
-- saw, force, default branch); Allow makes it, once, and it can't be undone (a push stays pushed).
-- One open ask per thread, repo and branch: asking again replaces what it would push.
-- Same schema rule as 088.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE item DROP CONSTRAINT item_kind;
ALTER TABLE item ADD CONSTRAINT item_kind CHECK (kind IN ('access', 'plan', 'design_pick', 'question', 'comment', 'proposal', 'result_to_review', 'ship', 'lesson', 'stuck', 'hire', 'always_ask', 'change', 'design_plan', 'view', 'tool', 'git'));
CREATE UNIQUE INDEX item_one_git ON item (chat_id, lower(payload -> 'git' ->> 'repo'), (payload -> 'git' ->> 'branch'), (payload -> 'git' ->> 'action')) WHERE kind = 'git' AND state IN ('open', 'undone');

SELECT set_config('search_path', current_setting('crew.home_path'), true);
