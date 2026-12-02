-- Names (plan "Names: one ID, one record", 26 Nov): every piece of work gets a short name,
-- PHO-12, from its project's key and a number, and that name always opens the same record.
-- A plan is PHO-12 (its steps PHO-12.1, .2 by plan_step s1, s2); a task without a plan is
-- PHO-13. Work with no project uses WEE. Names are labels: they grant nothing.
ALTER TABLE project ADD COLUMN key text CHECK (key ~ '^[A-Z][A-Z0-9]{1,4}$');
CREATE UNIQUE INDEX project_key ON project (company_id, key);

CREATE TABLE work_name (
  company_id  text NOT NULL,
  key         text NOT NULL CHECK (key ~ '^[A-Z][A-Z0-9]{1,4}$'),
  number      integer NOT NULL CHECK (number > 0),
  plan_id     uuid UNIQUE REFERENCES plan (id),
  issue_id    text UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, key, number),
  CHECK ((plan_id IS NULL) <> (issue_id IS NULL))
);
