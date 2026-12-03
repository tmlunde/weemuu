-- The Tech Lead sets up work from the chat:
--   create     a project from a repo Weemuu's GitHub connection already sees, made the way the
--              New project page makes one. It gives nobody read access: that stays the owner's tap.
--   move_task  a plan or a task's work moved into a project, so its chat, record and questions
--              are there. Undo moves it back.
ALTER TABLE setup_change DROP CONSTRAINT setup_change_kind_check;
ALTER TABLE setup_change ADD CONSTRAINT setup_change_kind_check CHECK (kind IN ('move', 'rename', 'give', 'create', 'move_task'));
