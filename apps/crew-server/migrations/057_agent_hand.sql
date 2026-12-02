-- A Weemuu's hand (design system v1, L2): Shantell Sans with two settings per Weemuu, Informal
-- and Bounce (0 to 100), set by the owner on the Weemuu's page under Hand, with Undo. Without a
-- row the Weemuu has its cast's hand (packages/ui/src/hand.ts). Each change is logged in the
-- task log as agent.hand_set.
CREATE TABLE agent_hand (
  company_id  text NOT NULL,
  agent_id    text NOT NULL CHECK (agent_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$'),
  informal    smallint NOT NULL CHECK (informal BETWEEN 0 AND 100),
  bounce      smallint NOT NULL CHECK (bounce BETWEEN 0 AND 100),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, agent_id)
);
