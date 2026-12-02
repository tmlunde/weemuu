-- A project's description on its Show page: short, in a fixed template, written by
-- the Tech Lead in one no-tools Claude call over facts Weemuu gathered read only (describe/).
-- One row per project, replaced on each write. facts is the exact list the model saw, so the page's
-- links (repos, servers, web addresses, API docs, database tables) come from it, never from the
-- model; fingerprint says whether a later read found anything new; read_at is the architecture
-- read it was written from.
CREATE TABLE project_description (
  company_id   text NOT NULL,
  project_id   text NOT NULL,
  written_at   timestamptz NOT NULL,
  read_at      timestamptz,
  trigger      text NOT NULL CHECK (trigger IN ('owner', 'read')),
  writer_id    text NOT NULL CHECK (length(writer_id) BETWEEN 1 AND 100),
  writer_name  text NOT NULL CHECK (length(writer_name) BETWEEN 1 AND 100),
  model        text NOT NULL CHECK (length(model) BETWEEN 1 AND 100),
  fingerprint  text NOT NULL CHECK (length(fingerprint) BETWEEN 1 AND 100),
  facts        jsonb NOT NULL CHECK (jsonb_typeof(facts) = 'object' AND octet_length(facts::text) <= 200000),
  text         jsonb NOT NULL CHECK (jsonb_typeof(text) = 'object' AND octet_length(text::text) <= 20000),
  PRIMARY KEY (company_id, project_id),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);
