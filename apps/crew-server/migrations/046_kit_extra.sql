-- Asking for more (plan "Workshop", step 4): a Weemuu asks for a Python package it needs; the
-- owner sees exactly what it would install (the package and everything it pulls in, each at
-- one version, wheels only) and says yes or no in Waiting for you. On a yes Weemuu installs
-- exactly that, with each wheel's sha256, into the CAD kit. kit_extra keeps what is installed,
-- so a new version of the kit gets the same extras.
CREATE TABLE tool_request (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   text NOT NULL,
  agent_id     text NOT NULL,
  kit          text NOT NULL CHECK (kit IN ('cad')),
  package      text NOT NULL CHECK (package ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'),
  version      text NOT NULL CHECK (version ~ '^[0-9][0-9A-Za-z.+!-]{0,39}$'),
  why          text NOT NULL CHECK (length(why) BETWEEN 1 AND 1000),
  -- What pip would install, resolved when the Weemuu asked: [{name, version, sha256, url}].
  resolved     jsonb NOT NULL CHECK (jsonb_typeof(resolved) = 'array' AND jsonb_array_length(resolved) BETWEEN 1 AND 40),
  state        text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'declined', 'installing', 'installed', 'failed')),
  error        text CHECK (length(error) <= 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz,
  installed_at timestamptz
);
CREATE INDEX tool_request_state ON tool_request (company_id, state);

CREATE TABLE kit_extra (
  company_id   text NOT NULL,
  kit          text NOT NULL CHECK (kit IN ('cad')),
  name         text NOT NULL,
  version      text NOT NULL,
  sha256       text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  url          text NOT NULL CHECK (url ~ '^https://'),
  request_id   uuid NOT NULL REFERENCES tool_request (id),
  installed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, kit, name)
);
