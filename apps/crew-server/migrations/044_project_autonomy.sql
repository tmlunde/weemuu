-- What the Tech Lead may do in a project without asking the owner (plan "Simpler than the
-- terminal", items 2 and 6). One row per project, every switch off until
-- the owner turns it on in the project's page. Each change is logged (project.autonomy_changed).
--   add_steps         a teammate's proposal made while working on an approved plan of this
--                     project may become one more step of that plan, under its cost cap.
--   pr_reviews_steps  a step marked "the owner reviews it" is checked by the Tech Lead like
--                     any other; the pull request stays the owner's review.
CREATE TABLE project_autonomy (
  company_id        text NOT NULL,
  project_id        text NOT NULL,
  add_steps         boolean NOT NULL DEFAULT false,
  pr_reviews_steps  boolean NOT NULL DEFAULT false,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, project_id),
  FOREIGN KEY (company_id, project_id) REFERENCES project (company_id, id) ON DELETE CASCADE
);
