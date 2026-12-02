-- Budget limits become a weekly share of the owner's Claude plan (budgets/plans.ts).
-- Agents run on the subscription, so nothing is billed; the limits protect the plan's own
-- usage allowance, which resets weekly. The window moves from the calendar month to the
-- week from Monday 00:00 UTC. Existing limits are converted so nothing gets looser:
--   - still the old default from 004: the "light" share
--   - set by hand: each number scaled from a month to a week (divided by 4.35)
--   - missing or broken: left alone, so every agent stays stopped until it is fixed
DO $$
DECLARE
  v jsonb;
  old_default jsonb := '{
    "warnAt": 0.8,
    "agent": { "costUsd": 20, "runSeconds": 28800, "runs": 100 },
    "team":  { "costUsd": 60, "runSeconds": 86400, "runs": 300 }
  }';
  light jsonb := '{
    "warnAt": 0.8,
    "agent": { "costUsd": 10, "runSeconds": 7200, "runs": 20 },
    "team":  { "costUsd": 20, "runSeconds": 14400, "runs": 40 }
  }';
  scaled jsonb := '{}';
  scope text;
BEGIN
  SELECT value INTO v FROM settings WHERE key = 'budget.limits';
  IF v IS NULL THEN
    RETURN;
  END IF;
  IF v = old_default THEN
    UPDATE settings SET value = light, updated_at = now() WHERE key = 'budget.limits';
    RETURN;
  END IF;
  BEGIN
    scaled := jsonb_build_object('warnAt', v->'warnAt');
    FOREACH scope IN ARRAY ARRAY['agent', 'team'] LOOP
      scaled := scaled || jsonb_build_object(scope, jsonb_build_object(
        'costUsd',    round(((v->scope->>'costUsd')::numeric) / 4.35, 2),
        'runSeconds', round(((v->scope->>'runSeconds')::numeric) / 4.35),
        'runs',       round(((v->scope->>'runs')::numeric) / 4.35)::int
      ));
    END LOOP;
    IF scaled @? '$.** ? (@ == null)' THEN
      RETURN; -- a field was missing: leave the broken value alone
    END IF;
    UPDATE settings SET value = scaled, updated_at = now() WHERE key = 'budget.limits';
  EXCEPTION WHEN others THEN
    RETURN; -- not numbers: leave the broken value alone
  END;
END $$;
