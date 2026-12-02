-- Onboarding a project from GitHub (plan "Real use" (a)): how far each of Weemuu's own steps
-- got. The other steps are read from where they live (servers, the read-yes, the refresh
-- plans), so they can't disagree with them.
--   steps         {"clone": {state, reason, at}, "scan": {...}, "architecture": {...}, "designs": {...}}
--                 state is todo, running, done or failed; a job step is stored only when it
--                 couldn't start (its plan says the rest)
--   design_links  the owner's links to earlier designs, https only, at most 20
--   design_files  how many design files the scan found in the repos; null before the scan
CREATE TABLE project_onboarding (
  company_id     text NOT NULL,
  project_id     text NOT NULL,
  connection_id  uuid REFERENCES connection (id) ON DELETE SET NULL,
  steps          jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(steps) = 'object'),
  design_links   jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(design_links) = 'array' AND jsonb_array_length(design_links) <= 20),
  design_files   integer CHECK (design_files >= 0),
  servers_saved  timestamptz,
  started_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, project_id),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);
