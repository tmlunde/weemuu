-- What paid calls through a connection cost (Connections step 4: API keys). A call reserves
-- its estimate before it is made, in the same transaction as the monthly cap check, so two
-- calls at once can't both slip under the cap; the real cost replaces the estimate after.
-- The rows stay when a connection is removed, for the month's budget.
CREATE TABLE connection_spend (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id  uuid REFERENCES connection (id) ON DELETE SET NULL,
  at             timestamptz NOT NULL,
  usd            numeric(12, 6) NOT NULL CHECK (usd >= 0),
  settled        boolean NOT NULL DEFAULT false,
  role           text NOT NULL,
  agent_id       text NOT NULL,
  run_id         text,
  purpose        text NOT NULL CHECK (length(purpose) BETWEEN 1 AND 80)
);

CREATE INDEX connection_spend_month ON connection_spend (connection_id, at);
