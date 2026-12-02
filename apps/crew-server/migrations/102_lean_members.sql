-- Part 8b, invite sign-in. Same schema rule as 088 (runs/schema.ts).
--   member   who can sign in here: the owner (from lean.owner) and the people the owner or an
--            admin invited. role owner | admin | member; one owner. account_sub is weemuu.com's
--            account id, set when they first come in through weemuu.com's handoff. methods: how
--            they have signed in (google, passkey, email). removed_at: removed, their sessions end
--   invite   an invite link: only the sha256 of the signed token is kept, with its jti (id), role,
--            the one email it is for (or none), when it ends, and when it was used or cancelled.
--            role owner: the owner links their own weemuu.com sign-in (never a second owner)
--   signing_key  the install's own Ed25519 key that signs its invites, sealed by the vault
--            (connections/vault.ts); weemuu.com knows only its public half
-- owner_session.member_id: whose session it is. A session from the password sign-in is the owner's.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

CREATE TABLE member (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  email text CHECK (length(email) BETWEEN 3 AND 320),
  account_sub text CHECK (length(account_sub) BETWEEN 1 AND 100),
  methods text[] NOT NULL DEFAULT '{}' CHECK (methods <@ ARRAY['google', 'passkey', 'email']::text[]),
  invited_by uuid REFERENCES member (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  removed_at timestamptz,
  CONSTRAINT member_owner_stays CHECK (role <> 'owner' OR removed_at IS NULL)
);
CREATE UNIQUE INDEX member_one_owner ON member ((true)) WHERE role = 'owner';
CREATE UNIQUE INDEX member_account ON member (account_sub) WHERE account_sub IS NOT NULL AND removed_at IS NULL;
CREATE UNIQUE INDEX member_email ON member (lower(email)) WHERE email IS NOT NULL AND removed_at IS NULL;

CREATE TABLE invite (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{16,64}$'),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  email text CHECK (length(email) BETWEEN 3 AND 320),
  created_by uuid NOT NULL REFERENCES member (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_by uuid REFERENCES member (id),
  cancelled_at timestamptz,
  -- What was signed (no signature): Copy link signs it again with the vault's key, and the same
  -- claims give the same token (Ed25519 is deterministic). Without that key it is no link.
  claims jsonb NOT NULL CHECK (jsonb_typeof(claims) = 'object'),
  CONSTRAINT invite_used CHECK ((used_at IS NULL) = (used_by IS NULL)),
  CONSTRAINT invite_once CHECK (used_at IS NULL OR cancelled_at IS NULL)
);

CREATE TABLE signing_key (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  sealed text NOT NULL,
  public_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Today's owner becomes the owner member.
INSERT INTO member (role, name, created_at)
SELECT 'owner', coalesce(nullif(trim(name), ''), 'Owner'), created_at FROM owner;

SELECT set_config('search_path', current_setting('crew.home_path'), true);

ALTER TABLE owner_session ADD COLUMN member_id uuid;
CREATE INDEX owner_session_member ON owner_session (member_id);
DO $$ BEGIN
  EXECUTE format('UPDATE owner_session SET member_id = (SELECT id FROM %I.member WHERE role = %L)', current_setting('crew.lean'), 'owner');
END $$;
