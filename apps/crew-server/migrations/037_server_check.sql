-- What a server's read-only checks found (plan "Real use" (b)): one row per run, the last 30
-- per server kept. snapshot is servermap/snapshot.ts's Snapshot. trigger: the owner's Check
-- now, a Test, or the server's schedule (off by default; connection.config.checkEveryHours).
CREATE TABLE server_check (
  id             bigserial PRIMARY KEY,
  connection_id  uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  at             timestamptz NOT NULL,
  ok             boolean NOT NULL,
  trigger        text NOT NULL CHECK (trigger IN ('owner', 'test', 'schedule')),
  snapshot       jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object')
);
CREATE INDEX server_check_recent ON server_check (connection_id, at DESC);

-- The folders on a project's server where Weemuu reads .git/HEAD, given by the owner (the
-- repo's own deploy scripts add more). Absolute, at most 10.
ALTER TABLE project_server ADD COLUMN deploy_dirs jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(deploy_dirs) = 'array' AND jsonb_array_length(deploy_dirs) <= 10);
