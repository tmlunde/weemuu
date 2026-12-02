-- Moving setup to its new https address: the old origin's session cookie doesn't travel, so
-- saving the address hands the owner a one-time token for the new one (5 minutes, used
-- once). Only its sha256 is stored.
CREATE TABLE handoff_token (
  token_hash  text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
