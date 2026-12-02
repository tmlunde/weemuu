-- Connections (plan: "Connections: sign in to everything from Weemuu"): GitHub, servers and
-- API services the owner signs in to from the page. The secret is stored only sealed
-- (connections/vault.ts: AES-256-GCM with the key file in the data folder), and is never
-- sent back once saved. Which roles may use a connection is its own table; every use is
-- checked against it and written to the task log.
CREATE TABLE connection (
  id             uuid PRIMARY KEY,
  kind           text NOT NULL CHECK (kind IN ('github', 'api_key', 'server')),
  -- Which service: "github", "gemini", "ssh"...
  provider       text NOT NULL CHECK (provider ~ '^[a-z0-9][a-z0-9_-]{0,39}$'),
  label          text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  -- What the page may show: login, host, user, allowed domains. Never a secret.
  config         jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  sealed         text NOT NULL CHECK (sealed ~ '^v1\.[0-9a-f]{12}\.'),
  status         text NOT NULL DEFAULT 'untested' CHECK (status IN ('untested', 'ok', 'failed', 'expired')),
  status_reason  text CHECK (length(status_reason) <= 200),
  tested_at      timestamptz,
  last_used_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE connection_role (
  connection_id  uuid NOT NULL REFERENCES connection (id) ON DELETE CASCADE,
  role           text NOT NULL CHECK (role ~ '^[a-z][a-z_]{0,39}$'),
  granted_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connection_id, role)
);

CREATE INDEX connection_role_role ON connection_role (role);
