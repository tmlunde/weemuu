-- Settings Crew reads at run time, so limits change without a code change (plan, section 2).
-- IF NOT EXISTS: another migration may create this table first; this one only adds its row.
CREATE TABLE IF NOT EXISTS settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Default budget limits for phase 1, per calendar month (UTC). The worker warns the owner at
-- warnAt (80%) and, at 100% of any limit, cancels live runs and pauses the agent, or every
-- agent in the company for a team limit. Costs are Claude Code's estimates in USD; a tiny
-- task costs about 0.4 to 0.6 (docs/spike-memo.md). Change them with:
--   UPDATE settings SET value = jsonb_set(value, '{agent,costUsd}', '30'), updated_at = now()
--   WHERE key = 'budget.limits';
-- A missing or invalid value stops every agent until it is fixed (fail closed).
INSERT INTO settings (key, value) VALUES (
  'budget.limits',
  '{
    "warnAt": 0.8,
    "agent": { "costUsd": 20, "runSeconds": 28800, "runs": 100 },
    "team":  { "costUsd": 60, "runSeconds": 86400, "runs": 300 }
  }'::jsonb
) ON CONFLICT (key) DO NOTHING;
