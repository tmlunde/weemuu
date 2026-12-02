-- Code on a real repo the owner opens (plan "Duuni works like Claude Code", part 1).
--   connection_repo   the work yes, per repo of a GitHub app connection: "Let the team work here"
--                     on the project's page. Off (null) by default; who and when, shown there.
--                     The owner's switch sets it on every GitHub app connection that lists the
--                     repo, and takes it off all of them; taking the repo off a list takes it too.
--   plan              work_repo: the repo a plan's steps work in (owner/name), chosen when the
--                     plan is made from its project's repos with the work yes. Null: crew-sandbox,
--                     as every plan before this.
ALTER TABLE connection_repo
  ADD COLUMN work_allowed_at timestamptz,
  ADD COLUMN work_allowed_by text CHECK (length(work_allowed_by) BETWEEN 1 AND 200),
  ADD CONSTRAINT connection_repo_work_who CHECK ((work_allowed_at IS NULL) = (work_allowed_by IS NULL));

ALTER TABLE plan
  ADD COLUMN work_repo text CHECK (work_repo ~ '^[a-z0-9][a-z0-9-]{0,38}/[a-z0-9._-]{1,100}$');
