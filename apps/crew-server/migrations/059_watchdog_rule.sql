-- Off switches for exactly four watchdog rules (owner's yes 26 Nov), per company. Without a row
-- a rule is on. Each enforcer reads its own rule, and an off rule skips only its own stop:
--   failed_tries  a task is stuck after its runs end badly 3 times (flow/flow.ts)
--   plan_cap      a plan stops at its cost cap (plans/steps.ts)
--   stuck         a Weemuu is paused after 45 minutes without progress (watchdog/stuck.ts)
--   month_90      everyone is paused at 90% of the team's monthly cap (budgets/enforce.ts)
-- Nothing else can be switched: a Weemuu that wakes itself, a task a Weemuu makes, the team's
-- 100% cap and the stop while usage can't be read are always on. Each change is logged in the
-- task log as watchdog.rule_set, with who, when, and the state before and after.
CREATE TABLE watchdog_rule (
  company_id  text NOT NULL,
  rule        text NOT NULL CHECK (rule IN ('failed_tries', 'plan_cap', 'stuck', 'month_90')),
  is_on       boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, rule)
);
