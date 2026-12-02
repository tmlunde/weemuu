-- Budgets become monthly (one budget model everywhere, the owner's yes of 26 Nov): the window
-- moves from the week from Monday 00:00 UTC to the calendar month from the 1st, 00:00 UTC
-- (budgets/usage.ts windowOf). Existing limits are converted so nothing gets looser than the
-- same rate per week was:
--   - one of the three weekly shares from 009: the same share's monthly limits (budgets/plans.ts)
--   - set by hand: each number times 4.35 (a month of weeks), runs at most 1000, the most
--     Paperclip lists at once (budgets/usage.ts MAX_RUNS_CAP)
--   - missing or broken: left alone, so every agent stays stopped until it is fixed
-- The weekly value is kept under budget.limits.weekly_before_056, so the change can be read
-- back. The task log (audit_event) is append-only and is not touched: its weekly entries stay.
DO $$
DECLARE
  v jsonb;
  weekly jsonb := '{
    "light":  { "warnAt": 0.8, "agent": { "costUsd": 10, "runSeconds": 7200,  "runs": 20 },  "team": { "costUsd": 20,  "runSeconds": 14400,  "runs": 40 } },
    "normal": { "warnAt": 0.8, "agent": { "costUsd": 30, "runSeconds": 21600, "runs": 60 },  "team": { "costUsd": 60,  "runSeconds": 43200,  "runs": 120 } },
    "heavy":  { "warnAt": 0.8, "agent": { "costUsd": 75, "runSeconds": 54000, "runs": 150 }, "team": { "costUsd": 150, "runSeconds": 108000, "runs": 300 } }
  }';
  monthly jsonb := '{
    "light":  { "warnAt": 0.8, "agent": { "costUsd": 45,  "runSeconds": 32400,  "runs": 90 },  "team": { "costUsd": 90,  "runSeconds": 64800,  "runs": 180 } },
    "normal": { "warnAt": 0.8, "agent": { "costUsd": 130, "runSeconds": 93600,  "runs": 260 }, "team": { "costUsd": 260, "runSeconds": 187200, "runs": 520 } },
    "heavy":  { "warnAt": 0.8, "agent": { "costUsd": 325, "runSeconds": 234000, "runs": 650 }, "team": { "costUsd": 650, "runSeconds": 468000, "runs": 1000 } }
  }';
  share text;
  scaled jsonb;
  scope text;
BEGIN
  SELECT value INTO v FROM settings WHERE key = 'budget.limits';
  IF v IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO settings (key, value) VALUES ('budget.limits.weekly_before_056', v)
    ON CONFLICT (key) DO NOTHING;
  FOREACH share IN ARRAY ARRAY['light', 'normal', 'heavy'] LOOP
    IF v = weekly->share THEN
      UPDATE settings SET value = monthly->share, updated_at = now() WHERE key = 'budget.limits';
      RETURN;
    END IF;
  END LOOP;
  BEGIN
    scaled := jsonb_build_object('warnAt', v->'warnAt');
    FOREACH scope IN ARRAY ARRAY['agent', 'team'] LOOP
      scaled := scaled || jsonb_build_object(scope, jsonb_build_object(
        'costUsd',    round(((v->scope->>'costUsd')::numeric) * 4.35, 2),
        'runSeconds', round(((v->scope->>'runSeconds')::numeric) * 4.35),
        'runs',       least(1000, round(((v->scope->>'runs')::numeric) * 4.35))::int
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
