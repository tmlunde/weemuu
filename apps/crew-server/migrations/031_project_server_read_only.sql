-- A role's access to a project's server is read-only until the approval for a change on a
-- server exists. A "write" saved before then would go live the day that approval lands,
-- without the owner choosing it again, so any stored write becomes read, and the database
-- takes only read until a later migration, shipped with that approval, allows write again.
UPDATE project_server_role SET level = 'read' WHERE level <> 'read';
ALTER TABLE project_server_role DROP CONSTRAINT project_server_role_level_check;
ALTER TABLE project_server_role ADD CONSTRAINT project_server_role_level_check CHECK (level = 'read');
