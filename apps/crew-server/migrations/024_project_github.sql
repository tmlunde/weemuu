-- A project made from a GitHub repo (Connections step 3): which repo, through which GitHub
-- connection, and where Weemuu's read-only clone is (project.repo_dir). Removing the
-- connection keeps the project and its clone; pulling then needs another connection.
CREATE TABLE project_github (
  company_id      text NOT NULL,
  project_id      text NOT NULL,
  connection_id   uuid REFERENCES connection (id) ON DELETE SET NULL,
  repo            text NOT NULL CHECK (repo ~ '^[A-Za-z0-9]([A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$'),
  default_branch  text NOT NULL CHECK (length(default_branch) BETWEEN 1 AND 200),
  cloned_at       timestamptz NOT NULL DEFAULT now(),
  pulled_at       timestamptz,
  PRIMARY KEY (company_id, project_id),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);
