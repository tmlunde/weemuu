-- Auto mode (permissions that actually work, like
-- Claude Code's auto mode; for everyone, on by default). How free a Weemuu's commands are
-- (hire/runconfig.ts Freedom): 'free' runs any command inside its OS sandbox, with the package
-- sites; 'careful' is the fixed list from before. An agent with no row is free. Only the owner
-- sets a row (team/freedom.ts), and each change is logged (agent.freedom_set).
CREATE TABLE agent_freedom (
  company_id  text NOT NULL,
  agent_id    text NOT NULL,
  freedom     text NOT NULL CHECK (freedom IN ('free', 'careful')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, agent_id)
);
