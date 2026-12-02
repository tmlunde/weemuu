-- Push after the Ship yes (S11, the owner's decision of 28 Nov): nothing of a task is on GitHub
-- before the yes, so the Ship card can't read the repo from the push (github_repo is set with
-- the push itself, plan_pushed_together). ship_repo is where the yes will push, noted when the
-- Ship round is raised, so the card, the record and Telegram can name it.
ALTER TABLE plan ADD COLUMN ship_repo text CHECK (ship_repo ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$');
