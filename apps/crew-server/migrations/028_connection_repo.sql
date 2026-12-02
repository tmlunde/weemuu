-- The repos Weemuu may see through a GitHub connection: only these. The owner picks them
-- (Connections, GitHub step 2) and can add more any time. None picked means none: no list,
-- no new project, no pull. Names are kept in lower case, the way GitHub matches them.
CREATE TABLE connection_repo (
  connection_id  uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  repo           text NOT NULL CHECK (repo ~ '^[a-z0-9][a-z0-9-]{0,38}/[a-z0-9._-]{1,100}$'),
  added_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connection_id, repo)
);
