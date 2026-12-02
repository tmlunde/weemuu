-- The owner's sign-ins, so a restart doesn't sign the owner out. Only the sha256 of the
-- cookie's token is kept: a copy of this table can't be used to sign in.
CREATE TABLE owner_session (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX owner_session_expires ON owner_session (expires_at);
