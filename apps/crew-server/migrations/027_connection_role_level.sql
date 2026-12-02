-- What a role may do with a GitHub connection: read (clone, pull, look), or write too (push a
-- branch, open a pull request). Read is the default. "write" never runs by itself: every write
-- waits in Waiting for you for the owner's yes. Only GitHub connections take "write"; the store
-- refuses it on an API key, and servers are given per project (026).
ALTER TABLE connection_role
  ADD COLUMN level text NOT NULL DEFAULT 'read' CHECK (level IN ('read', 'write'));
