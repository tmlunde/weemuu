-- A Weemuu's face (review 2, profile: the face editor): one of the Weemuu colours
-- (packages/ui/src/tokens.ts `weemuu`; never yellow, never a status colour) and its ears, set by
-- the owner on the Weemuu's page, with Undo. Without a row the Weemuu has its cast's face
-- (packages/ui/src/face.ts). Each change is logged in the task log as agent.face_set.
CREATE TABLE agent_face (
  company_id  text NOT NULL,
  agent_id    text NOT NULL CHECK (agent_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$'),
  colour      text NOT NULL CHECK (colour IN ('#2E4FA3', '#8E3A86', '#3B6E80', '#6A4CB0', '#5D6478', '#7E5C3A', '#A0522D', '#4F6B2E')),
  ears        text NOT NULL CHECK (ears IN ('tuft', 'long', 'nub', 'flop')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, agent_id)
);
