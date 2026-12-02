-- A project's repos (onboarding, plan "Real use" (a)): 1 to 5 per project, replacing the
-- one-row project_github link. Position 0 is the main repo, whose clone is project.repo_dir;
-- each repo keeps its own read-only clone (dir). Removing the connection keeps the project
-- and its clones; pulling then needs another connection.
CREATE TABLE project_repo (
  company_id      text NOT NULL,
  project_id      text NOT NULL,
  position        smallint NOT NULL CHECK (position BETWEEN 0 AND 4),
  connection_id   uuid REFERENCES connection (id) ON DELETE SET NULL,
  repo            text NOT NULL CHECK (repo ~ '^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$'),
  default_branch  text CHECK (length(default_branch) BETWEEN 1 AND 200),
  dir             text CHECK (length(dir) BETWEEN 1 AND 1000),
  cloned_at       timestamptz,
  pulled_at       timestamptz,
  PRIMARY KEY (company_id, project_id, position),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE,
  CHECK ((cloned_at IS NULL) = (dir IS NULL) AND (cloned_at IS NULL) = (default_branch IS NULL))
);

-- Onboarding refuses a repo another project already has (project_exists). Not a unique
-- index: New project from GitHub could link one repo to two projects before this.
CREATE INDEX project_repo_repo ON project_repo (company_id, lower(repo));

INSERT INTO project_repo (company_id, project_id, position, connection_id, repo, default_branch, dir, cloned_at, pulled_at)
SELECT g.company_id, g.project_id, 0, g.connection_id, g.repo,
  CASE WHEN p.repo_dir IS NULL THEN NULL ELSE g.default_branch END, p.repo_dir,
  CASE WHEN p.repo_dir IS NULL THEN NULL ELSE g.cloned_at END, g.pulled_at
FROM project_github g JOIN project p ON p.company_id = g.company_id AND p.id = g.project_id;

DROP TABLE project_github;
