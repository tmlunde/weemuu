-- The server survey (plan "Terminal feel", M4): on the owner's "Map my servers", what each server
-- runs and from which folder, each folder's git remote (with no user or token) and commit, and
-- the web addresses nginx or Caddy serve. The last 5 per server are kept.
CREATE TABLE server_survey (
  id             bigserial PRIMARY KEY,
  connection_id  uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  at             timestamptz NOT NULL,
  ok             boolean NOT NULL,
  survey         jsonb NOT NULL CHECK (jsonb_typeof(survey) = 'object')
);
CREATE INDEX server_survey_recent ON server_survey (connection_id, at DESC);
