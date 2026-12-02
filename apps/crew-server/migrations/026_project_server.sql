-- Which servers a project runs on, and what each role may do there (Connections step 5, and
-- onboarding's "Servers" and "Permissions"). A server connection is given per project and per
-- role, read-only by default; "write" never runs by itself: every write waits in Waiting for
-- you for the owner's yes. Removing the connection or the project removes the links.
CREATE TABLE project_server (
  company_id     text NOT NULL,
  project_id     text NOT NULL,
  connection_id  uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  added_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, project_id, connection_id),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);

CREATE TABLE project_server_role (
  company_id     text NOT NULL,
  project_id     text NOT NULL,
  connection_id  uuid NOT NULL,
  role           text NOT NULL CHECK (role ~ '^[a-z][a-z_]{0,39}$'),
  level          text NOT NULL DEFAULT 'read' CHECK (level IN ('read', 'write')),
  granted_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, project_id, connection_id, role),
  FOREIGN KEY (company_id, project_id, connection_id) REFERENCES project_server (company_id, project_id, connection_id) ON DELETE CASCADE
);
