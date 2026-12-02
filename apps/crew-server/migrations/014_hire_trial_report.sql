-- The trial's report on a hire: each test's progress and result, shown live on the hire's
-- page. JSON, written only by Crew (src/hire/trial.ts): {status, startedAt, finishedAt,
-- tests: [{id, label, status, reason, seconds, costUsd, agentId, issueId}]}.
ALTER TABLE hire ADD COLUMN trial_report jsonb;
