-- The owner's yes to let the keepers read a project's repos (decision 1 of plan "Real use":
-- real repos, one project at a time, each with its own yes). Given in onboarding and logged
-- as project.read_allowed; null means no agent works on this project's repos. Only the
-- owner sets it, and nothing takes it back yet except removing the project.
ALTER TABLE project ADD COLUMN read_allowed_at timestamptz;
