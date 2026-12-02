-- "Check this server" (onboarding, plan "Real use" (a)): whether Weemuu runs its read-only
-- server checks ((b), the owner's allowlist) on this project's server to map what runs where.
-- Stored now; nothing runs until (b) ships. On by default, as the page offers it.
ALTER TABLE project_server ADD COLUMN checks boolean NOT NULL DEFAULT true;
