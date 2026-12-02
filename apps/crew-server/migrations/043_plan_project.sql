-- The project a plan is for (plan "Simpler than the terminal", 5 and 1): set when the Tech Lead
-- proposes it from that project's chat, and for a refresh from the project it reads. A label
-- for the project's status line and chat; it grants nothing. Null: a plan from no project.
ALTER TABLE plan ADD COLUMN project_id text CHECK (project_id ~ '^[a-z0-9][a-z0-9-]{0,39}$');
UPDATE plan SET project_id = copy_project_id WHERE copy_project_id IS NOT NULL;
CREATE INDEX plan_project ON plan (company_id, project_id) WHERE project_id IS NOT NULL;
