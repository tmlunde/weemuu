-- Weemuu without Paperclip, part 4 (Team: team.html, weemuu.html, hire.html; lean spec §2):
-- what the agent table (088) didn't have yet. 088 already holds role, name, personality,
-- values, skills, mode (plan|design|manual|accept_edits|auto, default manual), model, face,
-- hand, monthly_cap_usd, stage hired|trial|live|gone and the pause; one row replaces hire,
-- agent_face, agent_hand, agent_freedom, the cap in settings and Paperclip's agent.
--   agent.trial   the last trial's report (status, tests, started/finished), or null before one
--   memory_note   short notes a Weemuu reads first (weemuu.html's "What <name> remembers")
-- Same schema rule as 088 (runs/schema.ts): "lean" on a real install, "<schema>_lean" in a test.
SELECT set_config('crew.home_path', current_setting('search_path'), true),
       set_config('crew.lean', CASE WHEN current_schema() = 'public' THEN 'lean' ELSE current_schema() || '_lean' END, true);
SELECT set_config('search_path', quote_ident(current_setting('crew.lean')), true);

ALTER TABLE agent ADD COLUMN trial jsonb CHECK (trial IS NULL OR jsonb_typeof(trial) = 'object');
-- A face is { colour, ears } (lean/team.ts checks the lists); a hand { informal, bounce }.
ALTER TABLE agent ADD CONSTRAINT agent_face_shape CHECK (face IS NULL OR (jsonb_typeof(face) = 'object' AND face ? 'colour' AND face ? 'ears'));
ALTER TABLE agent ADD CONSTRAINT agent_hand_shape CHECK (hand IS NULL OR (jsonb_typeof(hand) = 'object' AND hand ? 'informal' AND hand ? 'bounce'));
ALTER TABLE agent ADD CONSTRAINT agent_values_len CHECK (length("values") <= 2000);
ALTER TABLE agent ADD CONSTRAINT agent_personality_len CHECK (length(personality) <= 4000);
ALTER TABLE agent ADD CONSTRAINT agent_skills_len CHECK (cardinality(skills) <= 20);

CREATE TABLE memory_note (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id uuid NOT NULL REFERENCES agent (id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  by text NOT NULL CHECK (by IN ('owner', 'lead')),
  at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);
CREATE INDEX memory_note_agent ON memory_note (agent_id, at) WHERE removed_at IS NULL;

SELECT set_config('search_path', current_setting('crew.home_path'), true);
