-- Add any tool (plan "Tools page", T3): a program the owner added from conda-forge or npm, at
-- one version, for the roles chosen. Installed by Weemuu as its own user into
-- <data>/tools/x-<source>-<name>@<version>, from the exact list resolved when it was added
-- (`lock`: conda's URL#sha256 lines, or npm's package-lock). `bins` are the programs the
-- package itself provides, which go on the chosen roles' PATH.
CREATE TABLE custom_kit (
  id          text NOT NULL CHECK (id ~ '^x-(conda|npm)-[a-z0-9][a-z0-9._-]{0,80}@[0-9A-Za-z.+!_-]{1,40}$'),
  company_id  text NOT NULL,
  source      text NOT NULL CHECK (source IN ('conda', 'npm')),
  name        text NOT NULL,
  version     text NOT NULL,
  about       text CHECK (length(about) <= 300),
  platform    text NOT NULL,
  lock        text NOT NULL CHECK (length(lock) <= 2000000),
  bins        text[] NOT NULL DEFAULT '{}',
  roles       text[] NOT NULL DEFAULT '{}',
  state       text NOT NULL DEFAULT 'installing' CHECK (state IN ('installing', 'installed', 'failed')),
  error       text CHECK (length(error) <= 500),
  size_mb     integer,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id)
);
