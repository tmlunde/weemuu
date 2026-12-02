-- First run in the browser. A fresh Weemuu has no owner until someone opens the link the
-- install printed: a one-time code, MUU-XXXX-XXXX, valid for an hour. Only the sha256 of a
-- code is kept. Claiming uses the code, retires every other one, and sets the owner.
CREATE TABLE setup_code (
  token_hash  text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

-- The instance's own settings, set in the browser (settings key 'instance'): companyId,
-- publicUrl, ownerPasswordHash, ownerName, setupProgress. A value in .env wins over these.
-- A company setup created before this keeps working: its id moves here.
INSERT INTO settings (key, value)
SELECT 'instance', jsonb_build_object('companyId', value->'companyId')
FROM settings
WHERE key = 'setup' AND jsonb_typeof(value->'companyId') = 'string'
ON CONFLICT (key) DO NOTHING;
