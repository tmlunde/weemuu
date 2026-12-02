-- Hires from the hiring studio (plan section 4, "Hiring studio, lite"). One row per
-- agent Crew hired: what the owner chose (role, name, personality v1, model) and how far
-- it is (hired = made, asleep and paused; trial; live; let_go). A row is written as
-- 'creating' before Paperclip is called, so two Hire clicks can't make two agents.
CREATE TABLE hire (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       text NOT NULL,
  role_id          text NOT NULL CHECK (role_id IN ('designer', 'tech_lead')),
  agent_id         text UNIQUE,
  name             text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  personality      text NOT NULL CHECK (length(personality) BETWEEN 1 AND 4000),
  model            text NOT NULL,
  stage            text NOT NULL DEFAULT 'creating'
                     CHECK (stage IN ('creating', 'hired', 'trial', 'live', 'let_go')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((stage = 'creating') = (agent_id IS NULL))
);

-- One of each role per company at a time; a let-go hire frees the role.
CREATE UNIQUE INDEX hire_one_per_role ON hire (company_id, role_id) WHERE stage <> 'let_go';
