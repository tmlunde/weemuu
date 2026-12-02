-- Map my servers (plan "Terminal feel", M5): the Tech Lead's proposed projects from the servers'
-- surveys and the owner's repos, kept until the owner creates them (or asks again).
CREATE TABLE map_proposal (
  id          uuid PRIMARY KEY,
  company_id  text NOT NULL,
  at          timestamptz NOT NULL,
  brands      jsonb NOT NULL CHECK (jsonb_typeof(brands) = 'array'),
  note        text CHECK (length(note) <= 1000),
  proposal    jsonb NOT NULL CHECK (jsonb_typeof(proposal) = 'object'),
  created     jsonb CHECK (created IS NULL OR jsonb_typeof(created) = 'array'),
  created_at  timestamptz
);
CREATE INDEX map_proposal_recent ON map_proposal (company_id, at DESC);
