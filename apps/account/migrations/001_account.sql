-- weemuu.com's sign-in (apps/account, part 8b): only what it needs to know who someone is and
-- which teams they may enter. No install secrets: a team is its address, its name and the public
-- key that checks its invites.
--   account       one person: their email and name
--   identity      how they prove it: Google (its subject) or an email link (the address)
--   passkey       a WebAuthn credential: id, public key, counter, transports
--   team          an install (photon.example.com …): its address (the hand-off's audience), its
--                 name and its invite key
--   team_link     who is on which team, as what (the install decides; this is for the picker)
--   used_invite   an invite's jti once someone used it here: an invite works once
--   email_link    a sign-in link sent by email: its sha256, 15 minutes, used once; it can carry
--                 the invite the person was opening
--   session       a browser's sign-in here: its sha256, who, how (amr), and the step it is on
--   signing_key   weemuu.com's own Ed25519 key for hand-offs, sealed by the vault
--   secret        Google's client id and secret, sealed by the vault
CREATE TABLE account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 320),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX account_email ON account (lower(email));

CREATE TABLE identity (
  provider text NOT NULL CHECK (provider IN ('google', 'email')),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 320),
  account_id uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  PRIMARY KEY (provider, subject)
);

CREATE TABLE passkey (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 16 AND 1400),
  account_id uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0,
  transports text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

CREATE TABLE team (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text NOT NULL UNIQUE CHECK (url ~ '^https?://[^/]+$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  invite_key text NOT NULL CHECK (invite_key ~ '^[A-Za-z0-9_-]{40,200}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE team_link (
  account_id uuid NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES team (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, team_id)
);

CREATE TABLE used_invite (
  jti text PRIMARY KEY CHECK (jti ~ '^[A-Za-z0-9_-]{16,64}$'),
  team_id uuid NOT NULL REFERENCES team (id) ON DELETE CASCADE,
  account_id uuid REFERENCES account (id) ON DELETE SET NULL,
  used_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE email_link (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 320),
  invite text CHECK (length(invite) <= 2048),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE session (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  account_id uuid REFERENCES account (id) ON DELETE CASCADE,
  amr text[] NOT NULL DEFAULT '{}' CHECK (amr <@ ARRAY['google', 'passkey', 'email']::text[]),
  -- The step in progress: the invite being opened, Google's state, nonce and PKCE verifier, a
  -- WebAuthn challenge. Never a token for an install.
  flow jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(flow) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX session_expires ON session (expires_at);

CREATE TABLE signing_key (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  sealed text NOT NULL,
  public_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE secret (
  name text PRIMARY KEY CHECK (name IN ('google_client_id', 'google_client_secret')),
  sealed text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
