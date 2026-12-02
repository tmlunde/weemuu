-- Write comes back for GitHub, with the hand-over that uses it (hire/handover-push.ts): once
-- the owner approves a task's result, Weemuu pushes its commit to a weemuu/ branch and opens a
-- pull request, with a one-hour app token for that repo. Never the default branch, never a
-- force-push, never a merge. 030 turned every stored write into read, so nothing goes live
-- here unchosen: the owner gives a role write again, on a GitHub app connection only (the store
-- refuses it on a pasted token, an API key or a server).
ALTER TABLE connection_role DROP CONSTRAINT connection_role_level_check;
ALTER TABLE connection_role ADD CONSTRAINT connection_role_level_check CHECK (level IN ('read', 'write'));
