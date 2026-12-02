-- GitHub roles are read-only until the approval for a write (push a branch, open a pull
-- request) exists. A "write" saved before then would go live the day that approval lands,
-- without the owner choosing it again, so any stored write becomes read, and the database
-- takes only read until a later migration, shipped with that approval, allows write again.
UPDATE connection_role SET level = 'read' WHERE level <> 'read';
ALTER TABLE connection_role DROP CONSTRAINT connection_role_level_check;
ALTER TABLE connection_role ADD CONSTRAINT connection_role_level_check CHECK (level = 'read');
